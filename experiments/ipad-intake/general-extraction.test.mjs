import { test } from "node:test";
import assert from "node:assert/strict";
import { validateExtraction } from "./general-extraction.mjs";
import { groundedCandidates } from "./model-output.ts";
import { saveRecords, loadRecords } from "./store.ts";

test("ordinary contact, employment and billing facts survive extraction and storage", () => {
  const facts = {name:"Taylor Linden", "phone number":"555-0102", "mailing address":"8 Example Street", employer:"Example Works", "employment start date":"2024-03-02", "invoice total":"125.00", "invoice currency":"USD", "preferred language":"English"};
  const text = Object.entries(facts).map(([k,v])=>`${k}: ${v}`).join("\n");
  const result = validateExtraction(JSON.stringify(facts),text);
  assert.equal(result.accepted.length,8);
  const candidates = groundedCandidates(result.accepted,{pageNumber:1,text});
  const record = {id:"general",sourceLabel:"ordinary.txt",digest:"a".repeat(64),kind:"text",savedAt:"2026-11-22T00:00:00Z",facts:candidates.map(f=>({key:f.key,value:f.value,excerpt:f.excerpt,page:f.pageNumber,line:f.line}))};
  const values = new Map();
  const storage = {setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null};
  saveRecords(storage,[record]);
  assert.deepEqual(loadRecords(storage),[record]);
});
test("rejects invented values and unsafe keys without treating model output as instructions",()=>{
  const result=validateExtraction('{"employer":"Invented Corp","<script>":"Taylor","mailing address":"8 Example Street"}',"Taylor lives at 8 Example Street.");
  assert.deepEqual(result.accepted.map(f=>f.key),["custom:mailing address"]);
  assert.equal(result.rejected.length,2);
  assert.equal(validateExtraction('not json',"text").accepted.length,0);
});

test("duplicate JSON members cannot silently replace earlier sourced facts",()=>{
  assert.deepEqual(validateExtraction('{"company":"Alpha","company":"Beta"}',"Alpha Beta").rejected,["duplicate-json-member"]);
  assert.equal(validateExtraction('{"company":"Alpha","phone":"555"}',"Alpha 555").accepted.length,2);
});
