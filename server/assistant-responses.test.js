import test from "node:test";
import assert from "node:assert/strict";
import { answerQuestion } from "./assistant.js";
import { interpretLocally } from "./assistant-language.js";
import { seatStatusSql } from "./seat-status.js";
import { seatSearchSql } from "./assistant-search.js";
import { bookingAnalyticsSql } from "./booking-analytics.js";

// Deterministic fixtures for response contracts. Real SQL is tested separately in
// assistant-status.integration.js in a read-only transaction.
const now = new Date("2030-01-01T10:00:00Z");
const body = {startAt:"2030-01-01T11:00:00Z",endAt:"2030-01-01T12:00:00Z",timeZone:"UTC"};
const rows = [[3,"T5",8,8],[3,"T6",10,6],[4,"T5",4,4],[4,"T7",4,4]].flatMap(([floor,label,capacity,available]) =>
  Array.from({length:capacity},(_,i)=>({seatId:`F${floor}-${label}-S${i+1}`,tableId:`F${floor}-${label}`,label,
    floorNumber:floor,number:i+1,status:i<available ? "available" : i===available ? "booked" : "unavailable",
    position:{x:i,z:floor},outdoor:false,tablePosition:[0,0]})));
const pool = {async query(sql,args) {
  if(sql===bookingAnalyticsSql) return {rows:[{total:1,booking_count:1,seat_count:1,student_count:1}]};
  if(sql===seatStatusSql) return {rows:rows.filter(r=>!args[2] || r.floorNumber===args[2])};
  if(sql===seatSearchSql) {
    const [, ,floor,tables,count]=args;
    const groups=new Map();
    for(const r of rows) {
      if(floor && r.floorNumber!==floor) continue;
      if(tables && !tables.some(t=>r.label===t || r.tableId===t)) continue;
      if(!groups.has(r.tableId)) groups.set(r.tableId,{tableId:r.tableId,label:r.label,floorNumber:r.floorNumber,capacity:0,seats:[],entrance:{pos:[0,0]}});
      const g=groups.get(r.tableId); g.capacity++;
      if(r.status==="available") g.seats.push({seatId:r.seatId,number:r.number,position:r.position});
    }
    return {rows:[...groups.values()].map(g=>({...g,availableCount:g.seats.length})).filter(g=>g.availableCount>=count)};
  }
  if(sql.includes("FROM bookings b WHERE b.user_id=$1") || sql.includes("FROM bookings b WHERE user_id=$1")) {
    assert.equal(args[0],"test-user");
    return {rows:[],rowCount:0};
  }
  if(sql.includes("FROM library_floors f")) return {rows:[
    {floorNumber:3,tableCount:2,seatCount:18,outdoor:false},{floorNumber:4,tableCount:2,seatCount:8,outdoor:false}
  ]};
  if(sql.includes("layout->'entrance'")) return {rows:[{floorNumber:3,entrance:{pos:[0,0]}}]};
  throw Error("Unexpected query");
}};
const ask = (text,extra={}) => answerQuestion({text,body:{...body,...extra},user:{id:"test-user",isAdmin:false},pool,now,
  interpret:async q=>({parsed:interpretLocally(q),mode:"local"})});
