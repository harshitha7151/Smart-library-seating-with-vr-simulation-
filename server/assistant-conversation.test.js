import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { interpretLocally, resolveReferences } from "./assistant-language.js";
import { answerQuestion, registerAssistant } from "./assistant.js";
import { seatStatusSql } from "./seat-status.js";
import { seatSearchSql } from "./assistant-search.js";
import { seatHistorySql } from "./booking-analytics.js";

// These are language/contract tests, not claims about live seat availability.
const cases = [
  ["Hello","chat","greeting"],["Hi!","chat","greeting"],["Good morning","chat","greeting"],
  ["Thank you","chat","thanks"],["Can you help me?","help","capabilities"],["What can you do?","help","capabilities"],
  ["How does SeatSpace work?","help","capabilities"],["I am confused about choosing a seat","help","booking"],
  ["How do I book a seat?","help","booking"],["I don't understand how to book","help","booking"],
  ["How can I cancel my booking?","help","cancel"],["Why is my booking not working?","help","booking-problem"],
  ["What happens if I miss my booking?","help","check-in"],["How do I check in?","help","check-in"],
  ["How do I switch floors?","help","floor-switch"],["How do I reach a booked seat?","help","navigation"],
  ["Show my current booking","bookings"],["Show my bookings","bookings"],["Cancel my booking","cancel"],
  ["Navigate to my booked seat","navigate"],["Take me to my booked seat","navigate"],
  ["Which seats are available?","search"],["Are there 5 seats available on the third floor?","search","availability",3,5],
  ["Find an available seat near the entrance","search","availability",null,null,"entrance"],
  ["Show me available seats on the fourth floor","search","availability",4],
  ["Which tables have the most available seats?","search"],["Is seat T5-S3 available?","search"],
  ["Find 4 seats together","search","availability",null,4],["I need 8 seats at one table","search","availability",null,8],
  ["Find a table with 6 consecutive available seats","search","availability",null,6],
  ["Can my group of 5 people sit together?","search","availability",null,5],
  ["Find a table for 8","search","availability",null,8],["need 5 ppl together","search","availability",null,5],
  ["any seats in 3rd?","search","availability",3],["where can i sit","search"],
  ["show free places","search"],["8 seats one table","search","availability",null,8],
  ["Find availble seats on floor 4","search","availability",4],["Show booked seats","status","booked"],
  ["Show all currently booked seats","status","booked"],["Which seats are booked on the third floor?","status","booked",3],
  ["Show booked seats on the fourth floor","status","booked",4],["Which tables have booked seats?","status","booked"],
  ["How many seats are booked right now?","analytics","analytics"],["Is T5-S3 booked?","status","booked"],
  ["Show booked seats on both floors","status","booked"],["Show available and booked seats separately","status","all-status"],
  ["Which seats are not available?","status","unavailable"],["Show occupied seats","status","occupied"],
  ["Show seats under maintenance","status","maintenance"],["Book T11 seat 5","book"],
  ["Can I book it?","book"],["Book the second one","book"],["Show me the second one","search"],
  ["Show this one","search"],["Which table has the most?","search"],["Show more options","search"],
  ["Where is table T12?","locate"],["Where is the fourth floor entrance?","info","entrance",4],
  ["How many floors are available?","info","floors"],["How many seats are there?","info","counts"],
  ["How many tables on each floor?","info","counts"],["Which floor has more seats?","info","counts"],
  ["What facilities are available?","info","facilities"],["Where are outdoor seating areas?","info","outdoors"],
  ["Find a seat away from the entrance","search","availability",null,null,"away-entrance"],
  ["Find seats near a monitor","search","availability",null,null,"screen"],
  ["Find seats near charging sockets","search","availability",null,null,"unrecorded"],
  ["Add six seats to T11","admin"],["Move T8 to the fourth floor","admin","general",4],
  ["Deactivate seat S4 from T11","admin"],["Find 20 seats on floor 5","search","availability",5,20],
  ["Find 0 seats","search","availability",null,0],["Find 101 seats","search","availability",null,101],
  ["What is photosynthesis?","chat","general"],["Tell me a joke","chat","general"],["That one","search"],
  ["Where is my booked seat?","navigate"],["Can I book another seat?","help","booking-problem"],
];
for (const [question,intent,topic,floor,count,preference] of cases) test(`language: ${question} => ${intent}`,()=>{
  const p=interpretLocally(question); assert.equal(p.intent,intent);
  if(topic!==undefined) assert.equal(p.topic,topic);
  if(floor!==undefined) assert.equal(p.floor,floor);
  if(count!==undefined) assert.equal(p.count,count);
  if(preference!==undefined) assert.equal(p.preference,preference);
});
const now=new Date("2030-01-01T10:00:00Z");
const body={startAt:"2030-01-01T11:00:00Z",endAt:"2030-01-01T12:00:00Z",timeZone:"UTC"};
const seat=(status="available",floorNumber=3)=>({seatId:"F3-T5-S3",tableId:"F3-T5",label:"T5",floorNumber,number:3,status,outdoor:false,tablePosition:[0,0]});
const answer=(text,pool,extra={})=>answerQuestion({text,body:{...body,...extra},user:{id:"own",isAdmin:false},pool,now,interpret:async q=>({parsed:interpretLocally(q),mode:"local"})});

