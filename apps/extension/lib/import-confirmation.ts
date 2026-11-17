import { validateMemory, type Fact, type Memory } from "@paperbridge/contracts";
import type { ImportedDocument } from "./document-import";

export interface ImportSelection {
  id: string;
  selected: boolean;
  value: string;
}

/** Only an explicit confirmation action should call this function. */
export function confirmImportedFacts(
  document: ImportedDocument,
  selections: ImportSelection[],
  subject: Fact["subject"] | "",
): Memory {
  if (!subject || !["self", "other", "example"].includes(subject))
    throw new Error("Choose whose information this is before confirming.");
  if (!/^[a-f0-9]{64}$/.test(document.digest))
    throw new Error("Document version is missing. Select the PDF again.");
  const selected = selections.filter((selection) => selection.selected);
  if (!selected.length || selected.length > 100)
    throw new Error("Select between 1 and 100 candidates.");
  if (
    new Set(selected.map((selection) => selection.id)).size !== selected.length
  )
    throw new Error("Duplicate candidate selection.");
  const rows = selected.map((selection) => {
    const candidate = document.candidates.find(
      (item) => item.id === selection.id,
    );
    const value = selection.value.trim();
    if (!candidate || !value || value.length > 2000)
      throw new Error("Each selected candidate needs a valid, nonempty value.");
    return { candidate, value };
  });
  const facts: Fact[] = rows.map(({ candidate, value }) => ({
    id: crypto.randomUUID(),
    key: candidate.key,
    value,
    subject,
    confirmed: true,
    conflict: rows.some(
      (other) => other.candidate.key === candidate.key && other.value !== value,
    ),
    sensitive: false,
    context: "general",
    validUntil: "",
    source: {
      id: `pdf:${document.digest}`,
      revision: 1,
      available: true,
      label: `${document.fileName.slice(0, 240)} · SHA-256 ${document.digest} · page ${candidate.pageNumber}, line ${candidate.line} · extracted text: ${candidate.excerpt.slice(0, 1200)}${value !== candidate.value ? " · value corrected by user" : ""}`,
    },
  }));
  const note: Memory = {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    revision: 0,
    markdown: "",
    facts,
    deleted: false,
    updatedAt: new Date().toISOString(),
  };
  if (!validateMemory(note))
    throw new Error("Imported facts failed validation.");
  return note;
}
