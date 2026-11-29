import {
  documentLimits,
  type ImportedDocument,
  type ImportCandidate,
} from "../../apps/extension/lib/document-import.ts";
import { factKeyFromLabel, type ExtensibleFactKey } from "./fact-keys.ts";

export type ReviewCandidate = Omit<ImportCandidate, "key"> & { key: ExtensibleFactKey };
export type ReviewDocument = Omit<ImportedDocument, "candidates"> & { candidates: ReviewCandidate[] };

/** Suggest explicit labels in the source when the file uses more than the standard fields. */
export function withLabeledSourceCandidates(doc: ImportedDocument): ReviewDocument {
  const candidates: ReviewCandidate[] = [...doc.candidates];
  const existingLines = new Set(candidates.map(({ pageNumber, line }) => `${pageNumber}:${line}`));
  let remainingLabels = false;

  for (const page of doc.pages) {
    for (const [index, excerpt] of page.text.split("\n").entries()) {
      const line = index + 1;
      if (excerpt.length > 2000 || existingLines.has(`${page.pageNumber}:${line}`)) continue;

      // Requiring whitespace after an ASCII colon avoids clocks and URL schemes.
      const match = /^([^:：]{1,58})(?::[ \t]+|：[ \t]*)(\S.*)$/u.exec(excerpt.trim());
      if (!match || !/[\p{L}]/u.test(match[1]!)) continue;
      const key = factKeyFromLabel(match[1]!);
      if (!key) continue;
      if (candidates.length >= documentLimits.candidates) {
        remainingLabels = true;
        continue;
      }

      candidates.push({
        id: `p${page.pageNumber}-l${line}`,
        key,
        value: match[2]!.trim(),
        pageNumber: page.pageNumber,
        line,
        excerpt,
        conflict: false,
      });
    }
  }

  const valuesByKey = new Map<ExtensibleFactKey, Set<string>>();
  for (const { key, value } of candidates) {
    const values = valuesByKey.get(key) ?? new Set<string>();
    values.add(value);
    valuesByKey.set(key, values);
  }
  return {
    ...doc,
    warnings: remainingLabels
      ? [...doc.warnings, "More labeled lines are available in the source. Add any you need from the source text."]
      : doc.warnings,
    candidates: candidates.map(candidate => ({
      ...candidate,
      conflict: candidate.conflict || (valuesByKey.get(candidate.key)?.size ?? 0) > 1,
    })),
  };
}
