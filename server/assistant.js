import { qualifyTables } from "./assistant-search.js";
import { requestedClockRange, matchesClock, requestedDay, matchesDay } from "../shared/assistant-time.js";
import { contextSchema, resolveReferences } from "./assistant-language.js";
import { createGeminiClient } from "./gemini-assistant.js";
import { readOnlyTools } from "./assistant-tools.js";
import { detectBookingAnalytics, analyticsPlanSchema, runBookingAnalytics } from "./booking-analytics.js";
import { detectBookingView, bookingViewWindow, getBookingView } from "./booking-view.js";

const gemini = createGeminiClient();

// Preserve the existing structured contract for the protected admin editor.
export function parseIntent(text) {
  const q = text.toLowerCase().trim();
  const floorMatch = q.match(/\b(?:floor\s*(\d+)|((?:\d+))(?:st|nd|rd|th)?\s*floor|(first|second|third|fourth|fifth)\s*floor)\b/);
  const floorWords = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
  const floor = floorMatch ? Number(floorMatch[1] || floorMatch[2]) || floorWords[floorMatch[3]] : null;
  const tables = [...q.matchAll(/\bt(\d+)\b/g)].map((m) => `T${m[1]}`);
  const seat = q.match(/\b(?:seat\s*|s)(\d+)\b/);
  const count = q.match(/\b(?:add)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+seats?\b/);
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  let intent = "unknown";
  if (/\b(add|move|deactivate|remove)\b/.test(q) && /\b(seat|seats|table|tables)\b|\bt\d+\b/.test(q)) intent = "admin";
  else if (/\bcancel\b/.test(q)) intent = "cancel";
  else if (/\b(navigate|directions|take me|where is my|route)\b/.test(q)) intent = "navigate";
  else if (/\bbook\b|\breserve\b/.test(q)) intent = "book";
  else if (/\bwhere\b/.test(q) && tables.length) intent = "locate";
  else if (/\b(my booking|my bookings|current booking)\b/.test(q)) intent = "bookings";
  else if (/\b(find|show|available|seat|seats|table|tables)\b/.test(q)) intent = "search";
  const preference = /\b(monitor|screen)\b/.test(q) ? "screen" : /\b(away from|far from) (?:the )?entrance\b/.test(q) ? "away-entrance"
    : /\b(near|by|close to) (?:the )?entrance\b/.test(q) ? "entrance" : /\bwindow|charging|socket\b/.test(q) ? "unrecorded" : null;
  const requested = q.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:available|consecutive|adjacent|sequential)\s+)*(?:seats?|places?|people|persons?)\b/)
    || q.match(/\btable\s+(?:for|of)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
  const quantities = { ...words, eleven: 11, twelve: 12 };
  const requestedSeats = requested ? (/^\d+$/.test(requested[1]) ? Number(requested[1]) : quantities[requested[1]]) : null;
  const consecutive = /\b(consecutive|adjacent|sequential)\b/.test(q);
  return { intent, floor, tables, seat: seat ? Number(seat[1]) : null, count: count ? Number(count[1]) || words[count[1]] : null,
    requestedSeats, consecutive, together: consecutive || /\b(together|same table|one table|single table)\b/.test(q) || requestedSeats > 1,
    maximum: /\b(maximum|most|largest number)\b/.test(q), preference,
    operation: /\badd\b/.test(q) ? "add" : /\b(move)\b/.test(q) ? "move" : /\b(deactivate|remove)\b/.test(q) ? "deactivate" : null };
}

const guidance = {
  booking: "Open Explore seats, choose a floor and chair, select your start and end time, then confirm the booking. Your reservation appears in My Bookings.",
  cancel: "Open My Bookings and select Cancel on an eligible upcoming reservation. Confirm the cancellation to release the seat.",
  "check-in": "Use Check in in My Bookings during the displayed grace period. If you miss the deadline, the reservation can become a no-show and the seat can be released.",
  "booking-problem": "Check that you are signed in, the time range is valid, and the seat is still available. A seat or your own booking may overlap the requested time. The booking panel shows the server's reason if it is rejected.",
  navigation: "Open My Bookings and choose Navigate to my seat. Select a starting point and preview the route. Routes are available only where the mapped floor has a walkable path.",
  "floor-switch": "Open Explore seats and use the 3rd Floor or 4th Floor selector above the map.",
  capabilities: "I can find seats and tables, check booked or unavailable seats, explain booking and check-in, locate tables, and show your own bookings or directions. Ask a question or select a result to continue.",
  greeting: "Hello! I can help you find a seat, check availability, or manage your own bookings. What would you like to do?",
  thanks: "You're welcome! Let me know if you need help with the library.",
  identity: "I'm the SeatSpace Library Assistant. I can help with seats, bookings and library directions.",
  study: "For a quieter study spot, try a smaller table or an outdoor area if available. Tell me your preferred floor and time, and I can check actual seats.",
  general: "Gemini is unavailable right now. I can still help with SeatSpace seats, bookings, floors and directions.",
};

