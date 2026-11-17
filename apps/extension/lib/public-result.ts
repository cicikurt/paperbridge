export interface PublicSource {
  index: number;
  url: string;
  title: string;
}
export interface PublicCitation {
  /** UTF-16 offsets in the displayed text, converted from provider UTF-8 bytes. */
  start: number;
  end: number;
  text: string;
  sourceIndices: number[];
}
export type PublicResult =
  | { kind: "empty" }
  | { kind: "unverified"; text: string }
  | { kind: "withheld"; reason: string }
  | {
      kind: "grounded";
      text: string;
      sources: PublicSource[];
      citations: PublicCitation[];
      suggestionsHtml?: string;
    };

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const withheld = (): PublicResult => ({
  kind: "withheld",
  reason:
    "The returned sources or citation metadata could not be verified safely. The answer is withheld.",
});

function byteOffsets(text: string) {
  const offsets = new Map<number, number>([[0, 0]]);
  let bytes = 0;
  let units = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    // Reject lone surrogates rather than inventing replacement characters.
    if (code >= 0xd800 && code <= 0xdfff) return;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    units += character.length;
    offsets.set(bytes, units);
  }
  return offsets;
}

/** Validates provider metadata only for display; never archives or derives rules. */
export function normalizePublicResult(
  text: unknown,
  grounding: unknown,
  parts?: unknown,
): PublicResult {
  if (typeof text !== "string" || text.length > 100_000) return withheld();
  if (!text.trim()) return { kind: "empty" };
  if (grounding === undefined || grounding === null)
    return { kind: "unverified", text };
  if (!record(grounding)) return withheld();
  const chunks = grounding.groundingChunks;
  const supports = grounding.groundingSupports;
  if (chunks !== undefined && (!Array.isArray(chunks) || chunks.length > 100))
    return withheld();
  if (
    supports !== undefined &&
    (!Array.isArray(supports) || supports.length > 200)
  )
    return withheld();
  if (
    !Array.isArray(chunks) ||
    !chunks.length ||
    !Array.isArray(supports) ||
    !supports.length
  )
    return { kind: "empty" };

  const sources: PublicSource[] = [];
  for (const [index, chunk] of chunks.entries()) {
    if (!record(chunk) || !record(chunk.web)) return withheld();
    const { uri, title } = chunk.web;
    if (
      typeof uri !== "string" ||
      uri.length > 8_192 ||
      (title !== undefined &&
        (typeof title !== "string" || title.length > 2_000))
    )
      return withheld();
    const url = URL.parse(uri);
    if (!url || url.protocol !== "https:" || url.username || url.password)
      return withheld();
    sources.push({
      index,
      url: uri,
      title: typeof title === "string" && title ? title : url.hostname,
    });
  }

  // Firebase Segment indices are relative to a Part, measured in UTF-8 bytes:
  // https://firebase.google.com/docs/reference/js/ai.segment
  const contentParts = parts === undefined ? [{ text }] : parts;
  if (
    !Array.isArray(contentParts) ||
    !contentParts.length ||
    contentParts.length > 100
  )
    return withheld();
  const partTexts: string[] = [];
  let combinedLength = 0;
  for (const part of contentParts) {
    if (
      !record(part) ||
      typeof part.text !== "string" ||
      (part.thought !== undefined && part.thought !== false)
    )
      return withheld();
    combinedLength += part.text.length;
    if (combinedLength > 100_000) return withheld();
    partTexts.push(part.text);
  }
  if (partTexts.join("") !== text) return withheld();
  const offsets = partTexts.map(byteOffsets);
  if (offsets.some((offset) => !offset)) return withheld();
  const citations: PublicCitation[] = [];
  for (const support of supports) {
    if (
      !record(support) ||
      !record(support.segment) ||
      !Array.isArray(support.groundingChunkIndices) ||
      !support.groundingChunkIndices.length ||
      support.groundingChunkIndices.length > 100
    )
      return withheld();
    const segment = support.segment;
    // Protocol buffers omit zero scalar fields on the JSON wire.
    const partIndex = segment.partIndex === undefined ? 0 : segment.partIndex;
    const startByte = segment.startIndex === undefined ? 0 : segment.startIndex;
    const endByte = segment.endIndex;
    if (
      !Number.isSafeInteger(partIndex) ||
      typeof partIndex !== "number" ||
      partIndex < 0 ||
      partIndex >= partTexts.length ||
      !Number.isSafeInteger(startByte) ||
      typeof startByte !== "number" ||
      !Number.isSafeInteger(endByte) ||
      typeof endByte !== "number"
    )
      return withheld();
    const start = offsets[partIndex]!.get(startByte);
    const end = offsets[partIndex]!.get(endByte);
    if (
      start === undefined ||
      end === undefined ||
      end <= start ||
      typeof segment.text !== "string" ||
      partTexts[partIndex]!.slice(start, end) !== segment.text
    )
      return withheld();
    const indices = support.groundingChunkIndices;
    if (
      indices.some(
        (index) =>
          !Number.isSafeInteger(index) || index < 0 || index >= sources.length,
      )
    )
      return withheld();
    const base = partTexts
      .slice(0, partIndex)
      .reduce((sum, part) => sum + part.length, 0);
    citations.push({
      start: base + start,
      end: base + end,
      text: segment.text,
      sourceIndices: [...new Set(indices)],
    });
  }
  let suggestionsHtml: string | undefined;
  if (grounding.searchEntryPoint !== undefined) {
    const entry = grounding.searchEntryPoint;
    if (
      !record(entry) ||
      typeof entry.renderedContent !== "string" ||
      !entry.renderedContent.trim() ||
      entry.renderedContent.length > 100_000
    )
      return withheld();
    suggestionsHtml = entry.renderedContent;
  }
  return {
    kind: "grounded",
    text,
    sources,
    citations: citations.sort((a, b) => a.end - b.end || a.start - b.start),
    ...(suggestionsHtml === undefined ? {} : { suggestionsHtml }),
  };
}
