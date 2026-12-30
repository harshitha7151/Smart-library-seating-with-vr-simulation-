import { qualifyTables, seatSearchSql } from "./assistant-search.js";
import { requestedClockRange, matchesClock } from "../shared/assistant-time.js";

// Deterministic intent extraction. Every mutation is a proposal for existing APIs.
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

export function registerAssistant(app, { pool, requireUser, requireAdministrator }) {
  app.post("/api/assistant/interpret", requireUser, async (req, res) => {
    const text = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!text || text.length > 500) return res.status(400).json({ error: "Enter a question of up to 500 characters." });
    const parsed = parseIntent(text);
    const { intent, floor, tables, seat, preference } = parsed;
    const clarify = (message) => res.json({ kind: "clarify", message });
    if (floor !== null && ![3, 4].includes(floor)) return clarify("SeatSpace currently supports floors 3 and 4.");
    if (intent === "admin") {
      if (!req.user.isAdmin) return res.status(403).json({ error: "Only administrators can request layout changes." });
      return res.json({ kind: "admin", parsed, message: "Review the proposed change in the admin assistant." });
    }
    if (["cancel", "navigate", "bookings"].includes(intent)) {
      const result = await pool.query(`SELECT id,seat_id AS "seatId",booked_table_id AS "tableId",booked_table_label AS "tableLabel",
        booked_floor_number AS "floorNumber",start_at AS "startAt",end_at AS "endAt",checked_in_at AS "checkedInAt"
        FROM bookings WHERE user_id=$1 AND status='confirmed' AND end_at>now() ORDER BY start_at`, [req.user.id]);
      if (!result.rowCount) return clarify("You have no active or upcoming booking.");
      return res.json({ kind: intent, bookings: result.rows, message: result.rowCount > 1 ? "Choose the booking you mean." : "Your booking is shown below." });
    }
    if (intent === "unknown") return clarify("Try asking for available seats, a table, your booking, or directions to your booked seat.");
    if (preference === "unrecorded") return clarify("Window and charging-point locations are not recorded in this layout. Choose a floor or another preference.");
    if (["search", "book"].includes(intent) && (!req.body.startAt || !req.body.endAt))
      return clarify("Choose the start and end time before searching or booking.");
    const start = new Date(req.body.startAt || Date.now() + 15 * 60000);
    const end = new Date(req.body.endAt || start.getTime() + 3600000);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || end-start > 4*3600000 || start < Date.now()-60000 || start > Date.now()+30*86400000)
      return clarify("Choose a valid future time range of up to four hours.");
    const clockRange = requestedClockRange(text);
    if (clockRange && (clockRange.invalid || (clockRange.start && (!req.body.timeZone
      || !matchesClock(start, clockRange.start, req.body.timeZone)
      || (clockRange.end && !matchesClock(end, clockRange.end, req.body.timeZone))))
      || (clockRange.durationMinutes && end - start !== clockRange.durationMinutes * 60_000)))
      return clarify("Confirm both times in the time fields using your local time zone.");
    if (intent === "search") {
      if (parsed.requestedSeats !== null && (parsed.requestedSeats < 1 || parsed.requestedSeats > 100))
        return clarify("Request between 1 and 100 seats.");
      const count = parsed.requestedSeats || 1;
      const includeAreas = count === 1 && !parsed.maximum && !/\btables?\b/i.test(text) && !parsed.consecutive;
      const params = [start, end, floor, tables.length ? tables : null, count, includeAreas];
      const result = await pool.query(seatSearchSql, params);
      const matches = qualifyTables(result.rows, { count, consecutive: parsed.consecutive, preference });
      if (matches.length) return res.json({ kind: "table-search", tables: parsed.maximum ? matches.slice(0, 1) : matches.slice(0, 20),
        startAt: start.toISOString(), endAt: end.toISOString(), requestedSeats: count,
        message: parsed.consecutive ? "Tables with consecutive available seat numbers for this interval." : "Matching tables for this time range." });
      const alternatives = await pool.query(seatSearchSql, [start, end, floor, tables.length ? tables : null, 1, includeAreas]);
      const closest = qualifyTables(alternatives.rows, { count: 1, consecutive: false, preference }).slice(0, 5);
      return res.json({ kind: "table-search", tables: [], alternatives: closest, requestedSeats: count,
        startAt: start.toISOString(), endAt: end.toISOString(),
        message: `No single table currently has ${count} available ${parsed.consecutive ? "consecutive " : ""}seats${parsed.consecutive ? "" : " together"}.` });
    }
    const result = await pool.query(`SELECT t.id AS "tableId",t.label,t.floor_number AS "floorNumber",t.position AS "tablePosition",
      s.id AS "seatId",s.seat_number AS number,s.position,f.layout->'entrance' AS entrance,f.layout->'furniture' AS furniture,
      NOT EXISTS(SELECT 1 FROM bookings b WHERE b.seat_id=s.id AND b.status='confirmed' AND b.start_at<$2 AND b.end_at>$1)
      AND NOT EXISTS(SELECT 1 FROM seat_maintenance m WHERE m.seat_id=s.id AND m.start_at<$2 AND m.end_at>$1) AS available
      FROM seats s JOIN library_tables t ON t.id=s.table_id JOIN library_floors f ON f.floor_number=t.floor_number
      WHERE s.is_active AND t.is_active AND ($3::smallint IS NULL OR t.floor_number=$3)`, [start, end, floor]);
    let rows = result.rows;
    if (tables.length) rows = rows.filter((r) => tables.some((id) => r.tableId.toUpperCase() === id
      || r.tableId.toUpperCase().endsWith(`-${id}`) || r.label.split(/\s/)[0].toUpperCase() === id));
    if (intent === "book" && new Set(rows.map((row) => row.tableId)).size > 1)
      return clarify("That table label occurs on multiple floors. Specify the floor and table.");
    if (intent === "locate") {
      const found = [...new Map(rows.map((r) => [r.tableId, { tableId: r.tableId, label: r.label, floorNumber: r.floorNumber, position: r.tablePosition }])).values()];
      return res.json({ kind: "locate", tables: found, message: found.length ? "Matching tables are shown below." : "No matching table was found." });
    }
    if (intent === "book" && (!tables.length || !seat)) return clarify("Specify a table and seat, such as Book T11 seat 5, and choose the booking time.");
    if (intent === "book") rows = rows.filter((r) => r.number === seat);
    rows = rows.filter((r) => r.available);
    const metric = (r) => {
      const point = preference === "screen" ? r.furniture?.screen?.pos : r.entrance?.pos;
      return point ? Math.hypot(r.position.x-point[0], r.position.z-point[1]) : Infinity;
    };
    if (preference === "screen") rows = rows.filter((r) => r.furniture?.screen?.pos);
    if (preference) rows.sort((a,b) => preference === "away-entrance" ? metric(b)-metric(a) : metric(a)-metric(b));
    if (intent === "book" && rows.length > 1) return clarify("That table label occurs on multiple floors. Specify the floor.");
    const seats = rows.slice(0, intent === "book" ? 1 : 12).map(({ seatId, tableId, label, floorNumber, number }) => ({ seatId, tableId, label, floorNumber, number }));
    return res.json({ kind: intent, seats, startAt: start.toISOString(), endAt: end.toISOString(),
      message: seats.length ? (intent === "book" ? "Confirm this booking to reserve the seat." : preference === "screen"
        ? "Available seats nearest the recorded wall display. Individual monitors are not mapped."
        : "Available seats for the selected interval.") : "No matching available seats were found." });
  });
  app.post("/api/admin/assistant/interpret", requireUser, requireAdministrator, async (req, res) => {
    const text = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!text || text.length > 500) return res.status(400).json({ error: "Enter a command of up to 500 characters." });
    const parsed = parseIntent(text);
    return res.json({ parsed, message: "Review the table, seat, floor and coordinates in the layout editor before confirming." });
  });
}
