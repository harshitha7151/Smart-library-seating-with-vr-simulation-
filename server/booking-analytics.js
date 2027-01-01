import { z } from "zod";
import { effectiveBookingStatus } from "./seat-status.js";

export const analyticsMetrics=["all","active","confirmed","cancelled","completed","expired","no_show","checked_in","checked_out","occupancy","never","historical"];
const dateString=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const d=new Date(`${value}T00:00:00Z`);return Number.isFinite(+d) && d.toISOString().slice(0,10)===value;
});
export const analyticsPlanSchema=z.object({metric:z.enum(analyticsMetrics),scope:z.enum(["global","personal"]).default("global"),floor:z.number().int().min(3).max(4).nullable(),
  fromDate:dateString.nullable(),throughDate:dateString.nullable(),dateField:z.enum(["created","start"]),byFloor:z.boolean()})
  .refine(p=>!p.fromDate || !p.throughDate || p.fromDate<=p.throughDate);

const dayInLibrary=now=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"})
  .formatToParts(now).reduce((a,p)=>(a[p.type]=p.value,a),{});
function offsetDay(day,offset) {const d=new Date(`${day}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}

// Conservative fallback and semantic guard for model routing. Dates are library-local calendar dates.
export function detectBookingAnalytics(text,now=new Date()) {
  const q=text.toLowerCase();
  const history=/\b(never|ever|historically|history|previously|before|at least once)\b/.test(q);
  const booking=/\b(book(?:ed|ing|ings)?|reserv(?:ed|ation|ations)|check(?:ed|ing)?[ -]?in|check(?:ed|ing)?[ -]?out|confirmed|expired|no[ -]?shows?|cancelled|canceled|completed|occup(?:ied|ancy|ying)|using the library)\b/.test(q);
  const count=/\b(how many|count|number of|total|statistics|stats|breakdown|per floor|by floor)\b/.test(q);
  const seatList=/\b(seats?|chairs?)\b/.test(q) && (history || /\b(?:have|has) been (?:booked|reserved)\b|\b(?:no|zero|without) (?:booking|bookings|reservation|reservations)\b/.test(q))
    && /\b(which|list|show|find|never|ever)\b/.test(q) && !/\b(currently|right now)\b/.test(q);
  if (!seatList && !(booking && count)) return null;
  // Scope is derived only from the question. The identity itself always comes
  // from the authenticated session, never from the question or client context.
  const scope=/\b(?:i|i've|i'd|my|mine|myself)\b|\b(?:by|for) me\b/.test(q) ? "personal" : "global";
  const floorMatch=q.match(/\bfloor\s*([34])\b|\b([34])(?:rd|th)?\s*floor\b|\b(third|fourth)\s*floor\b/);
  const floor=floorMatch ? Number(floorMatch[1]||floorMatch[2]) || ({third:3,fourth:4})[floorMatch[3]] : null;
  const parts=dayInLibrary(now);const today=`${parts.year}-${parts.month}-${parts.day}`;
  const dates=[...q.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(m=>m[0]);
  if (/\btoday\b/.test(q)) dates.push(today);
  if (/\byesterday\b/.test(q)) dates.push(offsetDay(today,-1));
  const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
  const named=[...q.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s+(\d{4})\b/g)];
  for (const m of named) dates.push(`${m[3]}-${String(months.indexOf(m[1])+1).padStart(2,"0")}-${m[2].padStart(2,"0")}`);
  const year=q.match(/\b(?:in|during|for) (20\d{2})\b/);
  if(year && !dates.length) dates.push(`${year[1]}-01-01`,`${year[1]}-12-31`);
  const relative=q.match(/\b(last|this) (week|month|year)\b/);
  if(relative && !dates.length) {
    const d=new Date(`${today}T00:00:00Z`);let start=today;
    if(relative[2]==="week") start=offsetDay(today,-((d.getUTCDay()+6)%7)-(relative[1]==="last"?7:0));
    if(relative[2]==="month") {d.setUTCDate(1);if(relative[1]==="last")d.setUTCMonth(d.getUTCMonth()-1);start=d.toISOString().slice(0,10);}
    if(relative[2]==="year") {d.setUTCMonth(0,1);if(relative[1]==="last")d.setUTCFullYear(d.getUTCFullYear()-1);start=d.toISOString().slice(0,10);}
    const end=new Date(`${start}T00:00:00Z`);
    if(relative[2]==="week") end.setUTCDate(end.getUTCDate()+7);
    if(relative[2]==="month") end.setUTCMonth(end.getUTCMonth()+1);
    if(relative[2]==="year") end.setUTCFullYear(end.getUTCFullYear()+1);
    dates.push(start,offsetDay(end.toISOString().slice(0,10),-1));
  }
  const since=dates.length===1 && /\bsince\b/.test(q);
  const until=dates.length===1 && /\b(until|through|before)\b/.test(q);
  const dateField=/\b(start(?:ing|s)?|scheduled|reservation date|for (?:the date|date))\b/.test(q) ? "start" : "created";
  const metric=seatList ? (/\bnever\b|\b(?:not|haven't|hasn't) (?:ever|been)\b|\b(?:zero|no|without) (?:booking|reservation)/.test(q) ? "never" : "historical")
    : /\b(using the library|in the library|occupancy|currently occupied)\b/.test(q) ? "occupancy"
    : /\bcheck(?:ed|ing)?[ -]?out\b/.test(q) ? "checked_out"
    : /\bcheck(?:ed|ing)?[ -]?in\b/.test(q) ? (/\b(currently|now|right now)\b/.test(q)?"occupancy":"checked_in")
    : /\b(cancelled|canceled|cancellations)\b/.test(q) && !/\b(including|include|includes)\b/.test(q) ? "cancelled"
    : /\bcompleted\b/.test(q) ? "completed"
    : /\bexpired\b/.test(q) ? "expired"
    : /\bno[ -]?shows?\b/.test(q) ? "no_show"
    : /\bconfirmed\b/.test(q) ? "confirmed"
    : /\b(active|currently|right now|ongoing)\b/.test(q) && !/\b(till now|until now|up to now|so far|created)\b/.test(q) ? "active" : "all";
  return {metric,scope,floor,fromDate:until?null:dates[0]||null,throughDate:since?null:dates[1]||dates[0]||null,dateField,
    byFloor:/\b(by|per|each|both) floors?\b|\bfloor breakdown\b/.test(q),
    unsupportedDate:dates.length>2 || /\b(next (?:week|month|year)|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(q)
      || (!named.length && /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d/.test(q))};
}

// Count records and distinct seats separately. Floor is the booking-time snapshot.
export const bookingAnalyticsSql=`WITH scoped AS (
  SELECT b.*, ${effectiveBookingStatus("b")} AS effective_status FROM bookings b
  WHERE b.created_at <= now() AND ($1::smallint IS NULL OR b.booked_floor_number=$1)
    AND ($6::uuid IS NULL OR b.user_id=$6::uuid)
    AND ($2::date IS NULL OR (CASE WHEN $4='start' THEN b.start_at ELSE b.created_at END) >= ($2::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
    AND ($3::date IS NULL OR (CASE WHEN $4='start' THEN b.start_at ELSE b.created_at END) < (($3::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
), matching AS (
  SELECT * FROM scoped b WHERE CASE $5::text
    WHEN 'all' THEN true
    WHEN 'active' THEN b.status='confirmed' AND b.checked_out_at IS NULL AND b.start_at<=now() AND b.end_at>now() AND (b.checked_in_at IS NOT NULL OR b.check_in_deadline>now())
    WHEN 'confirmed' THEN b.effective_status='confirmed'
    WHEN 'no_show' THEN b.effective_status='no_show'
    WHEN 'expired' THEN b.effective_status='no_show' AND b.checked_in_at IS NULL AND b.check_in_deadline<=now()
    WHEN 'cancelled' THEN b.status='cancelled'
    WHEN 'completed' THEN b.status='completed' OR (b.status='confirmed' AND b.checked_in_at IS NOT NULL AND b.end_at<=now())
    WHEN 'checked_in' THEN b.checked_in_at IS NOT NULL AND b.status<>'cancelled'
    WHEN 'checked_out' THEN b.checked_out_at IS NOT NULL
    WHEN 'occupancy' THEN b.status='confirmed' AND b.checked_in_at IS NOT NULL AND b.checked_out_at IS NULL AND b.start_at<=now() AND b.end_at>now()
    ELSE false END
) SELECT booked_floor_number AS floor, GROUPING(booked_floor_number) AS total,
  count(*)::int AS booking_count,count(DISTINCT seat_id)::int AS seat_count,count(DISTINCT user_id)::int AS student_count,
  count(*) FILTER (WHERE effective_status='confirmed')::int AS confirmed_count,
  count(*) FILTER (WHERE effective_status='completed')::int AS completed_count,
  count(*) FILTER (WHERE effective_status='cancelled')::int AS cancelled_count,
  count(*) FILTER (WHERE effective_status='no_show')::int AS no_show_count,
  count(*) FILTER (WHERE effective_status='no_show' AND checked_in_at IS NULL AND check_in_deadline<=now())::int AS expired_count
  FROM matching GROUP BY GROUPING SETS ((booked_floor_number),()) ORDER BY total DESC, floor`;

export const seatHistorySql=`SELECT s.id AS "seatId",s.seat_number AS number,t.id AS "tableId",t.label,
  t.floor_number AS "floorNumber",(s.is_active AND t.is_active) AS active,count(b.id)::int AS "bookingCount"
  FROM seats s JOIN library_tables t ON t.id=s.table_id
  LEFT JOIN bookings b ON b.seat_id=s.id AND b.created_at<=now()
    AND ($6::uuid IS NULL OR b.user_id=$6::uuid)
    AND ($2::date IS NULL OR (CASE WHEN $4='start' THEN b.start_at ELSE b.created_at END)>=($2::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
    AND ($3::date IS NULL OR (CASE WHEN $4='start' THEN b.start_at ELSE b.created_at END)<(($3::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
  WHERE t.floor_number IN (3,4) AND ($1::smallint IS NULL OR t.floor_number=$1)
  GROUP BY s.id,s.seat_number,t.id,t.label,t.floor_number,s.is_active,t.is_active
  HAVING CASE WHEN $5='never' THEN count(b.id)=0 AND s.is_active AND t.is_active ELSE count(b.id)>0 END
  ORDER BY t.floor_number,t.id,s.seat_number`;

const definitions={all:"all booking records, including cancelled, completed and no-show records",
  active:"currently ongoing confirmed bookings, excluding checkouts and expired check-in windows",
  confirmed:"effectively confirmed booking records, including upcoming bookings",no_show:"no-show booking records",
  expired:"no-show records with an elapsed check-in deadline and no check-in",
  cancelled:"records with cancelled status",completed:"completed records and checked-in bookings whose scheduled end has passed",
  checked_in:"records with a check-in timestamp, excluding cancelled bookings",checked_out:"records with a checkout timestamp, including automatic completion",
  occupancy:"distinct students with a valid current check-in, excluding cancelled and checked-out bookings"};

export async function runBookingAnalytics(pool,input,{userId}={}) {
  const plan=analyticsPlanSchema.parse(input);
  const {metric,scope:audience,floor,fromDate,throughDate,dateField,byFloor}=plan;
  if (audience==="personal" && (typeof userId!=="string" || !userId)) throw new Error("Authenticated identity required");
  const owner=audience==="personal" ? userId : null;
  const scope=`${audience==="personal"?"Your bookings":"All users"}; ${floor ? `Floor ${floor}; ` : "Both floors; "}${fromDate || throughDate ? `${dateField==="start"?"scheduled start":"creation"} dates ${fromDate||"earliest"} to ${throughDate||"today"} inclusive` : "all dates through now"} (Asia/Kolkata).`;
  if (["never","historical"].includes(metric)) {
    const {rows}=await pool.query(seatHistorySql,[floor,fromDate,throughDate,dateField,metric,owner]);
    return {kind:"seat-history",historyType:metric,seats:rows.map(({seatId,number,tableId,label,floorNumber,active,bookingCount})=>
      ({seatId,number,tableId,label,floorNumber,active,bookingCount})),message:`${rows.length} ${metric==="never"?"active seats with no matching booking records":"seats with matching booking history"}. ${scope} Seat locations show their current floor. History does not indicate current availability.`};
  }
  const {rows}=await pool.query(bookingAnalyticsSql,[floor,fromDate,throughDate,dateField,metric,owner]);
  const total=rows.find(r=>Number(r.total)===1) || {booking_count:0,seat_count:0,student_count:0};
  const breakdown=byFloor ? [3,4].filter(f=>!floor || f===floor).map(f=>{
    const r=rows.find(x=>Number(x.total)===0 && Number(x.floor)===f) || {booking_count:0,seat_count:0,student_count:0};
    return `Floor ${f}: ${r.booking_count} booking records, ${r.seat_count} distinct seats${metric==="occupancy"?`, ${r.student_count} students`:""}.`;
  }).join(" ") : "";
  const statuses=metric==="all" && total.confirmed_count!=null
    ? ` Statuses: ${total.confirmed_count} confirmed, ${total.completed_count} completed, ${total.cancelled_count} cancelled, ${total.no_show_count} no-show. ${total.expired_count} had an expired check-in window (included in no-shows).` : "";
  return {kind:"text",message:`${definitions[metric]}: ${total.booking_count} booking records, ${total.seat_count} distinct seats${metric==="occupancy"?`, ${total.student_count} students`:""}. ${scope}${statuses}${breakdown?` ${breakdown}`:""}`};
}