// Read-only tool. No booking identities or student data are selected.
export async function searchNeverBookedSeats(pool,{floor,table,seat,now}) {
  const result=await readOnlyTools.search_never_booked_seats(pool,{now,floor});
  return result.rows.filter(row=>!table || row.tableId.toUpperCase()===table.toUpperCase()
      || row.tableId.toUpperCase().endsWith(`-${table.toUpperCase()}`) || String(row.label).split(/\s/)[0].toUpperCase()===table.toUpperCase())
    .filter(row=>!seat || row.number===seat)
    .map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
}

function makeContext(parsed, data) {
  let results = [];
  if (data.kind === "table-search") results = (data.tables || []).map(t => ({ table:t.tableId, seat:null, floor:t.floorNumber }));
  else if (["status", "seats", "book", "seat-history"].includes(data.kind)) results = (data.seats || []).map(s => ({ table:s.tableId, seat:s.seatId, floor:s.floorNumber }));
  else if (data.kind === "locate") results = (data.tables || []).map(t => ({ table:t.tableId, seat:null, floor:t.floorNumber }));
  const first = results.length === 1 ? results[0] : null;
  const lastSearch = ["search","status"].includes(parsed.intent) && ["table-search","status","seats"].includes(data.kind)
    ? {intent:parsed.intent,topic:parsed.topic,count:parsed.count,together:parsed.together,consecutive:parsed.consecutive,
      maximum:parsed.maximum,preference:parsed.preference} : undefined;
  return { floor: parsed.floor || first?.floor || null, table: first?.table || null, seat: first?.seat || null,
    results: results.slice(0,1000),lastSearch };
}

