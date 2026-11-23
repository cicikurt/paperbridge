import { validateMemory, type Fact, type Memory } from "@paperbridge/contracts";
import type { ImportedDocument } from "./document-import";

export interface ImportSelection {
  id: string;
  selected: boolean;
  value: string;
}

export function confirmImportedFacts(
  document: ImportedDocument,
  selections: ImportSelection[],
  subject: Fact["subject"] | "",
  extractedLocally = false,
): Memory {
  if (!subject || !["self", "other", "example"].includes(subject))
    throw new Error("Choose whose information this is before confirming.");
  if (!/^[a-f0-9]{64}$/.test(document.digest))
    throw new Error("Document version is missing. Select the file again.");
  const kind = document.kind ?? "pdf";
  if (!["pdf", "image"].includes(kind))
    throw new Error("Unsupported source type.");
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
    if (kind === "image") {
      const box = candidate.bbox;
      const width = document.imageWidth;
      const height = document.imageHeight;
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        !width ||
        !height ||
        width < 1 ||
        height < 1 ||
        !box ||
        ![box.x0, box.y0, box.x1, box.y1].every(Number.isFinite) ||
        box.x0 < 0 ||
        box.y0 < 0 ||
        box.x1 <= box.x0 ||
        box.y1 <= box.y0 ||
        box.x1 > width ||
        box.y1 > height ||
        !Number.isFinite(candidate.confidence) ||
        candidate.confidence! < 0 ||
        candidate.confidence! > 100
      )
        throw new Error(
          "Image source region or OCR confidence is invalid. Select the image again.",
        );
    }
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
      id: `${kind}:${document.digest}`,
      revision: 1,
      available: true,
      label: `${document.fileName.slice(0, 240)} · SHA-256 ${document.digest} · ${kind === "image" ? `image OCR region (${candidate.bbox!.x0}, ${candidate.bbox!.y0})–(${candidate.bbox!.x1}, ${candidate.bbox!.y1}) in ${document.imageWidth}x${document.imageHeight} decoded pixels · OCR confidence ${candidate.confidence!.toFixed(1)}/100 (not factual accuracy)` : `page ${candidate.pageNumber}, line ${candidate.line}`} · extracted text: ${candidate.excerpt.slice(0, 1200)}${extractedLocally ? " · extracted by local AI" : value !== candidate.value ? " · value corrected by user" : ""}`,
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
