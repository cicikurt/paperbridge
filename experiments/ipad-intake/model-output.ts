import { type SavedFact } from "./store.ts";
import { isFactKey } from "./fact-keys.ts";
export function groundedCandidates(
  value: unknown,
  page: { pageNumber: number; text: string },
) {
  if (!Array.isArray(value) || value.length > 50)
    throw new Error("Invalid model response");
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (
      !item ||
      !isFactKey(item.key) ||
      seen.has(item.key) ||
      typeof item.value !== "string" ||
      !item.value.trim() ||
      item.value.length > 2000 ||
      typeof item.quote !== "string" ||
      !item.quote.includes(item.value) ||
      item.quote.length > 2000
    )
      return [];
    const lines = page.text.split("\n");
    const matches = lines.flatMap((line, index) =>
      line === item.quote ? [index] : [],
    );
    if (matches.length !== 1) return [];
    seen.add(item.key);
    return [
      {
        key: item.key as SavedFact["key"],
        value: item.value,
        excerpt: item.quote,
        pageNumber: page.pageNumber,
        line: matches[0] + 1,
        conflict: false,
      },
    ];
  });
}
