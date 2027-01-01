import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiClient, GEMINI_MODEL, redactQuestion } from "./gemini-assistant.js";
import { interpretLocally } from "./assistant-language.js";
import { answerQuestion } from "./assistant.js";
import { seatSearchSql } from "./assistant-search.js";

const response = value => ({ok:true,text:async()=>JSON.stringify({
  candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(value)}]}}]
})});
const question="Find 6 seats together on floor 3";
const parsed=interpretLocally(question);

test("Gemini uses the official endpoint and a backend header with structured output",async()=>{
  let captured;
  const client=createGeminiClient({key:"test-key",fetcher:async(url,options)=>{
    captured={url,options};return response(parsed);
  }});
  const result=await client.interpret(question,{floor:3,table:"private-table",results:[]});
  assert.equal(result.mode,"gemini");assert.equal(result.parsed.count,6);
  assert.match(captured.url,new RegExp(`^https://generativelanguage\\.googleapis\\.com/v1beta/models/${GEMINI_MODEL}:generateContent$`));
  assert.equal(captured.options.headers["x-goog-api-key"],"test-key");
  assert.doesNotMatch(captured.url+captured.options.body,/test-key|private-table/);
  const body=JSON.parse(captured.options.body);
  assert.equal(body.generationConfig.responseMimeType,"application/json");
  assert.ok(body.generationConfig.responseJsonSchema.properties.intent);
  assert.ok(captured.options.signal instanceof AbortSignal);
});
test("no key leaves the structured interpreter available without network access",async()=>{
  const client=createGeminiClient({key:"",fetcher:async()=>{throw Error("unexpected call");}});
  assert.equal((await client.interpret(question)).mode,"local");
});
for (const [name,fetcher] of [
  ["quota",async()=>({ok:false,status:429})],
  ["server failure",async()=>({ok:false,status:503})],
  ["network failure",async()=>{throw Error("network");}],
  ["timeout",async(_url,{signal})=>{await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,30);signal.addEventListener("abort",()=>{clearTimeout(timer);reject(Error("aborted"));},{once:true});});return response(parsed);}],
  ["invalid JSON",async()=>({ok:true,text:async()=>"{bad"})],
  ["invalid schema",async()=>response({intent:"DROP TABLE"})],
  ["blocked response",async()=>({ok:true,text:async()=>JSON.stringify({promptFeedback:{blockReason:"SAFETY"}})})],
  ["oversized response",async()=>({ok:true,text:async()=>"x".repeat(65537)})],
]) test(`Gemini ${name} falls back safely`,async()=>{
  const client=createGeminiClient({key:"test",fetcher,timeoutMs:5});
  const r=await client.interpret(question);
  assert.equal(r.mode,"fallback");assert.equal(r.parsed.count,6);
});
test("question redaction removes common identifiers",()=>{
  const result=redactQuestion("1RV24IS045 student@example.com 00000000-0000-4000-8000-000000000000");
  assert.doesNotMatch(result,/1RV24IS045|student@example.com|00000000/);
});
test("model cannot override explicit constraints or turn a search into a booking",async()=>{
  const client=createGeminiClient({key:"test",fetcher:async()=>response({...parsed,floor:4,count:1})});
  const r=await client.interpret(question);assert.equal(r.parsed.floor,3);assert.equal(r.parsed.count,6);
  const unsafe=createGeminiClient({key:"test",fetcher:async()=>response({...parsed,intent:"book"})});
  assert.equal((await unsafe.interpret(question)).mode,"fallback");
});
test("public explanation can only highlight database-returned facts",async()=>{
  let calls=0;
  const client=createGeminiClient({key:"test",fetcher:async()=>{
    calls++;return response(calls===1?parsed:{detail:"highlight",index:0});
  }});
  const pool={query:async(sql,args)=>{
    assert.equal(sql,seatSearchSql);assert.equal(args[2],3);assert.equal(args[4],6);
    return {rows:[{tableId:"F3-T9",label:"T9",floorNumber:3,capacity:8,availableCount:8,
      seats:Array.from({length:8},(_,i)=>({seatId:`F3-T9-S${i+1}`,number:i+1,position:{x:i,z:0}}))}]};
  }};
  const result=await answerQuestion({text:question,body:{startAt:"2030-01-01T11:00:00Z",endAt:"2030-01-01T12:00:00Z"},
    user:{id:"test"},pool,now:new Date("2030-01-01T10:00:00Z"),interpret:client.interpret});
  const explained=await client.explain(result);
  assert.equal(calls,2);assert.match(explained.message,/T9, floor 3: 8 of 8 seats available/);
  assert.deepEqual(explained.tables,result.tables);
});
test("private booking results and invalid highlights are never forwarded as facts",async()=>{
  let calls=0;const client=createGeminiClient({key:"test",fetcher:async()=>{calls++;return response({detail:"highlight",index:4});}});
  const privateResult={kind:"bookings",bookings:[{id:"private",userId:"private"}],message:"Your booking"};
  assert.deepEqual(await client.explain(privateResult),privateResult);assert.equal(calls,0);
  const publicResult={kind:"status",message:"Found one",seats:[{label:"T1",floorNumber:3,number:1,status:"booked"}]};
  assert.deepEqual(await client.explain(publicResult),publicResult);
});
test("sequential questions have no application request quota",async()=>{
  let calls=0;
  const client=createGeminiClient({key:"test",fetcher:async()=>{calls++;return response(parsed);}});
  for(let i=0;i<65;i++) assert.equal((await client.interpret(question)).mode,"gemini");
  assert.equal(calls,65);
});

