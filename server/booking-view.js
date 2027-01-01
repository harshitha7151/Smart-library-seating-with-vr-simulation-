import { effectiveBookingStatus } from "./seat-status.js";
import { requestedClockRange, requestedDay, matchesClock, matchesDay } from "../shared/assistant-time.js";

// Only read-only requests for the signed-in user's bookings belong here.
export function detectBookingView(text) {
  const q=text.toLowerCase();
  if (!/\b(my|mine)\b/.test(q) || !/\b(bookings?|reservations?)\b/.test(q)) return null;
  if (/\b(how|why|what happens|what if|explain|help|cancel|navigate|directions|route|take me|book another)\b/.test(q)) return null;
  if (/\b(no[ -]?shows?|no[ -]?showed)\b/.test(q)) return "no_show";
  if (/\b(cancelled|canceled|cancellations)\b/.test(q)) return "cancelled";
  if (/\b(previous|past|historical|history|expired|completed|earlier|old)\b/.test(q)) return "previous";
  if (/\b(upcoming|future|next|scheduled)\b/.test(q)) return "upcoming";
  if (/\b(current|currently|active|now|ongoing)\b/.test(q)) return "current";
  return "all";
}

// A selected interval filters records by overlap. Status is always evaluated
// using the application's current effective booking status.
export function bookingViewWindow(text,body,now) {
  const clock=requestedClockRange(text),day=requestedDay(text);
  if (clock?.invalid) return {error:"Confirm the requested times in the time fields."};
  if (!body.useSelectedTime) {
    if (clock || day) return {error:"Select the requested date and times in the time fields and enable Use selected time."};
    return {start:null,end:null};
  }
  const start=new Date(body.startAt),end=new Date(body.endAt);
  try { new Intl.DateTimeFormat("en",{timeZone:body.timeZone}).format(now); }
  catch { return {error:"Select a valid time zone and time range."}; }
  if (!body.timeZone || !Number.isFinite(+start) || !Number.isFinite(+end) || end<=start)
    return {error:"Choose a valid start and end time for the booking history filter."};
  if (day && !matchesDay(start,day,body.timeZone,now)) return {error:"Confirm the requested date in the time fields."};
  if (clock && ((clock.start && !matchesClock(start,clock.start,body.timeZone))
      || (clock.end && !matchesClock(end,clock.end,body.timeZone))
      || (clock.durationMinutes && end-start!==clock.durationMinutes*60000)))
    return {error:"Confirm the requested times in the time fields."};
  return {start:start.toISOString(),end:end.toISOString()};
}

export const bookingViewSql=`WITH mine AS (
  SELECT b.*, ${effectiveBookingStatus("b")} AS effective_status FROM bookings b WHERE b.user_id=$1
) SELECT b.id,b.seat_id AS "seatId",s.seat_number AS "seatNumber",
  COALESCE(b.booked_table_id,s.table_id) AS "tableId",COALESCE(b.booked_table_label,t.label) AS "tableLabel",
  b.booked_floor_number AS "floorNumber",b.start_at AS "startAt",b.end_at AS "endAt",
  b.checked_in_at AS "checkedInAt",b.effective_status AS status
  FROM mine b JOIN seats s ON s.id=b.seat_id JOIN library_tables t ON t.id=s.table_id
  WHERE ($4::timestamptz IS NULL OR b.start_at<$5::timestamptz AND b.end_at>$4::timestamptz)
    AND CASE $2::text
      WHEN 'current' THEN b.effective_status='confirmed' AND b.start_at<=$3 AND b.end_at>$3
      WHEN 'upcoming' THEN b.effective_status='confirmed' AND b.start_at>$3
      WHEN 'previous' THEN b.end_at<=$3 OR b.effective_status IN ('completed','no_show')
      WHEN 'cancelled' THEN b.effective_status='cancelled'
      WHEN 'no_show' THEN b.effective_status='no_show'
      WHEN 'all' THEN true ELSE false END
  ORDER BY b.start_at DESC,b.id`;

const messages={
  current:["Your current booking is shown below.","You have no current bookings."],
  upcoming:["Your upcoming bookings are shown below.","You have no upcoming bookings."],
  previous:["Your previous bookings are shown below.","You have no previous bookings."],
  cancelled:["Your cancelled bookings are shown below.","You have no cancelled bookings."],
  no_show:["Your no-show bookings are shown below.","You have no no-show bookings."],
  all:["Your booking history is shown below.","You have no booking records."],
};
export async function getBookingView(pool,{userId,view,now,window}) {
  if (!userId || !Object.hasOwn(messages,view)) throw new Error("Authenticated booking view required");
  const {rows}=await pool.query(bookingViewSql,[userId,view,now,window.start,window.end]);
  return {kind:"bookings",bookingView:view,bookings:rows,message:messages[view][rows.length?0:1]
    +(window.start ? " Results are limited to bookings overlapping your selected time range." : "")};
}
