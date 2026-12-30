import test from "node:test";
import assert from "node:assert/strict";
import { createWalkability, navigationStarts, planRoute } from "./navigation.js";
import { parseIntent } from "./assistant.js";
import { rotatedOffset } from "./layout-admin.js";

const layout = { zones:[{id:"hall",x:0,z:0,w:10,d:10}], walls:[], patioBoundaries:[], shelves:[], plants:[], furniture:{}, entrance:{pos:[0,4]} };
const tables = [{id:"T1",label:"T1",position:[0,-2],dimensions:[0.5,0.5],rotation:0,seats:[{id:"T1-S1",position:{x:0,z:-1.3,rotation:0}}]}];

test("route reaches the seat approach without crossing obstacles", () => {
  const route=planRoute(layout,tables,"T1-S1");
  assert.ok(route); assert.equal(route.seatId,"T1-S1"); assert.deepEqual(route.destination,{x:0,z:-1.3});
  assert.ok(route.points.length>=2);
  const walkable=createWalkability(layout,tables);
  for(let i=1;i<route.points.length;i++) for(let j=0;j<=20;j++) {
    const a=route.points[i-1],b=route.points[i],t=j/20;
    assert.ok(walkable({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t}));
  }
});
test("a wall across the floor prevents a route", () => {
  assert.equal(planRoute({...layout,walls:[{x1:-5,z1:0,x2:5,z2:0}]},tables,"T1-S1"),null);
  assert.equal(planRoute(layout,tables,"unknown"),null);
});

test("mapped starting points are walkable and can be used for routing", () => {
  const starts = navigationStarts({ ...layout, shelves: [{x:-3,z:1,w:0.5,d:2}] }, tables);
  assert.equal(starts[0].id, "entrance");
  const point = starts.find((start) => start.id === "bookshelf");
  assert.ok(point);
  assert.ok(createWalkability(layout, tables)(point.position));
  assert.equal(planRoute(layout, tables, "T1-S1", point.position)?.seatId, "T1-S1");
  assert.equal(planRoute(layout, tables, "T1-S1", { x: 0, z: -2 }), null);
});

test("walkability respects table half-extents and only mapped patio doors", () => {
  const walkable = createWalkability({ ...layout,
    patioBoundaries: [{ x1: 0, z1: -5, x2: 0, z2: 5 }],
    doors: [{ x: 0, z: 0, width: 1.2 }],
  }, tables);
  assert.equal(walkable({ x: 0, z: 0 }), true);
  assert.equal(walkable({ x: 0, z: 1 }), false);
  assert.equal(walkable({ x: 0.6, z: -2 }), false);
  assert.equal(walkable({ x: 0.8, z: -2 }), true);
});
test("intent extraction asks the service for real data and recognizes commands", () => {
  assert.equal(parseIntent("Find seats on the third floor away from the entrance").floor,3);
  assert.equal(parseIntent("Find seats on the third floor away from the entrance").preference,"away-entrance");
  assert.deepEqual(parseIntent("Book T11 seat 5").tables,["T11"]);
  assert.equal(parseIntent("Book T11 seat 5").seat,5);
  assert.equal(parseIntent("Cancel my booking").intent,"cancel");
  assert.equal(parseIntent("Take me to my booked seat").intent,"navigate");
  assert.equal(parseIntent("Add six seats to T11").count,6);
  assert.equal(parseIntent("Move T8 to the fourth floor").floor,4);
  assert.deepEqual(parseIntent("Move seat S5 from T11 to T15").tables,["T11","T15"]);
});
test("table rotation moves attached offsets consistently", () => {
  const [x,z]=rotatedOffset(1,0,Math.PI/2);
  assert.ok(Math.abs(x)<1e-8); assert.ok(Math.abs(z+1)<1e-8);
});
