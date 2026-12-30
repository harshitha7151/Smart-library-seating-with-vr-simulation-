import test from "node:test";
import assert from "node:assert/strict";
import { parseIntent } from "./assistant.js";
import { consecutiveRun, qualifyTables } from "./assistant-search.js";
import { requestedClockRange, matchesClock } from "../shared/assistant-time.js";

const table = (id, count, available, floor = 3) => ({ tableId: id, floorNumber: floor, capacity: count,
  availableCount: available.length, seats: available.map((number) => ({ number, seatId: `${id}-S${number}`, position: { x: 0, z: 0 } })) });

test("group size and floor are extracted across common phrasings", () => {
  for (const q of ["Find 8 seats in one table", "Any table for 8?", "8 people one table", "Need eight seats together", "Are there 8 consecutive seats available?"])
    assert.equal(parseIntent(q).requestedSeats, 8, q);
  assert.equal(parseIntent("Can I get 8 places on floor 3?").floor, 3);
  assert.equal(parseIntent("Find 5 seats on the fourth floor").floor, 4);
  assert.equal(parseIntent("Are there 8 consecutive seats available?").consecutive, true);
});

test("groups never combine tables or confuse capacity with availability", () => {
  const four = [1, 2, 3, 4], eight = [...four, 5, 6, 7, 8];
  assert.equal(qualifyTables([table("A", 8, eight)], { count: 8 }).length, 1);
  assert.equal(qualifyTables([table("A", 4, four), table("B", 4, four)], { count: 8 }).length, 0);
  assert.equal(qualifyTables([table("C", 10, [...four, 5, 6])], { count: 8 }).length, 0);
  assert.equal(qualifyTables([table("A", 8, eight)], { count: 9 }).length, 0);
  assert.equal(consecutiveRun([{ number: 1 }, { number: 3 }, { number: 4 }], 3), null);
  assert.deepEqual(consecutiveRun([{ number: 4 }, { number: 2 }, { number: 3 }], 3).map((s) => s.number), [2, 3, 4]);
});

test("clock ranges preserve noon and local timezone", () => {
  const range = requestedClockRange("Find 8 seats from 10 AM to 12 PM");
  assert.deepEqual(range, { start: { hour: 10, minute: 0 }, end: { hour: 12, minute: 0 } });
  assert.ok(matchesClock(new Date("2026-12-30T04:30:00Z"), range.start, "Asia/Kolkata"));
  assert.equal(requestedClockRange("at 10 AM").invalid, true);
});
