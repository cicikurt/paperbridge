import { useEffect, useRef, useState } from "react";
import type { Fact, Memory } from "@paperbridge/contracts";
import { eligible } from "@paperbridge/core";
import {
  parseDocument,
  type ImportedDocument,
} from "../../lib/document-import";
import {
  confirmImportedFacts,
  type ImportSelection,
} from "../../lib/import-confirmation";
import { request } from "../../lib/api";
import { parseImage } from "../../lib/image-import";

export function DocumentImport({
  notes,
  onSaved,
  canUseTemporary,
}: {
  notes: Memory[];
  onSaved: () => Promise<void>;
  canUseTemporary: boolean;
}) {
  const [document, setDocument] = useState<ImportedDocument>();
  const [imageUrl, setImageUrl] = useState<string>();
  const [region, setRegion] = useState<string>();
  const [selections, setSelections] = useState<ImportSelection[]>([]);
  const [subject, setSubject] = useState<Fact["subject"] | "">("");
  const [storage, setStorage] = useState<"" | "task" | "permanent">("");
  const [message, setMessage] = useState(
    "Choose a text PDF or an English printed PNG/JPEG image. Nothing is saved until you confirm selected candidates.",
  );
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  const abort = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    },
    [imageUrl],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      abort.current?.abort();
    };
  }, []);
  async function chooseFile(file?: File) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const current = ++generation.current;
    setDocument(undefined);
    setImageUrl(undefined);
    setRegion(undefined);
    setSelections([]);
    setSubject("");
    setStorage("");
    if (!file) {
      setParsing(false);
      return;
    }
    setParsing(true);
    const image =
      /^image\/(png|jpeg)$/.test(file.type) ||
      /\.(png|jpe?g)$/i.test(file.name);
    setMessage(
      image
        ? "Recognizing English printed text locally. OCR can misread text; check every candidate against the image. No image data is sent to a server."
        : "Parsing this PDF locally. No document data is sent to a model or server.",
    );
    try {
      const parsed = image
        ? await parseImage(file, controller.signal)
        : await parseDocument(file);
      if (current !== generation.current || !mounted.current) return;
      setDocument(parsed);
      if (parsed.kind === "image") setImageUrl(URL.createObjectURL(file));
      setSelections(
        parsed.candidates.map((candidate) => ({
          id: candidate.id,
          value: candidate.value,
          selected: false,
        })),
      );
      setMessage(
        `${parsed.candidates.length} candidates found. Check each source and value; extraction is not a statement of accuracy.`,
      );
    } catch (error) {
      if (current === generation.current && mounted.current)
        setMessage(
          error instanceof Error ? error.message : "Could not read this file.",
        );
    } finally {
      if (current === generation.current && mounted.current) setParsing(false);
    }
  }
  function update(id: string, patch: Partial<ImportSelection>) {
    setSelections((previous) =>
      previous.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }
  async function confirm() {
    if (
      !document ||
      saving ||
      parsing ||
      !storage ||
      (storage === "task" && !canUseTemporary)
    )
      return;
    setSaving(true);
    try {
      const note = confirmImportedFacts(document, selections, subject);
      await request("save", {
        note,
        expected: 0,
        temporary: storage === "task",
      });
      if (!mounted.current) return;
      // Clear immediately after the successful write so a failed refresh cannot duplicate it.
      setDocument(undefined);
      setImageUrl(undefined);
      setSelections([]);
      setMessage(
        storage === "task"
          ? "Confirmed for this task only. Use Continue on current page to use these facts."
          : "Selected facts and source excerpts saved locally. Rescan before filling.",
      );
      try {
        await onSaved();
      } catch {
        if (mounted.current)
          setMessage(
            "Saved, but the memory list could not refresh. Reopen Memory; do not import the same file again.",
          );
      }
    } catch (error) {
      if (mounted.current)
        setMessage(
          error instanceof Error
            ? error.message
            : "Import confirmation failed.",
        );
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  return (
    <section aria-labelledby="document-import-heading">
      <h3 id="document-import-heading">Import a document or image</h3>
      <p>
        Local text PDF extraction or PNG/JPEG OCR for English printed text.
        Scanned PDFs, handwriting and other languages are not supported.
        Blurred, rotated or complex layouts may produce incorrect or missing
        text. The original file is not retained; confirmed facts keep its
        fingerprint, page/line or image region and a source excerpt.
      </p>
      <label>
        Document or image file
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
          disabled={saving}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void chooseFile(file);
          }}
        />
      </label>
      <p aria-live="polite">{message}</p>
      {parsing && (
        <button
          onClick={() => {
            generation.current++;
            abort.current?.abort();
            setParsing(false);
            setMessage(
              "Import cancelled. Any late result will be discarded; nothing was saved.",
            );
          }}
        >
          Cancel import
        </button>
      )}
      {document && (
        <>
          <p className="origin">
            {document.fileName}
            <br />
            SHA-256: {document.digest}
          </p>
          {document.kind === "image" ? (
            <>
              <p>
                Image OCR · English printed text · {document.imageWidth} ×{" "}
                {document.imageHeight} decoded pixels. OCR confidence measures
                recognition, not factual accuracy.
              </p>
              {imageUrl && (
                <figure>
                  <div style={{ position: "relative" }}>
                    <img
                      src={imageUrl}
                      alt="Selected image for checking OCR candidates"
                      style={{
                        display: "block",
                        width: "100%",
                        height: "auto",
                      }}
                    />
                    {region && (
                      <svg
                        aria-label="Selected source region"
                        viewBox={`0 0 ${document.imageWidth} ${document.imageHeight}`}
                        style={{
                          position: "absolute",
                          inset: 0,
                          width: "100%",
                          height: "100%",
                          pointerEvents: "none",
                        }}
                      >
                        {document.candidates
                          .filter(
                            (candidate) =>
                              candidate.id === region && candidate.bbox,
                          )
                          .map((candidate) => (
                            <rect
                              key={candidate.id}
                              x={candidate.bbox!.x0}
                              y={candidate.bbox!.y0}
                              width={candidate.bbox!.x1 - candidate.bbox!.x0}
                              height={candidate.bbox!.y1 - candidate.bbox!.y0}
                              fill="none"
                              stroke="#db4b00"
                              strokeWidth="3"
                            />
                          ))}
                      </svg>
                    )}
                  </div>
                  <figcaption>
                    Temporary preview only. Compare the highlighted region with
                    the extracted text before confirming.
                  </figcaption>
                </figure>
              )}
            </>
          ) : (
            <p>{document.pages.length} pages inspected.</p>
          )}
          {document.warnings.map((warning, index) => (
            <p className="warning" key={index}>
              {warning}
            </p>
          ))}
          <ol className="suggestions">
            {document.candidates.map((candidate) => {
              const row = selections.find(
                (selection) => selection.id === candidate.id,
              )!;
              const conflictsWithExisting =
                subject === "self" &&
                notes.some(
                  (note) =>
                    !note.deleted &&
                    note.facts.some(
                      (fact) =>
                        eligible({ ...fact, conflict: false }) &&
                        fact.key === candidate.key &&
                        fact.value.trim() !== row.value.trim(),
                    ),
                );
              return (
                <li key={candidate.id}>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={row.selected}
                      disabled={saving}
                      onChange={(event) =>
                        update(candidate.id, { selected: event.target.checked })
                      }
                    />
                    Select {candidate.key} from{" "}
                    {document.kind === "image"
                      ? "image OCR"
                      : `page ${candidate.pageNumber}`}
                    , line {candidate.line}
                  </label>
                  <label>
                    Candidate value ({candidate.key})
                    <input
                      value={row.value}
                      maxLength={2000}
                      disabled={saving}
                      onChange={(event) =>
                        update(candidate.id, { value: event.target.value })
                      }
                    />
                  </label>
                  <small>
                    {document.kind === "image" && candidate.bbox
                      ? `Source: image region (${candidate.bbox.x0}, ${candidate.bbox.y0})–(${candidate.bbox.x1}, ${candidate.bbox.y1}) · OCR confidence ${candidate.confidence?.toFixed(1)}/100`
                      : `Source: page ${candidate.pageNumber}, line ${candidate.line}`}
                  </small>
                  {document.kind === "image" && candidate.bbox && (
                    <button
                      disabled={saving}
                      onClick={() => setRegion(candidate.id)}
                    >
                      Show {candidate.key} source region
                    </button>
                  )}
                  <blockquote>{candidate.excerpt}</blockquote>
                  {conflictsWithExisting && (
                    <p className="warning">
                      This value differs from existing eligible information. If
                      confirmed, both values are excluded from autofill until
                      the conflict is resolved.
                    </p>
                  )}
                  {candidate.conflict && (
                    <p className="warning">
                      Conflicting values found in this document. Select only
                      values you have verified; selected conflicting values
                      cannot autofill.
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          {!!document.candidates.length && (
            <>
              <label>
                Whose imported information?
                <select
                  value={subject}
                  disabled={saving}
                  onChange={(event) =>
                    setSubject(event.target.value as Fact["subject"] | "")
                  }
                >
                  <option value="">Choose explicitly…</option>
                  <option value="self">My information</option>
                  <option value="other">Someone else's information</option>
                  <option value="example">Example only</option>
                </select>
              </label>
              <label>
                Keep confirmed facts
                <select
                  value={storage}
                  disabled={saving}
                  onChange={(event) =>
                    setStorage(event.target.value as typeof storage)
                  }
                >
                  <option value="">Choose explicitly…</option>
                  <option value="task" disabled={!canUseTemporary}>
                    Only this task
                  </option>
                  <option value="permanent">Remember locally</option>
                </select>
              </label>
              {!canUseTemporary && (
                <p className="muted">
                  Scan a form first to enable task-only facts.
                </p>
              )}
              <p>
                Confirm only values you checked. Differences from existing
                confirmed facts are marked as conflicts and excluded from
                autofill. Editing a value preserves its original source excerpt.
              </p>
              <button
                disabled={
                  saving ||
                  !subject ||
                  !storage ||
                  !selections.some((row) => row.selected) ||
                  (storage === "task" && !canUseTemporary)
                }
                onClick={() => void confirm()}
              >
                Confirm selected {document.kind === "image" ? "image" : "PDF"}{" "}
                facts
              </button>
            </>
          )}
          <button
            disabled={saving}
            onClick={() => {
              generation.current++;
              setDocument(undefined);
              setImageUrl(undefined);
              setSelections([]);
              setMessage(
                "Preview discarded. Nothing from this preview was saved.",
              );
            }}
          >
            Discard {document.kind === "image" ? "image" : "PDF"} preview
          </button>
        </>
      )}
    </section>
  );
}
