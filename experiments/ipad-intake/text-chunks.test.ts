import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkDocumentPages } from "./text-chunks.ts";

test("splits at whole original lines with exact page offsets", () => {
  assert.deepEqual(
    chunkDocumentPages([{ pageNumber: 4, text: "abc\ndef\nghi" }], {
      maxChars: 7,
    }),
    {
      chunks: [
        { pageNumber: 4, text: "abc\ndef", startLine: 1, endLine: 2 },
        { pageNumber: 4, text: "ghi", startLine: 3, endLine: 3 },
      ],
      skipped: [],
    },
  );
});
test("oversized lines explicitly skipped without losing surrounding lines", () => {
  const result = chunkDocumentPages(
    [{ pageNumber: 1, text: "ok\n123456\nyes" }],
    { maxChars: 5 },
  );
  assert.deepEqual(result.skipped, [
    {
      pageNumber: 1,
      startLine: 2,
      endLine: 2,
      reason: "line-too-long",
      characters: 6,
    },
  ]);
  assert.deepEqual(
    result.chunks.map((c) => [c.text, c.startLine]),
    [
      ["ok", 1],
      ["yes", 3],
    ],
  );
});
test("blank pages and blank ranges reported; duplicates and CR retained", () => {
  const result = chunkDocumentPages(
    [
      { pageNumber: 1, text: " \n\n" },
      { pageNumber: 3, text: "Alex\nAlex\r\nAlex" },
    ],
    { maxChars: 5 },
  );
  assert.equal(result.skipped[0].reason, "blank");
  assert.deepEqual(
    result.chunks.map((c) => [c.pageNumber, c.startLine, c.text]),
    [
      [3, 1, "Alex"],
      [3, 2, "Alex\r"],
      [3, 3, "Alex"],
    ],
  );
});
test("no hidden truncation across long pages, blanks, Unicode and repeats", () => {
  const text = Array.from({ length: 150 }, (_, i) =>
    i % 9 ? "中文🙂 " + i : "",
  ).join("\n");
  const result = chunkDocumentPages([{ pageNumber: 8, text }], {
    maxChars: 23,
  });
  const original = text.split("\n");
  const covered: number[] = [];
  for (const part of [...result.chunks, ...result.skipped]) {
    for (let i = part.startLine; i <= part.endLine; i++) covered.push(i);
    if ("text" in part) {
      assert.equal(
        part.text,
        original.slice(part.startLine - 1, part.endLine).join("\n"),
      );
      assert.ok(part.text.length <= 23);
    }
  }
  assert.deepEqual(
    covered.sort((a, b) => a - b),
    original.map((_, i) => i + 1),
  );
});
test("rejects ambiguous page ids and invalid budgets before returning anything", () => {
  for (const maxChars of [0, -1, 4001, 1.2, NaN, Infinity])
    assert.throws(() => chunkDocumentPages([], { maxChars }));
  assert.throws(() =>
    chunkDocumentPages([
      { pageNumber: 1, text: "a" },
      { pageNumber: 1, text: "b" },
    ]),
  );
  assert.deepEqual(chunkDocumentPages([]), { chunks: [], skipped: [] });
  assert.equal(
    chunkDocumentPages([{ pageNumber: 1, text: "" }]).skipped[0].reason,
    "blank",
  );
});
