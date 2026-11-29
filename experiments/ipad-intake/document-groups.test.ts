import { test } from "node:test";
import assert from "node:assert/strict";
import { proposeDocumentGroups } from "./document-groups.ts";
import { planGroupedSave } from "./group-save.ts";
import { emptyLibrary } from "./library-domain.ts";

test("repeated employers split under the same person; another person and an education section stay separate", () => {
  const text = [
    "Name: Avery Lane", "Work Experience", "Company: Cedar Labs", "Role: Engineer",
    "Company: Birch Works", "Role: Lead", "开始日期：2023-06-01",
    "Person: Morgan Lake", "Education: Graduate study", "School: Sample University",
  ].join("\n");
  const {groups} = proposeDocumentGroups([{pageNumber:1, text}], []);
  assert.deepEqual(groups.map(({person, title}) => [person?.name, title]), [
    ["Avery Lane","Avery Lane"], ["Avery Lane","Cedar Labs"], ["Avery Lane","Birch Works"],
    ["Morgan Lake","Morgan Lake"], ["Morgan Lake","Graduate study"],
  ]);
  const secondJob = groups.find(group => group.title === "Birch Works")!;
  assert.deepEqual(secondJob.facts.map(fact => [fact.value, fact.line]),
    [["Birch Works",5],["Lead",6],["2023-06-01",7]]);
});

test("narrative years remain sourced values; repeated name headings and uncertain lines do not assign identity", () => {
  const text = [
    "Avery Lane worked at Cedar Labs from 2018 to 2020.",
    "Avery Lane worked at Birch Works from 2021 to present.",
    "Avery Lane never worked at Pine Group.",
    "Name: Avery Lane", "Email: other@example.test",
  ].join("\n");
  const fact = {key:"custom:company" as const, value:"Pine Group", page:1, line:3, excerpt:text.split("\n")[2]!};
  const {groups, unassigned} = proposeDocumentGroups([{pageNumber:1, text}, {pageNumber:2, text:"Work Experience: Oak Labs\nRole: Writer"}], [fact]);
  assert.equal(groups[0]?.person?.id, groups[2]?.person?.id);
  assert.notEqual(groups[0]?.person?.id, groups[3]?.person?.id);
  assert.ok(groups[1]?.facts.some(item => item.key === "custom:start date" && item.value === "2018"));
  assert.equal(groups.at(-1)?.person, undefined);
  assert.deepEqual(unassigned, [fact]);
});

test("batch save keeps selected groups independent, reuses an explicitly chosen person and leaves sync empty", () => {
  const initial = emptyLibrary();
  const facts = [{key:"custom:role" as const, value:"Designer", extractedValue:"Designer", excerpt:"Role: Designer", page:1, line:3}];
  const base = {owner:"new:1", newName:"Avery Lane", category:"employment" as const, startDate:"", endDate:"", current:false, facts};
  const source = {sourceLabel:"jobs.txt", digest:"a".repeat(64), kind:"text" as const, savedAt:"2026-11-23T00:00:00.000Z"};
  const plan = planGroupedSave(initial, [{...base,title:"Cedar Labs"},{...base,title:"Birch Works"}],source);
  assert.equal(plan.added, 2);
  assert.equal(plan.state.people.length, 1);
  assert.equal(plan.state.people[0]?.relation,"unknown");
  assert.deepEqual(plan.state.sync, {});
  assert.equal(initial.entries.length, 0);
  const existing = { ...base, title:"Cedar Labs", owner:plan.state.people[0]!.id, newName:undefined };
  assert.equal(planGroupedSave(plan.state,[existing],source).duplicates,1);
  const changed = planGroupedSave(plan.state,[{...existing,facts:[{...facts[0]!,value:"Senior Designer"}]}],source);
  assert.equal(changed.differences[0]?.previous, "Designer");
  assert.equal(changed.state.entries[0]?.facts[0]?.value, "Designer");
  assert.throws(() => planGroupedSave(initial,[{...base,title:"Valid"},{...base,title:"Invalid",facts:[...facts,...facts]}],source));
});
