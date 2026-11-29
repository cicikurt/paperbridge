import { validateRecords, type Field, type SavedFact, type SavedRecord } from "./store.ts";

export type ConfirmationRow = {
  fact: SavedFact;
  currentValue: string;
  confirmed: boolean;
  /** Keep the parser's conflict flag even after an edit. */
  conflict: boolean;
};

/** A plan only: the caller must obtain an explicit user action before applying it. */
export function planBulkConfirmation(rows: readonly ConfirmationRow[]) {
  const counts = new Map<Field, number>();
  for (const row of rows) counts.set(row.fact.key, (counts.get(row.fact.key) ?? 0) + 1);
  const indices: number[] = [];
  let skipped = 0;
  rows.forEach((row, index) => {
    if (row.confirmed) return;
    const value = row.currentValue.trim();
    if (
      row.conflict || counts.get(row.fact.key) !== 1 || !value ||
      value.length > 2000 || !row.fact.excerpt.trim()
    ) {
      skipped++;
      return;
    }
    indices.push(index);
  });
  return { indices, skipped };
}

function factsKey(facts: readonly SavedFact[]) {
  return JSON.stringify(facts.map((f) =>
    [f.key, f.value.trim(), f.excerpt, f.page, f.line],
  ).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

/** This reports local storage membership, never Hub delivery or durable backup. */
export function savedSelectionStatus(
  digest: string,
  kind: SavedRecord["kind"],
  selectedFacts: readonly SavedFact[],
  records: readonly SavedRecord[],
): { state: "empty" | "unsaved" | "saved"; text: string; recordId?: string } {
  if (!selectedFacts.length) return { state: "empty", text: "Confirm details and their excerpts before saving." };
  const key = factsKey(selectedFacts);
  const match = records.find((record) => record.digest === digest && record.kind === kind && factsKey(record.facts) === key);
  return match
    ? { state: "saved", text: "Saved on this device.", recordId: match.id }
    : { state: "unsaved", text: "Selected details are ready to save." };
}

export function savedRecordReview(record: SavedRecord) {
  validateRecords([record]);
  return {
    recordId: record.id,
    title: record.sourceLabel,
    savedAt: record.savedAt,
    notice: "This review shows saved details and their excerpts. Import the original document again to review the full text.",
    facts: record.facts.map((fact) => ({ ...fact })),
  };
}

/** Append in the existing workbench; opening this view must not replace an unsaved import. */
export function createSavedRecordReview(
  record: SavedRecord,
  displayLabel: (key: Field) => string,
  onClose: () => void,
): HTMLElement {
  const snapshot = savedRecordReview(record);
  const section = document.createElement("section");
  section.className = "saved-record saved-review";
  section.setAttribute("aria-label", "Review saved excerpts");
  section.tabIndex = -1;
  const heading = document.createElement("h3");
  heading.textContent = snapshot.title;
  const notice = document.createElement("p");
  notice.className = "hint";
  notice.textContent = snapshot.notice;
  const date = document.createElement("p");
  date.className = "record-meta";
  date.textContent = `Saved ${new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(snapshot.savedAt))}`;
  const list = document.createElement("dl");
  for (const fact of snapshot.facts) {
    const label = document.createElement("dt");
    label.textContent = displayLabel(fact.key);
    const value = document.createElement("dd");
    value.textContent = fact.value;
    const source = document.createElement("p");
    source.className = "provenance";
    source.textContent = `Page  ${fact.page}  · Source line  ${fact.line} : ${fact.excerpt}`;
    value.append(source);
    list.append(label, value);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "secondary";
  close.textContent = "Back to Library";
  close.addEventListener("click", onClose);
  section.append(heading, notice, date, list, close);
  return section;
}
