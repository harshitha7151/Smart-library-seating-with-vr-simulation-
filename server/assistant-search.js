// Search results are grouped by the database table ID, never by display label.
export const seatSearchSql = `WITH seat_state AS (
  SELECT t.id AS "tableId", t.label, t.floor_number AS "floorNumber",
    s.id AS "seatId", s.seat_number AS number, s.position,
    f.layout->'entrance' AS entrance, f.layout->'furniture' AS furniture,
    NOT EXISTS (SELECT 1 FROM bookings b WHERE b.seat_id=s.id AND b.status='confirmed'
      AND (b.checked_in_at IS NOT NULL OR b.check_in_deadline > now())
      AND b.start_at<$2 AND b.end_at>$1)
    AND NOT EXISTS (SELECT 1 FROM seat_maintenance m WHERE m.seat_id=s.id
      AND m.start_at<$2 AND m.end_at>$1) AS available
  FROM seats s JOIN library_tables t ON t.id=s.table_id
  JOIN library_floors f ON f.floor_number=t.floor_number
  WHERE s.is_active AND t.is_active AND t.floor_number IN (3,4)
    AND ($3::smallint IS NULL OR t.floor_number=$3)
    -- Zero-sized records represent distributed seating areas, not one physical table.
    AND ($6::boolean OR ((t.dimensions->>0)::float8 > 0 AND (t.dimensions->>1)::float8 > 0))
    AND ($4::text[] IS NULL OR upper(t.id)=ANY($4) OR upper(t.label)=ANY($4) OR upper(split_part(t.label,' ',1))=ANY($4)
      OR EXISTS (SELECT 1 FROM unnest($4::text[]) AS q(label) WHERE upper(t.id) LIKE '%-' || q.label))
), grouped AS (
  SELECT "tableId", label, "floorNumber", count(*)::int AS capacity,
    count(*) FILTER (WHERE available)::int AS "availableCount",
    jsonb_agg(jsonb_build_object('seatId',"seatId",'number',number,'position',position)
      ORDER BY number) FILTER (WHERE available) AS seats,
    entrance, furniture
  FROM seat_state GROUP BY "tableId", label, "floorNumber", entrance, furniture
) SELECT * FROM grouped WHERE "availableCount">=$5 ORDER BY "availableCount" DESC, "tableId"`;

// Seat numbers must be consecutive within one table when explicitly requested.
export function consecutiveRun(seats, count) {
  let run = [];
  for (const seat of [...(seats || [])].sort((a, b) => a.number - b.number)) {
    if (run.length && seat.number !== run.at(-1).number + 1) run = [];
    run.push(seat);
    if (run.length >= count) return run;
  }
  return null;
}

export function qualifyTables(rows, { count, consecutive, preference }) {
  const metric = (row) => {
    const point = preference === "screen" ? row.furniture?.screen?.pos : row.entrance?.pos;
    if (!point) return Infinity;
    const seats = row.seats || [];
    return Math.min(...seats.map((s) => Math.hypot(s.position.x - point[0], s.position.z - point[1])));
  };
  return rows.flatMap((row) => {
    const seats = row.seats || [];
    const run = consecutive ? consecutiveRun(seats, count) : null;
    if (seats.length < count || (consecutive && !run)) return [];
    if (preference === "screen" && !row.furniture?.screen?.pos) return [];
    if (["entrance", "away-entrance"].includes(preference) && !row.entrance?.pos) return [];
    return [{ ...row, matchingSeats: run || seats.slice(0, count) }];
  }).sort((a, b) => preference === "away-entrance" ? metric(b) - metric(a)
    : preference ? metric(a) - metric(b) : b.availableCount - a.availableCount);
}
