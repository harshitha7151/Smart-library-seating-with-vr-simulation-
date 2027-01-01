import test from "node:test";
import assert from "node:assert/strict";
import { detectBookingView, bookingViewWindow, bookingViewSql, getBookingView } from "./booking-view.js";
import { answerQuestion } from "./assistant.js";
import { interpretLocally } from "./assistant-language.js";

const now=new Date("2026-12-30T12:00:00Z");
const cases=[
  ["Show my current booking","current","no current"],
  ["Show my upcoming bookings","upcoming","no upcoming"],
  ["Show my previous bookings","previous","no previous"],
  ["Show my cancelled bookings","cancelled","no cancelled"],
  ["Show my no-show bookings","no_show","no no-show"],
  ["Show all my bookings","all","no booking records"],
];
for(const [question,view,empty] of cases) test(`personal booking view: ${view}`,async()=>{
  assert.equal(detectBookingView(question),view);
  const result=await answerQuestion({text:question,body:{userId:"other"},user:{id:"session-user"},now,
    interpret:async q=>({parsed:interpretLocally(q),mode:"local"}),
    pool:{query:async(sql,args)=>{
      assert.equal(sql,bookingViewSql);assert.deepEqual(args,["session-user",view,now,null,null]);
      assert.match(sql,/FROM bookings b WHERE b.user_id=\$1/);return {rows:[]};
    }}});
  assert.match(result.message,new RegExp(empty));assert.deepEqual(result.bookings,[]);
});
test("selected time filters by an explicit zoned interval",()=>{
  const body={useSelectedTime:true,timeZone:"Asia/Kolkata",startAt:"2026-12-29T04:30:00Z",endAt:"2026-12-29T06:30:00Z"};
  assert.deepEqual(bookingViewWindow("Show my previous bookings from 10 AM to 12 PM",body,now),
    {start:body.startAt.replace("Z",".000Z"),end:body.endAt.replace("Z",".000Z")});
  assert.ok(bookingViewWindow("Show my previous bookings",{...body,timeZone:"invalid"},now).error);
  assert.ok(bookingViewWindow("Show my previous bookings",{...body,endAt:body.startAt},now).error);
  assert.ok(bookingViewWindow("Show my previous bookings tomorrow",{useSelectedTime:false},now).error);
});
test("booking views do not intercept actions, guidance or another user's requests",()=>{
  for(const q of ["Cancel my booking","Navigate to my booked seat","How do I cancel my booking?","Show another user's bookings"])
    assert.equal(detectBookingView(q),null,q);
});
test("booking views require the authenticated identity and return display fields",async()=>{
  await assert.rejects(getBookingView({query:()=>{throw Error("unexpected query");}},
    {view:"previous",now,window:{start:null,end:null}}),/Authenticated/);
  const row={id:"b",seatNumber:3,tableLabel:"T5",floorNumber:3,startAt:"2026-12-29T04:00:00Z",endAt:"2026-12-29T05:00:00Z",status:"completed"};
  const r=await getBookingView({query:async()=>({rows:[row]})},{userId:"own",view:"previous",now,window:{start:null,end:null}});
  assert.deepEqual(r.bookings,[row]);assert.match(r.message,/previous bookings/);
});
