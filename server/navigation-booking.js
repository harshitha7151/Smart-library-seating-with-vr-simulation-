// Resolve destinations from the current seat assignment after checking ownership.
export async function findNavigationBooking(db, bookingId, userId) {
  const result = await db.query(`SELECT b.id AS "bookingId",b.seat_id,t.id AS "tableId",t.label AS "tableLabel",
      t.floor_number,s.seat_number AS "seatNumber",s.position FROM bookings b
    JOIN seats s ON s.id=b.seat_id JOIN library_tables t ON t.id=s.table_id
    WHERE b.id=$1 AND b.user_id=$2 AND b.status='confirmed' AND b.end_at>now()
      AND (b.checked_in_at IS NOT NULL OR b.check_in_deadline>now()) AND s.is_active AND t.is_active`, [bookingId, userId]);
  return result.rows[0] ?? null;
}
