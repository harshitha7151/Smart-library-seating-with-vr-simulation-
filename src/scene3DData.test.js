import test from "node:test";
import assert from "node:assert/strict";
import * as layout from "./scene3DData.js";
import { tableDisplayLabel } from "./layoutLabels.js";

test("fourth-floor upper shelf fits inside the study room", () => {
  const room = layout.floor4.floorZones.find((zone) => zone.id === "upper-study");
  const shelf = layout.floor4.shelves[2];
  assert.ok(Math.abs(shelf.x - room.x) + shelf.w / 2 <= room.w / 2);
  assert.ok(Math.abs(shelf.z - room.z) + shelf.d / 2 <= room.d / 2);
});

test("fourth-floor tables have distinct readable map labels without changing stable IDs", () => {
  const labels = layout.floor4.tables.map((table) => tableDisplayLabel(table, true));
  assert.equal(labels.length, 14);
  assert.equal(new Set(labels).size, 14);
  assert.equal(tableDisplayLabel({ id: "F4-T1", label: "T" }, true), "T1");
  assert.equal(tableDisplayLabel({ id: "F4-UPPER-1", label: "" }), "Upper study 1 (U1)");
  assert.equal(tableDisplayLabel({ id: "F4-T1", label: "Quiet table" }), "Quiet table");
  assert.equal(tableDisplayLabel({ id: "T14", label: "T14(4)" }), "T14(4)");
});

test("both separate floor models exist and keep stable floor identities", () => {
  assert.ok(layout.floor3);
  assert.ok(layout.floor4);
  assert.equal(layout.floor3.id, "floor-3");
  assert.equal(layout.floor4.id, "floor-4");
});

test("third-floor table IDs and seat IDs are unique and capacities match", () => {
  const tables = layout.floor3.tables;
  assert.equal(tables.length, 24);
  assert.equal(new Set(tables.map(({ id }) => id)).size, tables.length);
  assert.equal(tables.reduce((count, table) => count + table.seats, 0), 154);
  for (const table of tables) assert.equal(table.chairPositions.length, table.seats, table.id);
  assert.ok(tables.some(({ id, label }) => id === "T14" && label.includes("T14")));
  assert.ok(tables.some(({ id, label }) => id === "T20" && label.includes("T20")));
});

test("offline layout still draws every seat without presenting it as bookable", () => {
  const seats = layout.buildSeatState(layout.floor3.tables, {}, layout.STATUS.UNKNOWN);
  assert.equal(Object.keys(seats).length, 154);
  assert.ok(Object.values(seats).every((status) => status === layout.STATUS.UNKNOWN));
});

test("tables use the same image-pixel-to-metre scale as the floor zones", () => {
  const leftPatioTable = layout.floor3.tables.find(({ id }) => id === "T1");
  const largeTable = layout.floor3.tables.find(({ id }) => id === "T6");
  assert.deepEqual(leftPatioTable.size, [0.6, 0.6]);
  assert.deepEqual(largeTable.size, [2, 0.48]);
  assert.ok(layout.floor3.floorZones.some(({ id }) => id === "left-patio"));
  assert.ok(layout.floor3.floorZones.some(({ id }) => id === "garden-patio"));
});

test("garden tables have eight separate chairs around their long sides", () => {
  for (const table of layout.floor3.tables.filter(({ id }) => /^T(?:1[7-9]|2[0-3])$/.test(id))) {
    const left = table.chairPositions.filter(([x]) => x < -0.5);
    const right = table.chairPositions.filter(([x]) => x > 0.5);
    const ends = table.chairPositions.filter(([x]) => Math.abs(x) < 0.01);
    assert.equal(left.length, 3, table.id);
    assert.equal(right.length, 3, table.id);
    assert.equal(ends.length, 2, table.id);
  }
});

test("the marked table-side partition is open and entrance doors remain represented", () => {
  // The partition at x=608 was removed at the user's request.
  const x = (608 - 680) / 50;
  const zStart = (181 - 400) / 50;
  const zEnd   = (400 - 400) / 50;   // 0.0 — extended endpoint past T14
  assert.ok(
    !layout.floor3.wallSegments.some(
      (wall) => wall.x1 === x && wall.x2 === x && wall.z1 === zStart && wall.z2 === zEnd,
    ),
    `The marked wall at world-x=${x} should be absent`,
  );
  assert.ok(layout.floor3.doors.some(({ id }) => id === "entry-left"));
  assert.ok(layout.floor3.doors.some(({ id }) => id === "entry-right"));
});

test("fourth-floor seats have stable unique IDs and chair counts match the reference-derived layout", () => {
  const tables = layout.floor4.tables;
  const seats = tables.flatMap((table) => table.chairPositions.map((_, index) => `${table.id}-S${index + 1}`));
  assert.equal(tables.length, 14);
  assert.equal(seats.length, 95);
  assert.equal(new Set(tables.map(({ id }) => id)).size, tables.length);
  assert.equal(new Set(seats).size, seats.length);
  for (const table of tables) assert.equal(table.seats, table.chairPositions.length, table.id);
  assert.equal(tables.find(({ id }) => id === "F4-PERIMETER").seats, 31);
  const officeLabel = layout.floor4.roomLabels.find(({ id }) => id === "hod");
  const officeZone = layout.floor4.floorZones.find(({ id }) => id === "hod-office");
  assert.ok(officeLabel?.label.includes("Librarian / Library") && officeLabel.label.includes("HOD Office"));
  assert.ok(officeLabel.x >= officeZone.x - officeZone.w / 2 && officeLabel.x <= officeZone.x + officeZone.w / 2);
  assert.ok(officeLabel.z >= officeZone.z - officeZone.d / 2 && officeLabel.z <= officeZone.z + officeZone.d / 2);
  assert.ok(layout.floor4.tables.every(({ id }) => !id.startsWith("F4-HOD")), "HOD office has no reservable table groups");
  assert.ok(layout.floor4.fitBounds[0] > 0 && layout.floor4.fitBounds[1] > 0);
});

test("adding the fourth-floor layout leaves the approved third-floor counts and IDs unchanged", () => {
  assert.equal(layout.floor3.tables.length, 24);
  assert.equal(layout.floor3.tables.reduce((sum, table) => sum + table.seats, 0), 154);
  assert.ok(layout.floor3.tables.some(({ id }) => id === "T14"));
  assert.ok(layout.floor3.tables.some(({ id }) => id === "T20"));
  assert.equal(layout.floor4.tables.some(({ id }) => layout.floor3.tables.some((existing) => existing.id === id)), false);
});

test("third-floor reception and table rows open into the hall", () => {
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  assert.ok(!layout.floor3.wallSegments.some((w) => near(w.x1, 1.24) && near(w.x2, 1.24)
    && near(w.z1, 1.56) && near(w.z2, 7.58)));
  assert.ok(!layout.floor3.wallSegments.some((w) => near(w.x1, -1.44) && near(w.x2, -1.44)
    && near(w.z1, -4.38) && near(w.z2, 0)));
  assert.ok(layout.floor3.wallSegments.some((w) => near(w.x1, 1.24) && near(w.z1, 7.58)
    && near(w.x2, 2.7) && near(w.z2, 7.58)));
});
