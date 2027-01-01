import test from "node:test";
import assert from "node:assert/strict";
import { detectBookingAnalytics, analyticsPlanSchema, bookingAnalyticsSql, seatHistorySql, runBookingAnalytics } from "./booking-analytics.js";
import { answerQuestion } from "./assistant.js";
import { interpretLocally } from "./assistant-language.js";
import { createGeminiClient } from "./gemini-assistant.js";

const now=new Date("2026-12-30T12:00:00Z");
const cases=[
  ["How many seats were booked till now?","all"],
  ["Count all bookings created till now","all"],
  ["How many seats were booked by all users and have checked in?","checked_in"],
  ["How many students are currently using the library?","occupancy"],
  ["How many active bookings are there?","active"],
  ["Count cancelled bookings on floor 3","cancelled",3],
  ["How many completed bookings on the fourth floor?","completed",4],
  ["Count checked-out bookings","checked_out"],
  ["Count bookings by floor","all",null,true],
  ["Which seats have never been booked?","never"],
  ["Show seats with no bookings","never"],
  ["List seats that have been booked historically","historical"],
];
for (const [question,metric,floor=null,byFloor=false] of cases) test(`analytics interpretation: ${question}`,()=>{
  const plan=detectBookingAnalytics(question,now);
  assert.equal(plan.metric,metric);assert.equal(plan.floor,floor);assert.equal(plan.byFloor,byFloor);
  assert.equal(analyticsPlanSchema.safeParse(plan).success,true);
  assert.equal(interpretLocally(question).intent,"analytics");
});
test("current seat status and personal bookings stay separate",()=>{
  for (const q of ["Show booked seats","Is T5-S3 booked?","Show my bookings","How many seats are available?"])
    assert.equal(detectBookingAnalytics(q,now),null,q);
});
test("calendar ranges use library-local dates and reject invalid dates",()=>{
  const p=detectBookingAnalytics("Count bookings from 2026-12-01 to 2026-12-07 by floor",now);
  assert.equal(p.fromDate,"2026-12-01");assert.equal(p.throughDate,"2026-12-07");assert.equal(p.byFloor,true);
  const y=detectBookingAnalytics("Count bookings yesterday",new Date("2026-12-30T20:00:00Z"));
  assert.equal(y.fromDate,"2026-12-30");
  const m=detectBookingAnalytics("Count bookings last month",now);
  assert.equal(m.fromDate,"2026-11-01");assert.equal(m.throughDate,"2026-11-30");
  assert.equal(analyticsPlanSchema.safeParse(detectBookingAnalytics("Count bookings on 2026-02-30",now)).success,false);
});
test("aggregate query uses parameters and reports records separately from seats",async()=>{
  const p=analyticsPlanSchema.parse(detectBookingAnalytics("Count bookings by floor",now));
  const result=await runBookingAnalytics({query:async(sql,args)=>{
    assert.equal(sql,bookingAnalyticsSql);assert.deepEqual(args,[null,null,null,"created","all",null]);
    return {rows:[{total:1,booking_count:7,seat_count:3,student_count:2},{total:0,floor:3,booking_count:7,seat_count:3,student_count:2}]};
  }},p);
  assert.match(result.message,/7 booking records, 3 distinct seats/);assert.match(result.message,/Floor 4: 0/);
});
test("history uses any record including cancelled and returns no identity fields",async()=>{
  const p=analyticsPlanSchema.parse(detectBookingAnalytics("Which seats have never been booked on floor 3?",now));
  const r=await runBookingAnalytics({query:async(sql,args)=>{
    assert.equal(sql,seatHistorySql);assert.deepEqual(args,[3,null,null,"created","never",null]);
    return {rows:[{seatId:"s",tableId:"t",floorNumber:3,number:1,bookingCount:0}]};
  }},p);
  assert.match(r.message,/no matching booking records/);assert.equal(r.seats.length,1);
  assert.match(seatHistorySql,/LEFT JOIN bookings/);
});
test("analytics route works with fallback and rejects invalid dates before querying",async()=>{
  const call=question=>answerQuestion({text:question,body:{},user:{id:"own"},now,
    interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),planAnalytics:async()=>({mode:"fallback"}),
    pool:{query:async()=>({rows:[{total:1,booking_count:0,seat_count:0,student_count:0}]})}});
  assert.match((await call("How many seats were booked till now?")).message,/0 booking records/);
  assert.equal((await call("Count bookings on 2026-02-30")).kind,"clarify");
});
test("native Gemini function calls are validated and fail closed",async()=>{
  const plan=analyticsPlanSchema.parse(detectBookingAnalytics("Count cancelled bookings",now));
  for (const [metric,mode] of [["cancelled","gemini-tool"],["all","fallback"]]) {
    const client=createGeminiClient({key:"test",fetcher:async(_url,options)=>{
      const body=JSON.parse(options.body);
      assert.equal(body.tools[0].functionDeclarations[0].name,"get_booking_analytics");
      return {ok:true,text:async()=>JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[
        {functionCall:{name:"get_booking_analytics",args:{metric}}}
      ]}}]})};
    }});
    assert.equal((await client.planAnalytics("Count cancelled bookings",plan)).mode,mode);
  }
  const failing=createGeminiClient({key:"test",fetcher:async()=>{throw Error("timeout");}});
  assert.equal((await failing.planAnalytics("Count cancelled bookings",plan)).mode,"fallback");
});

