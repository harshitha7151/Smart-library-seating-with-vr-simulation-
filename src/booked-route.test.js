import test from "node:test";
import assert from "node:assert/strict";
import { boundarySegments, destinationKey, routeMapBounds, routeMatchesDestination } from "./booked-route.js";
import { notifyBookingChanged, watchBookingChanges } from "./booking-events.js";

const destination = { bookingId: "b", seatId: "s", tableId: "t", floorNumber: 4, position: { x: 2, z: 3 } };
const route = { bookingId: "b", seatId: "s", tableId: "t", floorNumber: 4,
  destination: { x: 2, z: 3 }, points: [{ x: 0, z: 0 }, { x: 1, z: 2 }] };

test("preview rejects another booking, floor, seat, table or moved destination", () => {
  assert.equal(routeMatchesDestination(route, destination), true);
  for (const change of [{ bookingId: "other" }, { seatId: "other" }, { tableId: "other" },
    { floorNumber: 3 }, { position: { x: 2, z: 4 } }])
    assert.equal(routeMatchesDestination(route, { ...destination, ...change }), false);
  assert.equal(routeMatchesDestination({ ...route, points: [{ x: NaN, z: 0 }] }, destination), false);
  assert.equal(routeMatchesDestination(route, null), false);
  assert.notEqual(destinationKey(destination), destinationKey({ ...destination, position: { x: 1, z: 3 } }));
});

test("map bounds and mapped boundary openings use actual layout geometry", () => {
  assert.equal(routeMapBounds([]), null);
  const bounds = routeMapBounds([{ x: 0, z: 0, w: 4, d: 6 }]);
  assert.deepEqual(bounds, { x: -2.4, z: -3.4, width: 4.8, height: 6.8 });
  const segments = boundarySegments({ x1: 0, z1: 0, x2: 10, z2: 0 },
    [{ x: 5, z: 0, width: 2 }, { x: 2, z: 5, width: 2 }]);
  assert.deepEqual(segments, [{ x1: 0, z1: 0, x2: 4, z2: 0 }, { x1: 6, z1: 0, x2: 10, z2: 0 }]);
});

test("booking changes notify the preview and unsubscribe cleanly", () => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    let count = 0;
    const stop = watchBookingChanges(() => count++);
    notifyBookingChanged();
    assert.equal(count, 1);
    stop();
    notifyBookingChanged();
    assert.equal(count, 1);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
