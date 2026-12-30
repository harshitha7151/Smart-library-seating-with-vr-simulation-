// Read-only checks against the live floor layouts. No bookings are created.
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pool from "./db.js";
import { planRoute, createWalkability, navigationStarts } from "./navigation.js";
import app from "./app.js";
import { findNavigationBooking } from "./navigation-booking.js";

const client = await pool.connect();
let server;
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  for (const floor of [3, 4]) {
    const { rows } = await client.query(`SELECT f.layout, COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',t.id,'label',t.label,'position',t.position,'dimensions',t.dimensions,'rotation',t.rotation,
      'seats',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'position',s.position,'number',s.seat_number))
        FROM seats s WHERE s.table_id=t.id AND s.is_active),'[]'::jsonb)))
      FROM library_tables t WHERE t.floor_number=f.floor_number AND t.is_active),'[]'::jsonb) AS tables
      FROM library_floors f WHERE floor_number=$1`, [floor]);
    assert.equal(rows.length, 1);
    const { layout, tables } = rows[0];
    const starts = navigationStarts(layout, tables);
    let route = null, target = null, start = null;
    for (const table of tables.filter((t) => t.dimensions[0] > 0 && t.dimensions[1] > 0)) {
      target = table.seats[0];
      start = starts.find((point) => point.id === `table:${table.id}`);
      if (target && start) route = planRoute(layout, tables, target.id, start.position);
      if (route) break;
    }
    assert.ok(route, `No route found from a mapped floor ${floor} starting point`);
    assert.equal(route.seatId, target.id);
    assert.deepEqual(route.destination, { x: target.position.x, z: target.position.z });
    const walkable = createWalkability(layout, tables);
    assert.ok(route.points.every(walkable));
    const entranceRoute = planRoute(layout, tables, target.id);
    console.log(`Floor ${floor}: mapped-start route to ${route.seatId} verified, ${route.points.length} points; entrance route ${entranceRoute ? "available" : "unreachable"}`);
    assert.equal(planRoute(layout, tables, "nonexistent-seat"), null);
  }
  const active = await client.query(`SELECT b.id,b.user_id FROM bookings b JOIN seats s ON s.id=b.seat_id
    JOIN library_tables t ON t.id=s.table_id WHERE b.status='confirmed' AND b.end_at>now() AND s.is_active AND t.is_active
    AND (b.checked_in_at IS NOT NULL OR b.check_in_deadline>now()) LIMIT 1`);
  if (active.rowCount) {
    const { id, user_id: userId } = active.rows[0];
    assert.ok(await findNavigationBooking(client, id, userId));
    assert.equal(await findNavigationBooking(client, id, randomUUID()), null);
    console.log("Booking ownership verified against a live active booking");
  } else console.log("No active booking available for ownership verification");
  const fixture = `WITH bookings AS (
    SELECT id,user_id,seat_id,status,now()+interval '1 hour' AS end_at, NULL::timestamptz AS checked_in_at,
      now()+interval '10 minutes' AS check_in_deadline FROM (VALUES
      ('booking-a','student-a','seat-a','confirmed'),('booking-b','student-a','seat-a','cancelled')) v(id,user_id,seat_id,status)
  ), seats AS (SELECT 'seat-a'::text AS id,'table-a'::text AS table_id,1 AS seat_number,
    '{"x":1,"z":2}'::jsonb AS position,true AS is_active),
  library_tables AS (SELECT 'table-a'::text AS id,'T1'::text AS label,3 AS floor_number,true AS is_active) `;
  const fixtureDb = { query: (sql, args) => client.query(fixture + sql, args) };
  assert.equal((await findNavigationBooking(fixtureDb, "booking-a", "student-a")).seat_id, "seat-a");
  assert.equal(await findNavigationBooking(fixtureDb, "booking-a", "student-b"), null);
  assert.equal(await findNavigationBooking(fixtureDb, "booking-b", "student-a"), null);
  console.log("PostgreSQL read-only fixtures reject other students and cancelled bookings");
  await client.query("ROLLBACK");
  server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/navigation/bookings/00000000-0000-0000-0000-000000000000?destinationOnly=1`);
  assert.equal(response.status, 401);
  console.log("Unauthenticated destination request rejected");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Navigation verification failed", error.message);
  process.exitCode = 1;
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  client.release(); await pool.end();
}
