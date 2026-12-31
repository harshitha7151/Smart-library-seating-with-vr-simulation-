// Read-only PostgreSQL verification. Fixture rows are CTEs and never touch stored data.
import "dotenv/config";
import assert from "node:assert/strict";
import pool from "./db.js";
import { seatSearchSql, qualifyTables } from "./assistant-search.js";
import express from "express";
import { registerAssistant } from "./assistant.js";
import { interpretLocally } from "./assistant-language.js";

const fixture = `WITH library_floors AS (
  SELECT n::smallint AS floor_number, '{"entrance":{"pos":[0,0]}}'::jsonb AS layout FROM generate_series(3,4) n
), library_tables AS (
  SELECT id, label, floor_number::smallint, true AS is_active, '[1,1]'::jsonb AS dimensions
  FROM (VALUES ('A','A',3),('B','B',3),('C','C',4)) t(id,label,floor_number)
), seats AS (
  SELECT t.id || '-' || n AS id,t.id AS table_id,n AS seat_number,true AS is_active,
    jsonb_build_object('x',n,'z',0) AS position FROM library_tables t
  CROSS JOIN LATERAL generate_series(1,CASE WHEN t.id='A' THEN 8 ELSE 4 END) n
), bookings AS (
  SELECT 'A-1'::text AS seat_id,'confirmed'::text AS status,'2030-01-01 10:00Z'::timestamptz AS start_at,
    '2030-01-01 11:00Z'::timestamptz AS end_at, NULL::timestamptz AS checked_in_at,
    '2030-01-01 10:10Z'::timestamptz AS check_in_deadline
), seat_maintenance AS (
  SELECT 'A-2'::text AS seat_id,'2030-01-01 10:00Z'::timestamptz AS start_at,'2030-01-01 11:00Z'::timestamptz AS end_at
), seat_state AS (`;
const fixtureSql = seatSearchSql.replace("WITH seat_state AS (", fixture);
const client = await pool.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const query = async (start, end, floor, count) => (await client.query(fixtureSql, [start,end,floor,null,count,false])).rows;
  const before = await query("2030-01-01 09:00Z", "2030-01-01 10:00Z", 3, 8);
  assert.equal(before.length, 1); assert.equal(before[0].availableCount, 8);
  const overlap = await query("2030-01-01 10:30Z", "2030-01-01 11:30Z", 3, 8);
  assert.equal(overlap.length, 0);
  const six = await query("2030-01-01 10:30Z", "2030-01-01 11:30Z", 3, 6);
  assert.equal(six[0].availableCount, 6); assert.ok(!six[0].seats.some((s) => [1,2].includes(s.number)));
  assert.equal((await query("2030-01-01 11:00Z", "2030-01-01 12:00Z", 4, 8)).length, 0);
  assert.equal((await query("2030-01-01 10:30Z", "2030-01-01 11:30Z", 3, 9)).length, 0);
  const start = new Date(Date.now()+3600000), end = new Date(+start+3600000);
  for (const floor of [3,4]) {
    const result = await client.query(seatSearchSql, [start,end,floor,null,1,false]);
    assert.ok(result.rows.every((t) => t.floorNumber === floor && t.availableCount === t.seats.length));
    assert.equal(qualifyTables(result.rows,{count:8}).length, result.rows.filter((t) => t.availableCount >= 8).length);
    console.log(`Live floor ${floor}: ${result.rowCount} physical tables with available seats`);
  }
  const app = express();
  app.use(express.json());
  const testUser = (req, _res, next) => { req.user = { id: "test-only", isAdmin: false }; next(); };
  registerAssistant(app, { pool: client, requireUser: testUser, requireAdministrator: (_req, res) => res.sendStatus(403),
    aiClient:{interpret:async text=>({parsed:interpretLocally(text),mode:"local"}),explain:async result=>result} });
  const server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
  try {
    for (const message of ["Find 8 seats in one table", "Any table for 8?", "Find 5 seats on the fourth floor", "Find 100 seats together"]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/assistant/interpret`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, startAt: start, endAt: end }),
      });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.kind, "table-search");
      assert.ok(body.tables.every((t) => t.availableCount >= body.requestedSeats && t.seats.length === t.availableCount));
      if (message.includes("fourth")) assert.ok(body.tables.every((t) => t.floorNumber === 4));
      if (message.includes("100")) assert.equal(body.tables.length, 0);
    }
  } finally { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
  await client.query("ROLLBACK");
  console.log("Read-only PostgreSQL search checks passed");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Search verification failed", error.code || error.name);
  process.exitCode = 1;
} finally { client.release(); await pool.end(); }