const cases = [
  ["Hello","text",/Hello/],["Hi","text",/Hello/],["Good morning","text",/Hello/],["Thanks","text",/welcome/],
  ["What can you do?","text",/find seats/],["How do I book a seat?","text",/confirm/],
  ["How can I cancel my booking?","text",/My Bookings/],["Why is my booking not working?","text",/overlap/],
  ["What happens if I miss my booking?","text",/no-show/],["How do I switch floors?","text",/selector/],
  ["How do I reach a booked seat?","text",/starting point/],["Can I book another seat?","text",/overlap/],
  ["Find 8 seats at one table","table-search",/Matching tables/],["Find 10 seats together","table-search",/No single table/],
  ["Find 8 seats on floor 3","table-search",/Matching tables/],["Find 8 seats on floor 4","table-search",/No single table/],
  ["Find 4 seats together on floor 4","table-search",/Matching tables/],["Need 5 ppl together","table-search",/Matching tables/],
  ["Any table for 6?","table-search",/Matching tables/],["Find 7 consecutive seats","table-search",/Matching tables/],
  ["Find 9 consecutive seats","table-search",/No single table/],["Which table has the most available seats?","table-search",/Matching tables/],
  ["Find 30 seats together","table-search",/No single table/],["Find 0 seats","clarify",/between 1 and 100/],
  ["Find seats on floor 5","clarify",/floors 3 and 4/],["Find seats near charging sockets","clarify",/not recorded/],
  ["Find seats near a window","clarify",/not recorded/],["Find seats on the third floor","seats",/available/],
  ["Any seats in 4th?","seats",/available/],["Show free places","seats",/available/],
  ["Find availble seats on floor 3","seats",/available/],["Where can I sit?","seats",/available/],
  ["Show booked seats","status",/matching seats/],["Show booked seats on floor 4","status",/No seats/],
  ["Show occupied seats","status",/No seats/],["Show seats under maintenance","status",/matching seats/],
  ["Which seats are unavailable?","status",/matching seats/],["Show available and booked seats separately","status",/matching seats/],
  ["Which tables have booked seats?","status",/matching seats/],["How many seats are booked right now?","text",/1 booking records/],
  ["Is T5-S3 booked on floor 3?","status",/matching seat status/],["Is T6-S8 available on floor 3?","status",/Seat status/],
  ["Is T5-S99 booked?","status",/not found/],["Show my current booking","bookings",/no current/],
  ["Cancel my booking","cancel",/no active/],["Where is my booked seat?","navigate",/no active/],
  ["Navigate to my booked seat","navigate",/no active/],["Book T5 seat 3 on floor 3","book",/Confirm below/],
  ["Book T6 seat 8 on floor 3","clarify",/not available/],["Book T5 seat 3","clarify",/multiple floors/],
  ["Book a seat","clarify",/exact seat/],["Where is table T5?","locate",/Matching tables/],
  ["How many floors are available?","text",/third and fourth/],["How many seats are on floor 3?","text",/18 active seats/],
  ["Which floor has more seats?","text",/Floor 3 has more/],["Where is the fourth floor entrance?","entrances",/mapped entrance/],
  ["What facilities are available?","text",/charging points/],["Show this one","clarify",/Which seat/],
  ["What is photosynthesis?","text",/SeatSpace/],["Add six seats to T11","forbidden"],
  ["Move T8 to floor 4","forbidden"],["Deactivate seat S4 from T11","forbidden"]
];
for(const [question,kind,message] of cases) test(`response: ${question} => ${kind}`,async()=>{
  const result=await ask(question);
  if(kind==="forbidden") return assert.equal(result.forbidden,true);
  assert.equal(result.kind,kind);
  if(message) assert.match(result.message,message);
  if(result.kind==="table-search") for(const t of result.tables) assert.ok(t.seats.length>=result.requestedSeats);
});
test("response: follow-up retains floor and rechecks selected seat",async()=>{
  const first=await ask("Find 4 seats on floor 4");
  const second=await ask("Show the second one",{context:first.context});
  assert.equal(second.kind,"table-search");
  assert.ok(second.tables.every(t=>t.floorNumber===4));
});
test("response: selected interval must match question clock",async()=>{
  const result=await ask("Find 4 seats from 10 AM to 12 PM");
  assert.equal(result.kind,"clarify");
  assert.match(result.message,/Confirm both times/);
});
test("response: changing floors retains group size and checks the new floor",async()=>{
  const first=await ask("Find 6 seats together on floor 3");
  assert.equal(first.tables[0].availableCount>=6,true);
  const next=await ask("What about the fourth floor?",{context:first.context});
  assert.equal(next.kind,"table-search");assert.equal(next.requestedSeats,6);
  assert.equal(next.tables.length,0);
  assert.ok(next.alternatives.every(t=>t.floorNumber===4));
});