for (const question of ["Give seats that have never been booked", "Which seats have never been reserved?",
  "Show seats with zero booking history", "Show seats with no bookings", "show seats never booked on floor 3",
  "Which seats have not ever been booked?"]) test(`history intent: ${question}`,async()=>{
  const p=interpretLocally(question); assert.equal(p.intent,"analytics"); assert.equal(p.topic,"analytics");
  const r=await answer(question,{query:async(sql,args)=>{
    assert.equal(sql,seatHistorySql); assert.equal(args[0],p.floor); assert.equal(args[4],"never");
    return {rows:[{seatId:"F3-T5-S3",tableId:"F3-T5",label:"T5",floorNumber:3,number:3}]};
  }});
  assert.equal(r.seats[0].number,3); assert.match(r.message,/no matching booking records/);
});
for (const [question,topic] of [["What's your name?","identity"],["Who are you?","identity"],
  ["Hello.","greeting"],["Thank you.","thanks"]]) test(`conversation intent: ${question}`,()=>{
  const p=interpretLocally(question); assert.equal(p.intent,"chat"); assert.equal(p.topic,topic);
});
test("history and current availability are distinct",()=>{
  assert.equal(interpretLocally("Show available seats").topic,"availability");
  assert.equal(interpretLocally("Show booked seats").topic,"booked");
  assert.equal(interpretLocally("Find seats near a window").preference,"unrecorded");
});
test("never-booked results respect table and seat filters and expose no identities",async()=>{
  const r=await answer("Is T5-S3 never booked on floor 3?",{query:async()=>({rows:[
    {...seat(),userId:"private"},{...seat(),number:4},{...seat(),tableId:"F3-T6",label:"T6"}]})});
  assert.equal(r.seats.length,1); assert.equal(r.seats[0].userId,undefined);
});
test("general conversation uses bounded prior answers and preserves library context",async()=>{
  let history;
  const r=await answerQuestion({text:"Explain it more",body:{context:{floor:3,chat:[{question:"What is gravity?",answer:"An attraction."}]}},
    user:{id:"own"},pool:{query:async()=>{throw Error("unexpected query");}},now,
    interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),converse:async(_q,h)=>{history=h;return "Gravity attracts masses.";}});
  assert.equal(history.length,1);assert.equal(r.responseMode,"gemini");assert.equal(r.context.chat.length,2);assert.equal(r.context.floor,3);
});
test("reference resolution selects displayed result and never trusts it as availability",async()=>{
  const context={floor:3,results:[{table:"F3-T5",seat:"F3-T5-S3",floor:3}]};
  assert.equal(resolveReferences(interpretLocally("Show the second one"),context,"Show the second one").clarification.length>0,true);
  const r=await answer("Can I book it?",{query:async(sql)=>{assert.equal(sql,seatStatusSql);return {rows:[seat("booked")]};}},{context});
  assert.equal(r.kind,"clarify");
});
test("booking proposal rechecks live seat and requires confirmation",async()=>{
  const r=await answer("Book T5 seat 3 on floor 3",{query:async()=>({rows:[seat()]})});
  assert.equal(r.kind,"book");assert.equal(r.seats[0].seatId,"F3-T5-S3");
});
test("public status contains no booking or user identity and uses current time",async()=>{
  const r=await answer("Show booked seats on floor 3",{query:async(sql,args)=>{assert.equal(sql,seatStatusSql);assert.equal(+args[0],+now);return {rows:[seat("booked"),seat("available")]};}});
  assert.equal(r.seats.length,1);assert.equal(r.seats[0].status,"booked");assert.ok(!("userId" in r.seats[0]));assert.ok(!("bookingId" in r.seats[0]));
});
test("specific booked question reports actual available status",async()=>{
  const r=await answer("Is T5-S3 booked?",{query:async()=>({rows:[seat()]})});assert.equal(r.seats[0].status,"available");
});
test("own bookings are scoped to authenticated identity",async()=>{
  const r=await answer("Show my current booking",{query:async(sql,args)=>{assert.match(sql,/user_id=\$1/);assert.equal(args[0],"own");return {rows:[],rowCount:0};}});
  assert.equal(r.bookings.length,0);
});
test("group search uses grouped SQL and gives honest alternatives",async()=>{
  let n=0;const r=await answer("Find 8 seats together on floor 3",{query:async(sql,args)=>{assert.equal(sql,seatSearchSql);assert.equal(args[2],3);n++;return {rows:[]};}});
  assert.equal(n,2);assert.equal(r.tables.length,0);assert.match(r.message,/No single table/);
});
test("current search and selected booking interval are distinguished",async()=>{
  const pool={query:async(_sql,args)=>{assert.equal(+args[0],+now);return {rows:[seat()]};}};
  const current=await answer("Find available seats",pool,{useSelectedTime:false});
  assert.equal(current.kind,"seats"); assert.equal(+new Date(current.endAt)-+new Date(current.startAt),1);
  const selected=await answer("Book T5 seat 3 on floor 3",{query:async(_sql,args)=>{
    assert.equal(+args[0],+new Date(body.startAt));return {rows:[seat()]};
  }},{useSelectedTime:false});
  assert.equal(selected.kind,"book");
});
test("relative day must match the selected time zone and date",async()=>{
  const pool={query:async()=>({rows:[]})};
  const wrong=await answer("Show booked seats tomorrow from 10 AM to 12 PM",pool,{
    startAt:"2030-01-01T10:00:00Z",endAt:"2030-01-01T12:00:00Z",useSelectedTime:true});
  assert.equal(wrong.kind,"clarify");
  const right=await answer("Show booked seats tomorrow from 10 AM to 12 PM",pool,{
    startAt:"2030-01-02T10:00:00Z",endAt:"2030-01-02T12:00:00Z",useSelectedTime:true});
  assert.equal(right.kind,"status");
  const missing=await answer("Show booked seats tomorrow",pool,{useSelectedTime:false});
  assert.equal(missing.kind,"clarify");
});
test("database failures and unauthorized admin requests are handled safely",async()=>{
  const app=express();app.use(express.json());let signedIn=false;
  registerAssistant(app,{aiClient:{interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),explain:async r=>r},pool:{query:async()=>{throw Error("secret database details");}},requireUser:(req,res,next)=>{if(!signedIn)return res.sendStatus(401);req.user={id:"own",isAdmin:false};next();},requireAdministrator:(_q,r)=>r.sendStatus(403)});
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  try {const call=async(message)=>fetch(`http://127.0.0.1:${server.address().port}/api/assistant/interpret`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message,startAt:new Date(Date.now()+3600000),endAt:new Date(Date.now()+7200000)})});
    assert.equal((await call("Show seats")).status,401);signedIn=true;
    const fail=await call("Show seats");assert.equal(fail.status,503);assert.doesNotMatch(await fail.text(),/secret/);
    assert.equal((await call("Add six seats to T11")).status,403);
    assert.equal((await call("x".repeat(501))).status,400);
  } finally {await new Promise(resolve=>server.close(resolve));}
});

test("assistant accepts repeated authenticated questions and rejects oversized messages",async()=>{
  const app=express();app.use(express.json());
  registerAssistant(app,{aiClient:{interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),explain:async r=>r},
    pool:{query:async()=>{throw Error("unexpected query");}},
    requireUser:(req,_res,next)=>{req.user={id:"rate-test"};next();},requireAdministrator:(_req,res)=>res.sendStatus(403)});
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  try {
    const call=message=>fetch(`http://127.0.0.1:${server.address().port}/api/assistant/interpret`,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message})});
    assert.equal((await call("x".repeat(501))).status,400);
    for(let i=0;i<35;i++) assert.equal((await call("Hello")).status,200);
  } finally {await new Promise(resolve=>server.close(resolve));}
});
