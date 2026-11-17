import { describe, expect, it } from "vitest";
import { confirmImportedFacts } from "../apps/extension/lib/import-confirmation";
import type { ImportedDocument } from "../apps/extension/lib/document-import";
import { eligible } from "../packages/core/src";
import { validateMemory } from "../packages/contracts/src";

const document: ImportedDocument = {
  fileName: "fictional-record.pdf",
  digest: "a".repeat(64),
  pages: [
    {
      pageNumber: 1,
      text: "Name: Alex Example\nEmail: alex@example.com\nPrivate unselected text",
    },
  ],
  warnings: [],
  candidates: [
    {
      id: "name",
      key: "name",
      value: "Alex Example",
      pageNumber: 1,
      line: 1,
      excerpt: "Name: Alex Example",
      conflict: false,
    },
    {
      id: "email",
      key: "email",
      value: "alex@example.com",
      pageNumber: 1,
      line: 2,
      excerpt: "Email: alex@example.com",
      conflict: false,
    },
  ],
};
const selection = [
  { id: "name", selected: true, value: "Alex Example" },
  { id: "email", selected: false, value: "alex@example.com" },
];

describe("explicit PDF confirmation", () => {
  it("saves only selected facts with hash and page/line/excerpt, never the full page", () => {
    const result = confirmImportedFacts(document, selection, "self");
    expect(validateMemory(result)).toBe(true);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0].source.id).toBe(`pdf:${document.digest}`);
    expect(result.facts[0].source.label).toContain("page 1, line 1");
    expect(result.facts[0].source.label).toContain("Name: Alex Example");
    expect(result.facts[0].confirmed).toBe(true);
    expect(JSON.stringify(result)).not.toContain("Private unselected text");
    expect(JSON.stringify(result)).not.toContain("alex@example.com");
  });
  it("requires explicit subject and at least one valid selected candidate", () => {
    expect(() => confirmImportedFacts(document, selection, "")).toThrow(
      "whose information",
    );
    expect(() => confirmImportedFacts(document, [], "self")).toThrow("Select");
    expect(() =>
      confirmImportedFacts(
        document,
        [{ id: "invented", selected: true, value: "x" }],
        "self",
      ),
    ).toThrow("valid");
    expect(() =>
      confirmImportedFacts(
        document,
        [{ id: "name", selected: true, value: " " }],
        "self",
      ),
    ).toThrow("valid");
    expect(() =>
      confirmImportedFacts(
        document,
        [{ id: "name", selected: true, value: "x".repeat(2001) }],
        "self",
      ),
    ).toThrow("valid");
  });
  it("retains source excerpt and marks correction; other/example facts cannot autofill", () => {
    const corrected = [
      { id: "name", selected: true, value: "Corrected Example" },
    ];
    for (const subject of ["other", "example"] as const) {
      const fact = confirmImportedFacts(document, corrected, subject).facts[0];
      expect(fact.value).toBe("Corrected Example");
      expect(fact.source.label).toContain("Name: Alex Example");
      expect(fact.source.label).toContain("corrected by user");
      expect(eligible(fact)).toBe(false);
    }
  });
  it("recomputes same-file conflicts after explicit selection and correction", () => {
    const conflictDoc = {
      ...document,
      candidates: [
        document.candidates[0],
        {
          ...document.candidates[0],
          id: "second-name",
          value: "Different Name",
          conflict: true,
        },
      ],
    };
    const both = [
      { id: "name", selected: true, value: "Alex Example" },
      { id: "second-name", selected: true, value: "Different Name" },
    ];
    const result = confirmImportedFacts(conflictDoc, both, "self");
    expect(result.facts.every((fact) => fact.conflict && !eligible(fact))).toBe(
      true,
    );
    const corrected = confirmImportedFacts(
      conflictDoc,
      both.map((row) => ({ ...row, value: "Alex Example" })),
      "self",
    );
    expect(corrected.facts.every((fact) => !fact.conflict)).toBe(true);
    const single = confirmImportedFacts(conflictDoc, [both[1]], "self");
    expect(single.facts[0].conflict).toBe(false);
  });
  it("rejects duplicate candidate IDs and malformed content versions", () => {
    expect(() =>
      confirmImportedFacts(document, [selection[0], selection[0]], "self"),
    ).toThrow("Duplicate");
    expect(() =>
      confirmImportedFacts(
        { ...document, digest: "filename-is-not-a-version" },
        selection,
        "self",
      ),
    ).toThrow("version");
  });
});

describe("explicit image OCR confirmation", () => {
  const image: ImportedDocument = {
    ...document,
    kind: "image",
    fileName: "synthetic.png",
    imageWidth: 800,
    imageHeight: 200,
    candidates: document.candidates.map((candidate) => ({
      ...candidate,
      bbox: { x0: 10, y0: 20, x1: 400, y1: 60 },
      confidence: 92.5,
    })),
  };
  it("binds only selected OCR evidence to image digest, region and confidence", () => {
    const note = confirmImportedFacts(
      image,
      [{ ...selection[0], value: "Corrected Example" }],
      "self",
    );
    expect(validateMemory(note)).toBe(true);
    expect(note.facts).toHaveLength(1);
    expect(note.facts[0].source.id).toBe(`image:${image.digest}`);
    expect(note.facts[0].source.label).toContain("region (10, 20)–(400, 60)");
    expect(note.facts[0].source.label).toContain(
      "92.5/100 (not factual accuracy)",
    );
    expect(note.facts[0].source.label).toContain("corrected by user");
    expect(JSON.stringify(note)).not.toContain("Private unselected text");
    expect(JSON.stringify(note)).not.toContain("alex@example.com");
  });
  it.each([
    { bbox: undefined },
    { bbox: { x0: -1, y0: 0, x1: 10, y1: 10 } },
    { bbox: { x0: 0, y0: 0, x1: 801, y1: 10 } },
    { bbox: { x0: 0, y0: 0, x1: 10, y1: 0 } },
    { bbox: { x0: Number.NaN, y0: 0, x1: 10, y1: 10 } },
    { confidence: undefined },
    { confidence: 101 },
    { confidence: -1 },
  ])("rejects invalid image provenance %#", (patch) => {
    expect(() =>
      confirmImportedFacts(
        { ...image, candidates: [{ ...image.candidates[0], ...patch }] },
        [selection[0]],
        "self",
      ),
    ).toThrow("source region");
  });
  it("requires decoded image dimensions and an explicit subject", () => {
    expect(() =>
      confirmImportedFacts(
        { ...image, imageWidth: undefined },
        selection,
        "self",
      ),
    ).toThrow("source region");
    expect(() => confirmImportedFacts(image, selection, "")).toThrow(
      "whose information",
    );
    expect(
      confirmImportedFacts(image, selection, "example").facts.every(
        (fact) => !eligible(fact),
      ),
    ).toBe(true);
  });
});
