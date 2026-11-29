import { test } from "node:test";
import assert from "node:assert/strict";
import { candidatesFor, documentLimits } from "../../apps/extension/lib/document-import.ts";
import { withLabeledSourceCandidates } from "./source-labels.ts";

function document(pages: string[]) {
  const sourcePages = pages.map((text, index) => ({ pageNumber: index + 1, text }));
  return {
    fileName: "work-history.pdf",
    digest: "a".repeat(64),
    warnings: [],
    pages: sourcePages,
    candidates: candidatesFor(sourcePages),
  };
}

test("uses explicit fields beyond the six standard fields and preserves real source lines", () => {
  const before = document([
    "Name: Alex Example\nEmployer: Cedar Labs\nhttps://example.test\n9:30 meeting\n入职日期：2024-03-08",
    "Employer: Birch Works\nContact address: 10 Sample Lane\nThis line is prose, not an explicit field.",
  ]);
  const after = withLabeledSourceCandidates(before);
  assert.equal(before.candidates.length, 1);
  assert.deepEqual(after.candidates.map(({ key, pageNumber, line, value, conflict }) =>
    [key, pageNumber, line, value, conflict]), [
    ["name", 1, 1, "Alex Example", false],
    ["custom:employer", 1, 2, "Cedar Labs", true],
    ["custom:入职日期", 1, 5, "2024-03-08", false],
    ["custom:employer", 2, 1, "Birch Works", true],
    ["custom:contact address", 2, 2, "10 Sample Lane", false],
  ]);
  for (const item of after.candidates) {
    assert.equal(item.excerpt, after.pages[item.pageNumber - 1]!.text.split("\n")[item.line - 1]);
    assert.ok(item.excerpt.includes(item.value));
  }
});

test("bounds suggestions without removing the source or framing a long excerpt as evidence", () => {
  const before = document([[`Huge label: ${"x".repeat(2001)}`,
    ...Array.from({ length: documentLimits.candidates + 1 }, (_, i) => `Field ${i}: Value ${i}`),
  ].join("\n")]);
  const after = withLabeledSourceCandidates(before);
  assert.equal(after.candidates.length, documentLimits.candidates);
  assert.ok(after.candidates.every(item => item.key !== "custom:huge label"));
  assert.deepEqual(after.pages, before.pages);
  assert.match(after.warnings[0]!, /More labeled lines/);
});
