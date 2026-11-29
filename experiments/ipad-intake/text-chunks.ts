export interface TextPage {
  pageNumber: number;
  text: string;
}
export interface TextChunk extends TextPage {
  /** One-based, inclusive original page line numbers. No trimming or overlap. */
  startLine: number;
  endLine: number;
}
export interface SkippedText {
  pageNumber: number;
  startLine: number;
  endLine: number;
  reason: "blank" | "line-too-long";
  characters: number;
}

/** UTF-16 character budget, NOT a tokenizer guarantee. Worker token gate still applies.
 * LF defines original lines, matching the document parser. CR characters are retained.
 * Pages never mix; duplicate lines remain in order and are never silently deduplicated.
 * Every input line belongs to one chunk or an explicit skipped range.
 */
export function chunkDocumentPages(
  pages: readonly TextPage[],
  { maxChars = 1200 }: { maxChars?: number } = {},
): { chunks: TextChunk[]; skipped: SkippedText[] } {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1 || maxChars > 4000)
    throw new Error("Chunk budget must be an integer from 1 to 4000");
  const pageNumbers = new Set<number>();
  for (const page of pages) {
    if (
      !Number.isSafeInteger(page.pageNumber) ||
      page.pageNumber < 1 ||
      pageNumbers.has(page.pageNumber) ||
      typeof page.text !== "string"
    )
      throw new Error("Pages require unique positive numbers and text");
    pageNumbers.add(page.pageNumber);
  }
  const chunks: TextChunk[] = [];
  const skipped: SkippedText[] = [];
  for (const page of pages) {
    const lines = page.text.split("\n");
    let pending: string[] = [];
    let startLine = 1;
    let length = 0;
    const flush = () => {
      if (!pending.length) return;
      const text = pending.join("\n");
      const location = {
        pageNumber: page.pageNumber,
        startLine,
        endLine: startLine + pending.length - 1,
      };
      if (text.trim()) chunks.push({ ...location, text });
      else
        skipped.push({ ...location, reason: "blank", characters: text.length });
      pending = [];
      length = 0;
    };
    lines.forEach((line, index) => {
      if (line.length > maxChars) {
        flush();
        skipped.push({
          pageNumber: page.pageNumber,
          startLine: index + 1,
          endLine: index + 1,
          reason: "line-too-long",
          characters: line.length,
        });
        return;
      }
      if (pending.length && length + 1 + line.length > maxChars) flush();
      if (!pending.length) startLine = index + 1;
      length += (pending.length ? 1 : 0) + line.length;
      pending.push(line);
    });
    flush();
  }
  return { chunks, skipped };
}
