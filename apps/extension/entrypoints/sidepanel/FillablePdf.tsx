import { useEffect, useRef, useState } from "react";
import type { Memory } from "@paperbridge/contracts";
import { eligible, withDetectedConflicts } from "@paperbridge/core";
import { request } from "../../lib/api";
import {
  inspectFillablePdf,
  exportFillablePdf,
  type FillablePdf as PdfInspection,
} from "../../lib/fillable-pdf";

type Row = {
  name: string;
  value: string | boolean;
  selected: boolean;
  source?: string;
  sourceValue?: string;
};
function sourcesFor(notes: Memory[]) {
  return withDetectedConflicts(notes)
    .filter((note) => !note.deleted)
    .flatMap((note) =>
      note.facts
        .filter((fact) => eligible(fact))
        .map((fact) => ({
          id: JSON.stringify([
            note.id,
            note.revision,
            fact.id,
            fact.source.id,
            fact.source.revision,
          ]),
          key: fact.key,
          value: fact.value,
          label: fact.source.label,
        })),
    );
}

export function FillablePdf({
  notes,
  onRefresh,
}: {
  notes: Memory[];
  onRefresh: () => Promise<void>;
}) {
  const file = useRef<File | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | undefined>(undefined);
  const generation = useRef(0);
  const [pdf, setPdf] = useState<PdfInspection>();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [output, setOutput] = useState<{
    url: string;
    fileName: string;
    key: string;
  }>();
  const sources = sourcesFor(notes);
  const inputKey = JSON.stringify([pdf?.digest, rows, sources]);
  const latestKey = useRef(inputKey);
  useEffect(() => {
    latestKey.current = inputKey;
    setOutput(undefined);
  }, [inputKey]);
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url);
    },
    [output],
  );
  useEffect(
    () => () => {
      generation.current++;
      operation.current?.abort();
      file.current = undefined;
    },
    [],
  );
  useEffect(() => {
    const input = fileInput.current;
    input?.addEventListener("cancel", restoreFileSelection);
    return () => input?.removeEventListener("cancel", restoreFileSelection);
  }, []);

  async function choose(next?: File) {
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    const version = ++generation.current;
    file.current = next;
    setPdf(undefined);
    setRows([]);
    setOutput(undefined);
    if (!next) {
      setBusy(false);
      setMessage("No PDF selected.");
      return;
    }
    setBusy(true);
    setMessage("Inspecting the PDF locally…");
    try {
      const inspected = await inspectFillablePdf(next, {
        signal: controller.signal,
      });
      if (version !== generation.current) return;
      setPdf(inspected);
      setRows(
        inspected.fields.map((field) => ({
          name: field.name,
          value: field.value,
          selected: false,
        })),
      );
      setMessage("");
    } catch (error) {
      if (version === generation.current) {
        file.current = undefined;
        setMessage(
          error instanceof Error
            ? error.message
            : "This PDF cannot be processed.",
        );
      }
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  function change(name: string, patch: Partial<Row>) {
    setRows((previous) =>
      previous.map((row) => (row.name === name ? { ...row, ...patch } : row)),
    );
  }
  function cancel() {
    generation.current++;
    operation.current?.abort();
    if (!pdf) file.current = undefined;
    setBusy(false);
    setOutput(undefined);
    setMessage("PDF operation cancelled. Late results are discarded.");
  }
  async function verifySources(selected: Row[]) {
    if (!selected.some((row) => row.source)) return;
    const live = await request<{ usableNotes: Memory[] }>("state");
    const available = sourcesFor(live.usableNotes);
    if (
      selected.some(
        (row) =>
          row.source &&
          !available.some(
            (source) =>
              source.id === row.source && source.value === row.sourceValue,
          ),
      )
    ) {
      throw new Error(
        "A selected memory source changed or is no longer eligible. Choose and review the source again.",
      );
    }
  }
  async function createCopy() {
    const original = file.current;
    const selected = rows.filter((row) => row.selected);
    if (!pdf || !original || busy || !selected.length) return;
    const controller = new AbortController();
    operation.current = controller;
    const version = ++generation.current;
    const key = inputKey;
    setBusy(true);
    setOutput(undefined);
    setMessage("Creating and checking a new PDF copy locally…");
    try {
      await verifySources(selected);
      if (version !== generation.current) return;
      const result = await exportFillablePdf(
        original,
        pdf.digest,
        selected.map(({ name, value }) => ({ name, value })),
        { signal: controller.signal },
      );
      if (version !== generation.current) return;
      await verifySources(selected);
      if (version !== generation.current) return;
      if (latestKey.current !== key) {
        setRows((previous) =>
          previous.map((row) => ({ ...row, selected: false })),
        );
        setMessage(
          "Information changed while creating the copy. Review and select fields again; no download was released.",
        );
        return;
      }
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(result.bytes).buffer], {
          type: "application/pdf",
        }),
      );
      setOutput({ url, fileName: result.fileName, key });
      setMessage("");
    } catch (error) {
      if (version === generation.current) {
        setRows((previous) =>
          previous.map((row) => ({ ...row, selected: false })),
        );
        setMessage(
          error instanceof Error ? error.message : "Could not export this PDF.",
        );
        void onRefresh().catch(() => undefined);
      }
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  const chosen = rows.filter((row) => row.selected);
  function restoreFileSelection() {
    if (!file.current || !fileInput.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(file.current);
    fileInput.current.files = transfer.files;
  }
  const stale = chosen.some(
    (row) =>
      row.source &&
      !sources.some(
        (source) =>
          source.id === row.source && source.value === row.sourceValue,
      ),
  );
  function discard() {
    generation.current++;
    operation.current?.abort();
    file.current = undefined;
    if (fileInput.current) fileInput.current.value = "";
    setPdf(undefined);
    setRows([]);
    setOutput(undefined);
    setMessage("PDF discarded.");
  }

  const readyCopy = output?.key === inputKey ? output : undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (pdf) heading.current?.focus();
  }, [pdf, readyCopy]);

  return (
    <section aria-label="Fillable PDF editor">
      <h2 ref={heading} tabIndex={-1}>
        {readyCopy
          ? "PDF copy ready"
          : pdf
            ? "Review PDF fields"
            : "Fill a PDF"}
      </h2>
      {readyCopy && (
        <>
          <p className="lede">
            Download your copy and check it before using it.
          </p>
          <a
            className="download-copy"
            href={readyCopy.url}
            download={readyCopy.fileName}
          >
            Download filled PDF copy
          </a>
          <div className="actions">
            <button className="quiet" onClick={() => setOutput(undefined)}>
              Edit fields
            </button>
            <button className="quiet" onClick={discard}>
              Discard PDF
            </button>
          </div>
        </>
      )}
      {!pdf && (
        <p className="lede">
          Choose a fillable PDF. PaperBridge saves any edits in a copy.
        </p>
      )}
      <label hidden={!!pdf}>
        Fillable PDF file
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          onClick={(event) => {
            event.currentTarget.value = "";
          }}
          onChange={(event) => {
            const next = event.currentTarget.files?.[0];
            if (next) void choose(next);
            else restoreFileSelection();
          }}
        />
      </label>
      {message && <p aria-live="polite">{message}</p>}
      {busy && <button onClick={cancel}>Cancel PDF operation</button>}
      {pdf && !readyCopy && (
        <>
          <p className="origin">
            {pdf.fileName} · {pdf.pageCount}{" "}
            {pdf.pageCount === 1 ? "page" : "pages"}
          </p>
          <details className="field-source">
            <summary>File details</summary>
            <p className="origin">SHA-256: {pdf.digest}</p>
            {pdf.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </details>
          <ol className="suggestions">
            {pdf.fields.map((field) => {
              const row = rows.find(
                (candidate) => candidate.name === field.name,
              )!;
              const candidates =
                field.kind === "checkbox"
                  ? []
                  : sources.filter(
                      (source) =>
                        !["select", "radio"].includes(field.kind) ||
                        field.options.includes(source.value),
                    );
              return (
                <li key={field.name}>
                  <h3>{field.name}</h3>
                  <p>
                    Original value:{" "}
                    {field.kind === "unsupported"
                      ? "(not inspected)"
                      : field.value === ""
                        ? "(empty)"
                        : typeof field.value === "boolean"
                          ? field.value
                            ? "Checked"
                            : "Unchecked"
                          : field.value}
                  </p>
                  {!field.editable ? (
                    <p>
                      {field.reason ??
                        "This field is read-only or unsupported and will be preserved."}
                    </p>
                  ) : (
                    <>
                      {field.value !== "" && (
                        <p className="muted">
                          Existing value is preserved unless you explicitly
                          include this field below.
                        </p>
                      )}
                      {field.kind !== "checkbox" && (
                        <label>
                          Use confirmed fact for {field.name}
                          <select
                            aria-label={`Use confirmed fact for ${field.name}`}
                            value={row.source ?? ""}
                            disabled={busy}
                            onChange={(event) => {
                              const source = candidates.find(
                                (item) => item.id === event.target.value,
                              );
                              change(
                                field.name,
                                source
                                  ? {
                                      value: source.value,
                                      source: source.id,
                                      sourceValue: source.value,
                                      selected: false,
                                    }
                                  : {
                                      source: undefined,
                                      sourceValue: undefined,
                                      selected: false,
                                    },
                              );
                            }}
                          >
                            <option value="">Manual entry / no fact</option>
                            {candidates.map((source) => (
                              <option key={source.id} value={source.id}>
                                {source.key}: {source.value}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        New value for {field.name}
                        {field.kind === "checkbox" ? (
                          <select
                            aria-label={`New value for ${field.name}`}
                            disabled={busy}
                            value={row.value ? "true" : "false"}
                            onChange={(event) =>
                              change(field.name, {
                                value: event.target.value === "true",
                                source: undefined,
                                sourceValue: undefined,
                                selected: false,
                              })
                            }
                          >
                            <option value="false">Unchecked</option>
                            <option value="true">Checked</option>
                          </select>
                        ) : field.kind === "select" ||
                          field.kind === "radio" ? (
                          <select
                            aria-label={`New value for ${field.name}`}
                            disabled={busy}
                            value={String(row.value)}
                            onChange={(event) =>
                              change(field.name, {
                                value: event.target.value,
                                source: undefined,
                                sourceValue: undefined,
                                selected: false,
                              })
                            }
                          >
                            <option value="">Choose a value…</option>
                            {field.options
                              .filter((value) => value !== "")
                              .map((value) => (
                                <option key={value} value={value}>
                                  {value}
                                </option>
                              ))}
                          </select>
                        ) : field.multiline ? (
                          <textarea
                            aria-label={`New value for ${field.name}`}
                            disabled={busy}
                            maxLength={field.maxLength ?? 2000}
                            value={String(row.value)}
                            onChange={(event) =>
                              change(field.name, {
                                value: event.target.value,
                                source: undefined,
                                sourceValue: undefined,
                                selected: false,
                              })
                            }
                          />
                        ) : (
                          <input
                            aria-label={`New value for ${field.name}`}
                            disabled={busy}
                            maxLength={field.maxLength ?? 2000}
                            value={String(row.value)}
                            onChange={(event) =>
                              change(field.name, {
                                value: event.target.value,
                                source: undefined,
                                sourceValue: undefined,
                                selected: false,
                              })
                            }
                          />
                        )}
                      </label>
                      <p className="origin">
                        Source:{" "}
                        {row.source
                          ? (sources.find((source) => source.id === row.source)
                              ?.label ?? "Source changed; choose it again.")
                          : "Manually reviewed entry"}
                      </p>
                      <label className="consent">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={row.selected}
                          onChange={(event) =>
                            change(field.name, {
                              selected: event.target.checked,
                            })
                          }
                        />
                        Include {field.name} in exported copy
                      </label>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {stale && (
            <p className="warning">
              A selected source changed. Choose it again before exporting.
            </p>
          )}
          <p className="muted">
            {chosen.length} {chosen.length === 1 ? "field" : "fields"} selected
            for the copy.
          </p>
          <button
            className="primary"
            disabled={busy || !chosen.length || stale}
            onClick={() => void createCopy()}
          >
            Create filled PDF copy
          </button>
          <button className="quiet" disabled={busy} onClick={discard}>
            Discard PDF
          </button>
        </>
      )}
    </section>
  );
}