for (const [question,scope,metric] of [
  ["How many seats were booked till now?","global","all"],
  ["How many seats have I booked till now?","personal","all"],
  ["How many bookings did I make?","personal","all"],
  ["Count my cancelled bookings","personal","cancelled"],
  ["How many of my bookings are confirmed?","personal","confirmed"],
  ["How many of my bookings are completed?","personal","completed"],
  ["How many of my bookings are expired?","personal","expired"],
  ["Count my no-show bookings","personal","no_show"],
]) test(`statistics scope: ${question}`,()=>{
  const p=detectBookingAnalytics(question,now);
  assert.equal(p.scope,scope);assert.equal(p.metric,metric);
});
test("personal statistics use only the authenticated identity, including zero bookings",async()=>{
  const ask=(text,id)=>answerQuestion({text,body:{context:{},userId:"someone-else"},user:{id},now,
    interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),planAnalytics:async()=>({mode:"fallback"}),
    pool:{query:async(sql,args)=>{
      assert.equal(sql,bookingAnalyticsSql);
      assert.equal(args[5],text.includes("have I") ? id : null);
      return {rows:[{total:1,booking_count:0,seat_count:0,student_count:0,confirmed_count:0,completed_count:0,cancelled_count:0,no_show_count:0,expired_count:0}]};
    }}});
  assert.match((await ask("How many seats have I booked till now?","session-user-a")).message,/0 booking records.*Your bookings/);
  assert.match((await ask("How many seats have I booked till now?","session-user-b")).message,/0 booking records.*Your bookings/);
  assert.match((await ask("How many seats were booked till now?","session-user-a")).message,/All users/);
});
test("personal statistics fail closed without a session identity",async()=>{
  const p=detectBookingAnalytics("How many seats have I booked?",now);
  await assert.rejects(runBookingAnalytics({query:()=>{throw Error("must not query");}},p),/Authenticated identity required/);
  const r=await answerQuestion({text:"How many seats have I booked?",body:{},user:{},now,
    interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),pool:{query:()=>{throw Error("must not query");}}});
  assert.equal(r.forbidden,true);
});
test("personal seat history is also restricted to the session identity",async()=>{
  const p=detectBookingAnalytics("Which seats have I booked historically?",now);
  await runBookingAnalytics({query:async(sql,args)=>{
    assert.equal(sql,seatHistorySql);assert.equal(args[5],"session-user");return {rows:[]};
  }},p,{userId:"session-user"});
});
