// Read-only verification against the configured local DB, or explicitly --neon.
import fs from "node:fs";
import dotenv from "dotenv";
import pg from "pg";
import assert from "node:assert/strict";
import { seatStatusSql } from "./seat-status.js";
import { answerQuestion } from "./assistant.js";
import { interpretLocally } from "./assistant-language.js";

const neon=process.argv.includes("--neon");
const config=dotenv.parse(fs.readFileSync(neon ? ".env.neon.local" : ".env"));
const url=config.DATABASE_URL;
const host=new URL(url).hostname;
if (neon ? !host.endsWith(".neon.tech") : !["localhost","127.0.0.1","[::1]","::1"].includes(host)) throw Error("Database target not verified");
const client=new pg.Client({connectionString:url});
try {
  await client.connect(); await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const now=(await client.query("SELECT now() AS t")).rows[0].t;
  // Read-only synthetic CTEs exercise states even when the live snapshot has no bookings.
  // They shadow table names only within this SELECT and never insert records.
  const fixture=`WITH seats(id,seat_number,table_id,is_active) AS (VALUES
      ('occupied',1,'T1',true),('booked',2,'T1',true),('cancelled',3,'T1',true),
      ('expired',4,'T1',true),('maintenance',5,'T1',true),('inactive',6,'T1',false)),
    library_tables(id,label,floor_number,position,outdoor,is_active) AS
      (VALUES ('T1','T1',3,'{}'::jsonb,false,true)),
    bookings(seat_id,status,checked_in_at,check_in_deadline,start_at,end_at) AS (VALUES
      ('occupied','confirmed',now(),now()+interval '1 hour',now()-interval '5 min',now()+interval '30 min'),
      ('booked','confirmed',NULL::timestamptz,now()+interval '1 hour',now()+interval '10 min',now()+interval '30 min'),
      ('cancelled','cancelled',NULL::timestamptz,now()+interval '1 hour',now(),now()+interval '30 min'),
      ('expired','confirmed',NULL::timestamptz,now()-interval '1 min',now()-interval '20 min',now()+interval '30 min')),
    seat_maintenance(seat_id,start_at,end_at) AS
      (VALUES ('maintenance',now(),now()+interval '30 min')), active_bookings AS (`;
  const fixtureSql=seatStatusSql.replace("WITH active_bookings AS (",fixture);
  const fixtureRows=(await client.query(fixtureSql,[now,new Date(+now+3600000),3])).rows;
  assert.deepEqual(Object.fromEntries(fixtureRows.map(r=>[r.seatId,r.status])),
    {occupied:"occupied",booked:"booked",cancelled:"available",expired:"available",maintenance:"unavailable"});
  console.log("Read-only SQL fixture: occupied, booked, cancelled, no-show, maintenance and inactive passed");
  const compare=`WITH active AS (SELECT * FROM bookings WHERE status='confirmed' AND
    (checked_in_at IS NOT NULL OR check_in_deadline>now()) AND (checked_in_at IS NULL OR end_at>now()))
    SELECT s.id,CASE WHEN EXISTS (SELECT FROM active b WHERE b.seat_id=s.id AND b.checked_in_at IS NOT NULL AND b.start_at<=now() AND b.end_at>now() AND b.start_at<$2 AND b.end_at>$1) THEN 'occupied'
    WHEN EXISTS (SELECT FROM active b WHERE b.seat_id=s.id AND b.start_at<$2 AND b.end_at>$1) THEN 'booked'
    WHEN EXISTS (SELECT FROM seat_maintenance m WHERE m.seat_id=s.id AND m.start_at<$2 AND m.end_at>$1) THEN 'unavailable' ELSE 'available' END AS status
    FROM seats s JOIN library_tables t ON t.id=s.table_id WHERE s.is_active AND t.is_active AND t.floor_number=$3`;
  for (const floor of [3,4]) for (const minutes of [0,60]) {
    const start=new Date(+now+minutes*60000), end=new Date(+start+60000);
    const actual=(await client.query(seatStatusSql,[start,end,floor])).rows;
    const expected=(await client.query(compare,[start,end,floor])).rows;
    assert.deepEqual(new Map(actual.map(s=>[s.seatId,s.status])),new Map(expected.map(s=>[s.id,s.status])));
    const counts=Object.fromEntries(["available","booked","occupied","unavailable"].map(s=>[s,actual.filter(x=>x.status===s).length]));
    console.log(JSON.stringify({database:neon?"neon":"local",floor,minutesFromNow:minutes,counts}));
  }
  const result=await answerQuestion({text:"Find 8 seats together on floor 3",body:{startAt:new Date(+now+3600000),endAt:new Date(+now+7200000)},user:{id:"read-only-test"},pool:client,now,
    interpret:async text=>({parsed:interpretLocally(text),mode:"local"})});
  assert.equal(result.kind,"table-search");
  assert.ok(result.tables.every(t=>t.floorNumber===3 && t.availableCount>=8 && t.seats.length===t.availableCount));
  console.log(`Read-only group search: ${result.tables.length} qualifying tables`);
  // A non-account UUID checks the real ownership-scoped SELECT without reading any student's bookings.
  const own=await answerQuestion({text:"Show my current booking",body:{},user:{id:"00000000-0000-4000-8000-000000000000"},pool:client,now,
    interpret:async text=>({parsed:interpretLocally(text),mode:"local"})});
  assert.equal(own.kind,"bookings"); assert.equal(own.bookings.length,0);
  console.log("Read-only own-bookings query: non-account UUID returned no records");
  await client.query("ROLLBACK");
} catch (error) { await client.query("ROLLBACK").catch(()=>{}); console.error("Read-only verification failed",error.code||error.name);process.exitCode=1; }
finally { await client.end().catch(()=>{}); }
