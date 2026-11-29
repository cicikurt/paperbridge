import { test } from "node:test";
import assert from "node:assert/strict";
import { groundedCandidates } from "./model-output.ts";
test("only unique exact source lines become unconfirmed candidates", () => {
  const page = {
    pageNumber: 2,
    text: "Hello.\nI am Alex Example.\nMy school is Example College.",
  };
  const actual = groundedCandidates(
    [{ key: "name", value: "Alex Example", quote: "I am Alex Example." }],
    page,
  );
  assert.deepEqual(actual, [
    {
      key: "name",
      value: "Alex Example",
      excerpt: "I am Alex Example.",
      pageNumber: 2,
      line: 2,
      conflict: false,
    },
  ]);
  assert.equal(
    groundedCandidates(
      [{ key: "school", value: "Invented College", quote: "Invented College" }],
      page,
    ).length,
    0,
  );
  assert.equal(
    groundedCandidates(
      [{ key: "name", value: "Alex", quote: "I am Alex" }],
      page,
    ).length,
    0,
  );
});
test("ambiguous locations, unknown fields and duplicate keys are bounded", () => {
  const page = { pageNumber: 1, text: "Alex\nAlex\nExample College" };
  assert.equal(
    groundedCandidates([{ key: "name", value: "Alex", quote: "Alex" }], page)
      .length,
    0,
  );
  assert.equal(
    groundedCandidates(
      [{ key: "password", value: "Example", quote: "Example College" }],
      page,
    ).length,
    0,
  );
  const field = {
    key: "school",
    value: "Example College",
    quote: "Example College",
  };
  assert.equal(groundedCandidates([field, field], page).length, 1);
  assert.throws(() => groundedCandidates(Array(51).fill(field), page));
  assert.throws(() => groundedCandidates({}, page));
});