export async function answerQuestion({ text, body, user, pool, now = new Date(), interpret = gemini.interpret, converse = gemini.converse, planAnalytics = gemini.planAnalytics }) {
  const context = contextSchema.parse(body.context || {});
  const { parsed: original, mode } = await interpret(text, context);
  const finish = (data, parsed = original) => {
    const next=makeContext(parsed,data);
    if (context.chat?.length) next.chat=context.chat;
    if (data.responseMode) next.chat=[...(context.chat || []),{question:text,answer:data.message.slice(0,4000)}].slice(-4);
    if (!["table-search","status","seats","book","locate","seat-history"].includes(data.kind)) {
      next.results=context.results || []; next.table=context.table || null; next.seat=context.seat || null;
      next.floor=parsed.floor || context.floor || null;
      next.lastSearch=context.lastSearch;
    }
    return { ...data, context:next, interpretation:mode };
  };
  const clarify = message => finish({ kind:"clarify", message });
  if (original.floor !== null && ![3,4].includes(original.floor)) return clarify("SeatSpace currently supports floors 3 and 4.");
  // Re-evaluate the question on the server. Model output and client context cannot
  // supply SQL, identities, date boundaries or an unrecognized metric.
  const analytics = detectBookingAnalytics(text,now);
  if (analytics) {
    const parsedPlan=analyticsPlanSchema.safeParse(analytics);
    if (analytics.unsupportedDate || !parsedPlan.success) return clarify("Please specify a valid calendar date or date range, such as 2026-12-01 to 2026-12-07.");
    if (parsedPlan.data.scope==="personal" && !user?.id) return {forbidden:true};
    const tool=planAnalytics ? await planAnalytics(text,parsedPlan.data) : {mode:"fallback"};
    const result=await runBookingAnalytics(pool,parsedPlan.data,{userId:user?.id});
    return finish({...result,analyticsMode:tool.mode}, {...original,intent:"analytics",topic:"analytics",floor:parsedPlan.data.floor});
  }
  if (original.intent==="analytics") return clarify("Which booking count or seat history would you like to see?");
  const bookingView=detectBookingView(text);
  if (bookingView) {
    if (!user?.id) return {forbidden:true};
    const window=bookingViewWindow(text,body,now);
    if (window.error) return clarify(window.error);
    const result=await getBookingView(pool,{userId:user.id,view:bookingView,now,window});
    return finish(result,{...original,intent:"bookings",topic:"booking"});
  }
  const resolved = resolveReferences(original, context, text);
  if (resolved.clarification) return clarify(resolved.clarification);
  const p = resolved.parsed;
  const selection = resolved.selection;
  if (selection) { p.floor = selection.floor; p.table = selection.table; }
  if (p.intent === "admin") return user.isAdmin ? finish({ kind:"admin", message:"Use the protected Admin assistant to review and confirm layout changes." },p)
    : { forbidden:true };
  if (p.intent === "chat") {
    const answer=converse ? await converse(text,context.chat || []) : null;
    return finish({kind:"text",responseMode:answer ? "gemini" : "local",message:answer || guidance[p.topic] || guidance.general},p);
  }
  if (p.intent === "help") return finish({ kind:"text", message:guidance[p.topic] || guidance.general },p);
  if (p.intent === "status" && p.topic === "never-booked") {
    const seats=await searchNeverBookedSeats(pool,{floor:p.floor,table:p.table,seat:p.seat,now});
    return finish({kind:"status",seats,message:seats.length
      ? `Found ${seats.length} active seats with no booking records in their history. The status beside each seat is its current status.`
      : "No active seats match that scope with zero booking records. Try another floor or table."},p);
  }
  if (["cancel","navigate"].includes(p.intent)) {
    const r = await readOnlyTools.get_my_bookings(pool,{userId:user.id,now});
    return finish({ kind:p.intent, bookings:r.rows, message: !r.rowCount ? "You have no active or upcoming bookings." : r.rowCount > 1 ? "Choose the booking you mean below." : "Your booking is shown below." },p);
  }
  if (p.intent==="bookings") return clarify("Ask to show your current, upcoming, previous, cancelled, no-show or all bookings.");
  if (p.intent === "info") {
    if (p.topic === "floors") return finish({ kind:"text", message:"SeatSpace covers the third and fourth floors of the RVCE library." },p);
    const r = await pool.query(`SELECT f.floor_number AS "floorNumber",count(DISTINCT t.id) FILTER (WHERE t.is_active AND (t.dimensions->>0)::float8>0 AND (t.dimensions->>1)::float8>0)::int AS "tableCount",count(s.id) FILTER (WHERE t.is_active AND s.is_active)::int AS "seatCount",bool_or(t.outdoor AND t.is_active) AS outdoor FROM library_floors f LEFT JOIN library_tables t ON t.floor_number=f.floor_number LEFT JOIN seats s ON s.table_id=t.id WHERE f.floor_number IN (3,4) AND ($1::smallint IS NULL OR f.floor_number=$1) GROUP BY f.floor_number ORDER BY f.floor_number`,[p.floor]);
    if (p.topic === "entrance") {
      const e = await readOnlyTools.get_library_layout(pool,{floor:p.floor});
      return finish({ kind:"entrances", entrances:e.rows.filter(x=>x.entrance?.pos), message:"The mapped entrance locations are shown below. Open the floor plan to see them." },p);
    }
    if (p.topic === "facilities" || p.topic === "outdoors") return finish({kind:"text",message:r.rows.map(x=>`Floor ${x.floorNumber}: ${x.outdoor ? "outdoor seating is mapped" : "no outdoor seating is marked"}.`).join(" ")+" The layout also records features such as the entrance and shelving; individual charging points and windows are not verified."},p);
    const comparison = /\b(more|difference)\b/i.test(text) && r.rows.length===2
      ? (r.rows[0].seatCount===r.rows[1].seatCount ? " Both floors have the same number of active seats."
        : ` Floor ${r.rows[0].seatCount>r.rows[1].seatCount ? r.rows[0].floorNumber : r.rows[1].floorNumber} has more active seats.`) : "";
    return finish({ kind:"text", message:r.rows.map(x=>`Floor ${x.floorNumber}: ${x.seatCount} active seats and ${x.tableCount} physical tables.`).join(" ")+comparison+" Distributed seating areas are included in seat totals." },p);
  }
  if (p.intent === "clarify") return clarify("Do you want to find seats, check booked seats, locate a table, or view your own bookings?");
  if (p.preference === "unrecorded") return clarify("Window and charging-point locations are not recorded. Try a floor or the entrance instead.");
  const clock = requestedClockRange(text);
  const day = requestedDay(text);
  if (day && !clock && !body.useSelectedTime) return clarify("Choose the start and end times for that day in the time fields.");
  if (/\b(next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(text))
    return clarify("Choose the intended date and times in the time fields, then ask without the relative date.");
  const useNow = p.intent === "locate" || (!clock && !body.useSelectedTime &&
    (p.intent === "status" || (p.intent === "search" && (p.seat || body.useSelectedTime === false))));
  const start = useNow ? now : new Date(body.startAt);
  const end = useNow ? new Date(+now+1) : new Date(body.endAt);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || end<=start || end-start>4*3600000 || start<+now-60000 || start>+now+30*86400000)
    return clarify("Choose a valid future time range of up to four hours, or ask for current seat status.");
  if (day && (!body.timeZone || !matchesDay(start,day,body.timeZone,now)))
    return clarify("Confirm the requested date in the time fields using your local time zone.");
  if (clock && (clock.invalid || (clock.start && (!body.timeZone || !matchesClock(start,clock.start,body.timeZone) || (clock.end && !matchesClock(end,clock.end,body.timeZone)))) || (clock.durationMinutes && end-start!==clock.durationMinutes*60000)))
    return clarify("Confirm both times in the time fields using your local time zone.");
  const table = p.table || null;
  const matchesTable = row => !table || row.tableId.toUpperCase()===table.toUpperCase() || row.tableId.toUpperCase().endsWith(`-${table.toUpperCase()}`) || String(row.label).split(/\s/)[0].toUpperCase()===table.toUpperCase();
  const range = { startAt:start.toISOString(), endAt:end.toISOString() };
  if (p.intent === "status" || p.intent === "locate" || p.intent === "book" || selection || p.seat) {
    const tool=p.intent==="status" && p.topic==="booked" && !p.seat ? readOnlyTools.search_booked_seats : readOnlyTools.get_seat_details;
    const r = await tool(pool,{start,end,floor:p.floor});
    let rows = r.rows.filter(matchesTable).filter(x=>!p.seat || x.number===p.seat)
      .filter(x=>!selection?.seat || x.seatId===selection.seat);
    if (p.intent === "locate") {
      const tables=[...new Map(rows.map(x=>[x.tableId,{tableId:x.tableId,label:x.label,floorNumber:x.floorNumber,position:x.tablePosition,seatId:x.seatId}])).values()];
      return finish({kind:"locate",tables,message:tables.length ? "Matching tables are shown below." : "That table was not found on the selected floor."},p);
    }
    if (p.intent === "status") {
      if (p.seat || selection?.seat) {
        const seats=rows.map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
        return finish({kind:"status",seats,...range,message:seats.length ? "The matching seat status is shown below." : "That seat was not found. Check the table, seat and floor."},p);
      }
      const allowed = p.topic === "all-status" ? ["available","booked","occupied","unavailable"] : p.topic === "availability" ? ["available"] : p.topic === "occupied" ? ["occupied"]
        : p.topic === "maintenance" ? ["unavailable"] : p.topic === "unavailable" ? ["booked","occupied","unavailable"] : ["booked","occupied"];
      const seats=rows.filter(x=>allowed.includes(x.status)).map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
      const byFloor=[3,4].filter(f=>p.floor===null || p.floor===f).map(f=>({floor:f,count:seats.filter(s=>s.floorNumber===f).length}));
      const byTable=[...seats.reduce((map,s)=>{ const row=map.get(s.tableId) || {tableId:s.tableId,label:s.label,floorNumber:s.floorNumber,count:0}; row.count++; map.set(s.tableId,row); return map; },new Map()).values()]
        .sort((a,b)=>b.count-a.count);
      const comparison=/\b(which floor|per floor|each floor)\b/i.test(text) ? " "+byFloor.map(f=>`Floor ${f.floor}: ${f.count}.`).join(" ") : "";
      return finish({kind:"status",seats,...range,byFloor,byTable:/\btables?\b/i.test(text) ? byTable : undefined,summary:Object.fromEntries(["available","booked","occupied","unavailable"].map(s=>[s,rows.filter(x=>x.status===s).length])),
        message:(seats.length ? `Found ${seats.length} matching seats ${useNow ? "right now" : "for the selected interval"}.` : `No seats match that status ${useNow ? "right now" : "for the selected interval"}. Try another floor or time.`)+comparison},p);
    }
    if (p.intent === "book") {
      if ((!table && !selection?.seat) || (!p.seat && !selection?.seat)) return clarify("Which exact seat should I book? Choose a seat from the results or specify a table and seat number.");
      rows=rows.filter(x=>x.status==="available");
      if (rows.length!==1) return clarify(rows.length ? "That label occurs on multiple floors. Specify the floor." : "That seat is not available for this interval. Choose another seat or time.");
      return finish({kind:"book",seats:rows.map(({seatId,tableId,label,floorNumber,number})=>({seatId,tableId,label,floorNumber,number})),...range,message:"This seat is available for the selected time. Confirm below to reserve it."},p);
    }
    if (selection?.seat || p.seat) {
      const seats=rows.map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
      return finish({kind:"status",seats,...range,message:seats.length ? "Seat status for the selected interval." : "That seat was not found."},p);
    }
  }
  const count=p.count ?? 1;
  if (count<1 || count>100) return clarify("Request between 1 and 100 seats.");
  if (count===1 && !p.maximum && !p.consecutive && !p.preference && !table && !/\btables?\b/i.test(text)) {
    const r=await readOnlyTools.search_available_seats(pool,{start,end,floor:p.floor});
    const seats=r.matches.filter(x=>!resolved.exclude?.some(e=>e.seat===x.seatId || (!e.seat && e.table===x.tableId)))
      .map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
    return finish({kind:"seats",seats,...range,message:seats.length ? `Found ${seats.length} available seats ${useNow ? "right now" : "for the selected interval"}.` : "No seats are available for this interval. Try another floor or time."},p);
  }
  if (p.preference === "outdoors") {
    // Outdoor tables are checked against the same live availability rows, not inferred from labels.
    const r=await readOnlyTools.get_seat_details(pool,{start,end,floor:p.floor});
    const seats=r.rows.filter(x=>x.outdoor && x.status==="available" && matchesTable(x)).map(({seatId,tableId,label,floorNumber,number,status})=>({seatId,tableId,label,floorNumber,number,status}));
    if (count>1 || p.consecutive) return clarify("For a group, ask for a table on a floor; outdoor group suitability needs a specific table.");
    return finish({kind:"seats",seats,...range,message:seats.length ? "Available outdoor seats for this interval." : "No mapped outdoor seats are available for this interval."},p);
  }
  if (p.preference === "screen" && ![3,4].includes(p.floor)) return clarify("Choose a floor to search near its recorded display.");
  const r=await readOnlyTools.find_group_seats(pool,{start,end,floor:p.floor,table,count,includeAreas:count===1 && !p.maximum});
  const excludeTables = rows => rows.filter(t=>!resolved.exclude?.some(e=>e.table===t.tableId));
  const tables=qualifyTables(excludeTables(r.rows),{count,consecutive:p.consecutive,preference:p.preference});
  if (tables.length) return finish({kind:"table-search",tables:p.maximum?tables.slice(0,1):tables.slice(0,20),...range,requestedSeats:count,
    message:`Matching tables ${useNow ? "right now" : "for the selected interval"}${p.consecutive ? " with consecutive seat numbers" : ""}.`},p);
  const alt=await readOnlyTools.find_group_seats(pool,{start,end,floor:p.floor,table,count:1,includeAreas:count===1 && !p.maximum});
  return finish({kind:"table-search",tables:[],alternatives:qualifyTables(excludeTables(alt.rows),{count:1,preference:p.preference}).slice(0,5),...range,requestedSeats:count,
    message:`No single table has ${count} available ${p.consecutive ? "consecutive " : ""}seats for this interval. Alternatives, if shown, have fewer seats or do not meet the full request.`},p);
}

