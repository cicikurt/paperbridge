import { describe, expect, it } from "vitest";
import { normalizePublicResult } from "../apps/extension/lib/public-result";

const text = "你好😀. Next.";
const metadata = () => ({
  groundingChunks: [
    { web: { uri: "https://example.test/source", title: "Source" } },
  ],
  groundingSupports: [
    {
      segment: { startIndex: 0, endIndex: 10, text: "你好😀", partIndex: 0 },
      groundingChunkIndices: [0],
    },
  ],
  searchEntryPoint: {
    renderedContent:
      '<div><a href="https://www.google.com/search?q=test">test</a></div>',
  },
});
describe("grounding display normalization", () => {
  it("converts UTF-8 byte offsets into exact UTF-16 display offsets", () => {
    expect(normalizePublicResult(text, metadata())).toMatchObject({
      kind: "grounded",
      text,
      citations: [{ start: 0, end: 4, text: "你好😀", sourceIndices: [0] }],
    });
  });
  it("handles omitted protobuf zero indices and preserves supplied HTML unchanged", () => {
    const meta = metadata();
    const support = {
      segment: { endIndex: 10, text: "你好😀" },
      groundingChunkIndices: [0],
    };
    const result = normalizePublicResult(text, {
      ...meta,
      groundingSupports: [support],
    });
    expect(result).toMatchObject({
      kind: "grounded",
      suggestionsHtml: meta.searchEntryPoint.renderedContent,
    });
  });
  it("rejects null indices rather than treating malformed scalars as omitted zero", () => {
    const meta = metadata();
    for (const key of ["partIndex", "startIndex"]) {
      const bad = {
        ...meta,
        groundingSupports: [
          {
            ...meta.groundingSupports[0],
            segment: { ...meta.groundingSupports[0]!.segment, [key]: null },
          },
        ],
      };
      expect(normalizePublicResult(text, bad).kind).toBe("withheld");
    }
  });
  it("maps part-relative citations to the verified combined answer", () => {
    const meta = metadata();
    meta.groundingSupports[0]!.segment.partIndex = 1;
    const result = normalizePublicResult("Prefix " + text, meta, [
      { text: "Prefix " },
      { text },
    ]);
    expect(result).toMatchObject({
      kind: "grounded",
      citations: [{ start: 7, end: 11 }],
    });
    expect(normalizePublicResult(text, meta).kind).toBe("withheld");
    expect(
      normalizePublicResult(text, metadata(), [{ text: "different" }]).kind,
    ).toBe("withheld");
  });
  it.each([1, 2, 4, 7, 8, 9, -1, 1000, 1.5, NaN])(
    "rejects invalid or partial UTF-8 byte endpoint %s",
    (endIndex) => {
      const meta = metadata();
      meta.groundingSupports[0]!.segment.endIndex = endIndex;
      expect(normalizePublicResult(text, meta).kind).toBe("withheld");
    },
  );
  it("rejects unsupported parts, unmatched text, invalid references and unsafe URLs", () => {
    const meta = metadata();
    expect(
      normalizePublicResult(text, meta, [{ text, thought: true }]).kind,
    ).toBe("withheld");
    expect(normalizePublicResult(text, meta, [{ inlineData: {} }]).kind).toBe(
      "withheld",
    );
    meta.groundingSupports[0]!.segment.text = "invented";
    expect(normalizePublicResult(text, meta).kind).toBe("withheld");
    for (const uri of [
      "javascript:alert(1)",
      "http://example.test",
      "https://user:password@example.test",
      "not a url",
    ]) {
      const bad = metadata();
      bad.groundingChunks[0]!.web.uri = uri;
      expect(normalizePublicResult(text, bad).kind).toBe("withheld");
    }
    for (const index of [-1, 1, 0.5, NaN]) {
      const bad = metadata();
      bad.groundingSupports[0]!.groundingChunkIndices = [index];
      expect(normalizePublicResult(text, bad).kind).toBe("withheld");
    }
  });
  it("distinguishes no answer, ordinary answer, missing sources and malformed metadata", () => {
    expect(normalizePublicResult(" ", undefined)).toEqual({ kind: "empty" });
    expect(normalizePublicResult(text, undefined)).toEqual({
      kind: "unverified",
      text,
    });
    expect(normalizePublicResult(text, {})).toEqual({ kind: "empty" });
    for (const bad of [
      [],
      "secret",
      { groundingChunks: {} },
      { groundingSupports: "secret" },
      { ...metadata(), searchEntryPoint: {} },
    ])
      expect(normalizePublicResult(text, bad).kind).toBe("withheld");
  });
  it("bounds response size, chunks, supports and suggestions without truncating provider output", () => {
    expect(normalizePublicResult("x".repeat(100_001), undefined).kind).toBe(
      "withheld",
    );
    expect(
      normalizePublicResult(text, {
        ...metadata(),
        groundingChunks: Array(101).fill(metadata().groundingChunks[0]),
      }).kind,
    ).toBe("withheld");
    expect(
      normalizePublicResult(text, {
        ...metadata(),
        groundingSupports: Array(201).fill(metadata().groundingSupports[0]),
      }).kind,
    ).toBe("withheld");
    expect(
      normalizePublicResult(text, {
        ...metadata(),
        searchEntryPoint: { renderedContent: "x".repeat(100_001) },
      }).kind,
    ).toBe("withheld");
  });
  it("keeps overlapping segments and repeated text anchored by their exact byte offsets", () => {
    const meta = metadata();
    const result = normalizePublicResult("same same", {
      ...meta,
      groundingSupports: [
        {
          segment: { startIndex: 5, endIndex: 9, text: "same" },
          groundingChunkIndices: [0],
        },
        {
          segment: { startIndex: 0, endIndex: 9, text: "same same" },
          groundingChunkIndices: [0, 0],
        },
      ],
    });
    expect(result).toMatchObject({
      kind: "grounded",
      citations: [
        { start: 0, end: 9, sourceIndices: [0] },
        { start: 5, end: 9, sourceIndices: [0] },
      ],
    });
  });
});
