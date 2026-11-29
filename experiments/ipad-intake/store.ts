import { isFactKey, type ExtensibleFactKey } from "./fact-keys.ts";
export const storageKey = "paperbridge.ipad-experiment.v1";
export const keys = [
  "name",
  "email",
  "school",
  "major",
  "enrollmentDate",
  "status",
] as const;
export type Field = ExtensibleFactKey;
export const manualSourceLabel = "Entered by you";
export type SavedFact = {
  key: Field;
  value: string;
  /** Hand-entered fields have no excerpt or document position. */
  excerpt: string;
  page: number;
  line: number;
};
export type SavedRecord = {
  id: string;
  sourceLabel: string;
  digest: string;
  kind: "pdf" | "image" | "text" | "sample" | "hub" | "manual";
  savedAt: string;
  facts: SavedFact[];
};
export function validateRecords(value: unknown): SavedRecord[] {
  if (!Array.isArray(value) || value.length > 20)
    throw new Error("The older library is invalid or exceeds 20 records.");
  const exact = (v: object, allowed: string[]) =>
    Object.keys(v).every((k) => allowed.includes(k));
  const text = (v: unknown, max: number) =>
    typeof v === "string" && v.length > 0 && v.length <= max;
  for (const r of value) {
    if (
      !r ||
      typeof r !== "object" ||
      !exact(r, ["id", "sourceLabel", "digest", "kind", "savedAt", "facts"]) ||
      !text(r.id, 80) ||
      !text(r.sourceLabel, 255) ||
      !/^[a-f0-9]{64}$/.test(r.digest) ||
      !["pdf", "image", "text", "sample", "hub", "manual"].includes(r.kind) ||
      (r.kind === "manual" && r.sourceLabel !== manualSourceLabel) ||
      !text(r.savedAt, 40) ||
      !Number.isFinite(Date.parse(r.savedAt)) ||
      !Array.isArray(r.facts) ||
      !r.facts.length ||
      r.facts.length > 50
    )
      throw new Error("An older record is invalid.");
    const seen = new Set();
    for (const f of r.facts) {
      if (
        !f ||
        typeof f !== "object" ||
        !exact(f, ["key", "value", "excerpt", "page", "line"]) ||
        !isFactKey(f.key) ||
        seen.has(f.key) ||
        !text(f.value, 2000) ||
        !f.value.trim() ||
        (r.kind === "manual"
          ? f.excerpt !== "" || f.page !== 0 || f.line !== 0
          : !text(f.excerpt, 2000) ||
            !Number.isInteger(f.page) || f.page < 1 || f.page > 20 ||
            !Number.isInteger(f.line) || f.line < 1 || f.line > 100000)
      )
        throw new Error("Select one short text value per field in each record.");
      seen.add(f.key);
    }
  }
  return value as SavedRecord[];
}
export function loadRecords(storage: Storage): SavedRecord[] {
  const raw = storage.getItem(storageKey);
  if (!raw) return [];
  if (raw.length > 1_000_000) throw new Error("The older library is too large to open.");
  return validateRecords(JSON.parse(raw));
}
export function saveRecords(storage: Storage, records: SavedRecord[]) {
  const raw = JSON.stringify(validateRecords(records));
  if (raw.length > 1_000_000)
    throw new Error("The local library is full. Download a backup or free space.");
  storage.setItem(storageKey, raw);
}
export function exportRecords(records: SavedRecord[]) {
  return JSON.stringify(
    {
      format: "paperbridge-ipad-experiment",
      version: 1,
      notice:
        "User-confirmed experimental export. Not a Hub synchronization payload.",
      records: validateRecords(records),
    },
    null,
    2,
  );
}
