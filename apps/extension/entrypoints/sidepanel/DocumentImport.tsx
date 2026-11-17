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
  const [selections, setSelections] = useState<ImportSelection[]>([]);
  const [subject, setSubject] = useState<Fact["subject"] | "">("");
  const [storage, setStorage] = useState<"" | "task" | "permanent">("");
  const [message, setMessage] = useState(
    "Choose a text PDF. Nothing is saved until you confirm selected candidates.",
  );
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  async function chooseFile(file?: File) {
    const current = ++generation.current;
    setDocument(undefined);
    setSelections([]);
    setSubject("");
    setStorage("");
    if (!file) {
      setParsing(false);
      return;
    }
    setParsing(true);
    setMessage(
      "Parsing this PDF locally. No document data is sent to a model or server.",
    );
    try {
      const parsed = await parseDocument(file);
      if (current !== generation.current || !mounted.current) return;
      setDocument(parsed);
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
          error instanceof Error ? error.message : "Could not parse this PDF.",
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
      <h3 id="document-import-heading">Import a text PDF</h3>
      <p>
        Local text extraction only. Scanned PDFs and image OCR are not supported
        here. The original file is not retained; confirmed facts keep its
        fingerprint, page/line and a source excerpt.
      </p>
      <label>
        PDF file
        <input
          type="file"
          accept="application/pdf,.pdf"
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
            setParsing(false);
            setMessage(
              "Stopped waiting for PDF parsing. Its result will be discarded.",
            );
          }}
        >
          Stop waiting for PDF
        </button>
      )}
      {document && (
        <>
          <p className="origin">
            {document.fileName}
            <br />
            SHA-256: {document.digest}
          </p>
          <p>{document.pages.length} pages inspected.</p>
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
                    Select {candidate.key} from page {candidate.pageNumber},
                    line {candidate.line}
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
                    Source: page {candidate.pageNumber}, line {candidate.line}
                  </small>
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
                Confirm selected PDF facts
              </button>
            </>
          )}
          <button
            disabled={saving}
            onClick={() => {
              generation.current++;
              setDocument(undefined);
              setSelections([]);
              setMessage(
                "Preview discarded. Nothing from this preview was saved.",
              );
            }}
          >
            Discard PDF preview
          </button>
        </>
      )}
    </section>
  );
}
