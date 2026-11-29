import { test } from "node:test";
import assert from "node:assert/strict";
import { planBulkConfirmation, savedRecordReview, savedSelectionStatus, type ConfirmationRow } from "./review-actions.ts";
import type { SavedFact, SavedRecord } from "./store.ts";

const fact: SavedFact = { key: "school", value: "Example College", excerpt: "School: Example College", page: 1, line: 2 };
const record: SavedRecord = { id: "fixture", sourceLabel: "Example.txt", digest: "a".repeat(64), kind: "text", savedAt: "2026-11-22T10:00:00Z", facts: [fact] };
const row = (changes: Partial<ConfirmationRow> = {}): ConfirmationRow => ({ fact: { ...fact }, currentValue: fact.value, confirmed: false, conflict: false, ...changes });

test("bulk planning does not confirm or mutate inputs", () => {
  const rows = [row()];
  assert.deepEqual(planBulkConfirmation(rows), { indices: [0], skipped: 0 });
  assert.equal(rows[0].confirmed, false);
});
test("conflicted, blank and oversized values are not bulk selected", () => {
  for (const value of [row({ conflict: true }), row({ currentValue: "  " }), row({ currentValue: "a".repeat(2001) })])
    assert.deepEqual(planBulkConfirmation([value]), { indices: [], skipped: 1 });
});
test("same-key choices require individual source review even for identical values", () => {
  assert.deepEqual(planBulkConfirmation([row(), row()]), { indices: [], skipped: 2 });
  assert.deepEqual(planBulkConfirmation([row({ confirmed: true }), row({ currentValue: "Other" })]), { indices: [], skipped: 1 });
});
test("independent custom fields can be reviewed in one explicit batch", () => {
  const custom = row({ fact: { ...fact, key: "custom:Employer" } });
  assert.deepEqual(planBulkConfirmation([row({ confirmed: true }), custom]), { indices: [1], skipped: 0 });
});
test("saved status requires matching digest, kind, selected values and source coordinates", () => {
  assert.equal(savedSelectionStatus(record.digest, record.kind, [], [record]).state, "empty");
  assert.equal(savedSelectionStatus(record.digest, record.kind, [fact], [record]).state, "saved");
  for (const changed of [{ ...fact, value: "Changed" }, { ...fact, excerpt: "Different source" }, { ...fact, page: 2 }, { ...fact, line: 3 }])
    assert.equal(savedSelectionStatus(record.digest, record.kind, [changed], [record]).state, "unsaved");
  assert.equal(savedSelectionStatus("b".repeat(64), record.kind, [fact], [record]).state, "unsaved");
  assert.equal(savedSelectionStatus(record.digest, "sample", [fact], [record]).state, "unsaved");
  assert.equal(savedSelectionStatus(record.digest, record.kind, [fact], []).state, "unsaved");
});
test("saved review contains copied confirmed excerpts, never reconstructed original pages", () => {
  const preview = savedRecordReview(record);
  assert.match(preview.notice, /Import the original document/);
  assert.equal("pages" in preview, false);
  preview.facts[0].value = "Changed";
  assert.equal(record.facts[0].value, fact.value);
});
test("invalid stored records cannot masquerade as saved review", () => {
  assert.throws(() => savedRecordReview({ ...record, facts: [] }));
});