test("unmentioned floor and group size cannot narrow a maximum search",async()=>{
  const text="Which table has the most available seats?";
  const local=interpretLocally(text);
  const client=createGeminiClient({key:"test",fetcher:async()=>response({...local,floor:3,count:8})});
  const {parsed}=await client.interpret(text);
  assert.equal(parsed.floor,null);assert.equal(parsed.count,null);
});

test("fourth-floor public highlights use the same readable table labels as the map",async()=>{
  const client=createGeminiClient({key:"test",fetcher:async()=>response({detail:"highlight",index:0})});
  const result=await client.explain({kind:"table-search",message:"Matching tables.",tables:[
    {tableId:"F4-OPEN-1",label:"",floorNumber:4,availableCount:4,capacity:4}]});
  assert.match(result.message,/Open area 1 \(O1\), floor 4: 4 of 4 seats available/);
});

test("Gemini generates conversational answers with bounded redacted history",async()=>{
  let body;
  const client=createGeminiClient({key:"test",fetcher:async(_url,options)=>{
    body=JSON.parse(options.body);return response({answer:"A loop repeats a set of instructions."});
  }});
  const answer=await client.converse("Explain loops",Array.from({length:6},(_,i)=>({
    question:`Question ${i} student@example.com`,answer:"A previous answer"})));
  assert.match(answer,/loop/);
  const input=JSON.parse(body.contents[0].parts[0].text);
  assert.equal(input.recent.length,4);assert.doesNotMatch(JSON.stringify(input),/student@example.com/);
  assert.ok(body.generationConfig.responseJsonSchema.properties.answer);
});
for(const [name,fetcher] of [["quota",async()=>({ok:false,status:429})],
  ["invalid",async()=>response({answer:42})],["network",async()=>{throw Error("network");}]])
  test(`conversation ${name} falls back without invented output`,async()=>{
    const client=createGeminiClient({key:"test",fetcher});assert.equal(await client.converse("Explain gravity"),null);
  });
test("Gemini cannot turn a never-booked request into current booked status",async()=>{
  const question="Show seats that have never been booked on floor 4";
  const local=interpretLocally(question);
  const client=createGeminiClient({key:"test",fetcher:async()=>response({...local,topic:"booked"})});
  const result=await client.interpret(question);
  assert.equal(result.parsed.topic,"never-booked");assert.equal(result.parsed.floor,4);
});
