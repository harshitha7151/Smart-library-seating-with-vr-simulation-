// Read-only verification against the configured PostgreSQL database.
import "dotenv/config";
import assert from "node:assert/strict";
import pool, { closePostgres } from "./db.js";
import { neverBookedSeatsSql } from "./seat-status.js";

const client=await pool.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const now=(await client.query("SELECT now() AS time")).rows[0].time;
  for (const floor of [3,4]) {
    const actual=(await client.query(neverBookedSeatsSql,[now,new Date(+now+1),floor])).rows;
    const expected=(await client.query(`SELECT s.id FROM seats s JOIN library_tables t ON t.id=s.table_id
      WHERE s.is_active AND t.is_active AND t.floor_number=$1
      AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.seat_id=s.id)`,[floor])).rows;
    assert.deepEqual(new Set(actual.map(s=>s.seatId)),new Set(expected.map(s=>s.id)));
    assert.ok(actual.every(s=>s.floorNumber===floor && ["available","booked","occupied","unavailable"].includes(s.status)));
    console.log(`Floor ${floor}: ${actual.length} never-booked active seats verified`);
  }
  await client.query("ROLLBACK");
} catch (error) {
  await client.query("ROLLBACK").catch(()=>{});
  console.error("Read-only history verification failed:",error.code || error.name);
  process.exitCode=1;
} finally { client.release(); await closePostgres(); }
