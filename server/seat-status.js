// Shared with the map and booking reads. Expiry is evaluated without mutating rows.
export function effectiveBookingStatus(alias) {
  return `CASE WHEN ${alias}.status = 'confirmed' AND ${alias}.checked_in_at IS NULL
                    AND ${alias}.check_in_deadline <= now() THEN 'no_show'
               WHEN ${alias}.status = 'confirmed' AND ${alias}.checked_in_at IS NOT NULL
                    AND ${alias}.end_at <= now() THEN 'completed'
               ELSE ${alias}.status END`;
}

// Only public seat metadata and state are returned. No student or booking identifiers.
export const seatStatusSql = `WITH active_bookings AS (
  SELECT * FROM bookings b WHERE ${effectiveBookingStatus("b")} = 'confirmed'
) SELECT s.id AS "seatId", s.seat_number AS number, t.id AS "tableId", t.label,
  t.floor_number AS "floorNumber", t.position AS "tablePosition", t.outdoor,
  CASE WHEN EXISTS (SELECT FROM active_bookings b WHERE b.seat_id=s.id AND b.checked_in_at IS NOT NULL
      AND b.start_at<=now() AND b.end_at>now() AND b.start_at<$2 AND b.end_at>$1) THEN 'occupied'
    WHEN EXISTS (SELECT FROM active_bookings b WHERE b.seat_id=s.id AND b.start_at<$2 AND b.end_at>$1) THEN 'booked'
    WHEN EXISTS (SELECT FROM seat_maintenance m WHERE m.seat_id=s.id AND m.start_at<$2 AND m.end_at>$1) THEN 'unavailable'
    ELSE 'available' END AS status
  FROM seats s JOIN library_tables t ON t.id=s.table_id
  WHERE s.is_active AND t.is_active AND t.floor_number IN (3,4)
    AND ($3::smallint IS NULL OR t.floor_number=$3) ORDER BY t.floor_number,t.id,s.seat_number`;

// History means any booking row, including cancelled and expired reservations.
// Current status remains independent and uses the same rules as the seat map.
export const neverBookedSeatsSql = `SELECT current_seats.* FROM (${seatStatusSql}) current_seats
  WHERE NOT EXISTS (SELECT 1 FROM bookings history WHERE history.seat_id=current_seats."seatId")`;