export function registerAssistant(app,{pool,requireUser,requireAdministrator,aiClient=gemini}) {
  app.post("/api/assistant/interpret",requireUser,async(req,res)=>{
    const text=typeof req.body?.message==="string" ? req.body.message.trim() : "";
    if (!text || text.length>500 || JSON.stringify(req.body || {}).length>48000 || !contextSchema.safeParse(req.body.context || {}).success) return res.status(400).json({error:"Enter a question of up to 500 characters and valid conversation context."});
    try {
      const result=await answerQuestion({text,body:req.body,user:req.user,pool,interpret:aiClient.interpret,converse:aiClient.converse || (()=>null),planAnalytics:aiClient.planAnalytics || (()=>({mode:"fallback"}))});
      if (result.forbidden) return res.status(403).json({error:"This request is not authorized."});
      return res.json(await aiClient.explain(result));
    } catch { return res.status(503).json({error:"Library data could not be checked right now. Please try again shortly."}); }
  });
  app.post("/api/admin/assistant/interpret",requireUser,requireAdministrator,async(req,res)=>{
    const text=typeof req.body?.message==="string" ? req.body.message.trim() : "";
    if (!text || text.length>500) return res.status(400).json({error:"Enter a command of up to 500 characters."});
    return res.json({parsed:parseIntent(text),message:"Review the table, seat, floor and coordinates in the layout editor before confirming."});
  });
}
