import {
  parseDocument,
  candidatesFor,
  type ImportedDocument,
} from "../../apps/extension/lib/document-import";
import { parseImage } from "../../apps/extension/lib/image-import";
import { groundedCandidates } from "./model-output";
import "./offline-ui";
import { chunkDocumentPages, type TextChunk } from "./text-chunks";
import { planBulkConfirmation } from "./review-actions";
import { LibraryUI } from "./library-ui";
import { factKeyLabel, factKeyFromLabel } from "./fact-keys";
import { type SavedRecord, type SavedFact } from "./store";
import { proposeDocumentGroups } from "./document-groups";
import { GroupReview } from "./group-review";
import { withLabeledSourceCandidates, type ReviewCandidate, type ReviewDocument } from "./source-labels";

const el = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const file = el<HTMLInputElement>("file");
const sample = el<HTMLButtonElement>("sample");
const save = el<HTMLButtonElement>("save");
const labels: Record<string, string> = {
  name: "Full name",
  email: "Email",
  school: "School",
  major: "Major",
  enrollmentDate: "Enrollment date",
  status: "Current status",
};
const displayLabel = (key: SavedFact["key"]) => labels[key] ?? factKeyLabel(key);
let storageReady = false;
let current: ReviewDocument | undefined;
let kind: SavedRecord["kind"] = "sample";
let active = false;
let reviewDirty = false;
let generation = 0;
let aborter: AbortController | undefined;
let previewUrl: string | undefined;
let modelRunning = false;
let modelWorker: Worker | undefined;
let modelTimer: ReturnType<typeof setTimeout> | undefined;
let modelAbort: AbortController | undefined;
let modelEpoch = 0;
let modelDone: (() => void) | undefined;
let autoStopped = false;
function stopModel(message?: string, retainWorker = false) {
  modelDone?.(); modelDone = undefined;
  modelEpoch++;
  if (!retainWorker) { modelWorker?.terminate(); modelWorker = undefined; }
  modelAbort?.abort();
  modelAbort = undefined;
  clearTimeout(modelTimer);
  if (modelRunning) {
    modelRunning = false;
    active = false;
  }
  if (message) el("model-status").textContent = message;
}
const rows: {
  check: HTMLInputElement;
  value: HTMLInputElement;
  fact: SavedFact;
  conflict: boolean;
  keyInput: HTMLInputElement;
}[] = [];
const bulkConfirm = document.createElement("button");
bulkConfirm.type = "button";
bulkConfirm.id = "confirm-all";
bulkConfirm.textContent = "Select all details without conflicts";
el("candidates").before(bulkConfirm);
const savedStatus = document.createElement("p");
savedStatus.id = "single-save-hint";
savedStatus.setAttribute("role", "status");
save.before(savedStatus);

const confirmationRows = () => rows.map(r=>({fact:r.fact,currentValue:r.value.value,confirmed:r.check.checked,conflict:r.conflict || !r.keyInput.checkValidity()}));
bulkConfirm.onclick = () => {
  if(active) return;
  const result = planBulkConfirmation(confirmationRows());
  for(const index of result.indices) rows[index]!.check.checked = true;
  reviewDirty = true; syncControls();
};
const say = (text: string) => {
  el("status").textContent = text;
  const feedback = document.getElementById("review-feedback");
  if (feedback) feedback.textContent = current ? text : "";
};
const groupReview = new GroupReview(
  grouped => { el("review").dataset.grouped = String(grouped); },
  () => { reviewDirty = true; syncControls(); },
  message => {
    reviewDirty = false;
    say(message);
    syncControls();
    window.dispatchEvent(new Event("paperbridge-record-saved"));
  },
  () => syncControls(),
);
el("candidates").before(groupReview.element);
function offerGroups(doc: ReviewDocument) {
  const {groups, unassigned} = proposeDocumentGroups(doc.pages, rows.map(row => row.fact));
  if (groups.length > 30 || groups.some(group => group.facts.length > 50)) {
    el("warnings").append(node("p", "Too many groups to review at once. Try a shorter document or review the details manually."));
    return;
  }
  groupReview.offer({sourceLabel: doc.fileName.slice(0, 255), digest: doc.digest, kind}, groups, unassigned.length);
}
function focusSection(id: string) {
  const target = el(id);
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start", behavior: "instant" });
}
function readableError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "Could not read the document. No records were saved.";
  if (message.startsWith("Use a valid, single-frame"))
    return "Use a PNG or JPEG under 5 MB, with no more than 4 million pixels and no side over 4,096 pixels.";
  if (message.includes("No readable text"))
    return "No readable text. Try a clear image of printed English or a PDF with selectable text.";
  if (/worker failed|could not read this image/i.test(message))
    return "Could not read this image. Try a clearer image or the sample document.";
  if (/timed out|timeout/i.test(message))
    return "Import timed out. Try a smaller file.";
  return message;
}
function readableWarning(warning: string): string {
  if (warning.startsWith("Local Tesseract OCR"))
    return "Check the extracted text against the original image.";
  if (
    warning ===
    "Only embedded text is read. Images, handwriting, attachments and PDF form widgets are not extracted. Check every candidate against the original file."
  )
    return "Only selectable PDF text was extracted. Images, handwriting, attachments, and form fields were skipped.";
  const blankPage =
    /^Page (\d+): no embedded text; it may be blank or scanned\. This page was not extracted\.$/.exec(
      warning,
    );
  if (blankPage)
    return `Page ${blankPage[1]} has no selectable text. It may be blank or scanned.`;
  return warning;
}
function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text: string,
  cls = "",
) {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = cls;
  return item;
}
function resetReview() {
  stopModel();
  groupReview.reset();
  el("model-status").textContent = "";
  el("model-summary").textContent = "";
  el("model-page").replaceChildren();
  reviewDirty = false;
  current = undefined;
  rows.length = 0;
  el("review").hidden = true;
  save.disabled = true;
  el("candidates").replaceChildren();
  el("extracted").textContent = "";
  el("warnings").replaceChildren();
  el("review-feedback").textContent = "";
  el("manual-page").replaceChildren();
  el("manual-line").replaceChildren();
  el("manual-excerpt").textContent = "";
  el<HTMLButtonElement>("manual-add").disabled = true;
  document.getElementById("source-image")?.remove();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
}
function syncControls() {
  groupReview.setContext(libraryUI.state?.people ?? [], active, storageReady);
  document.body.dataset.importDirty = String(reviewDirty && !!current);
  bulkConfirm.hidden = !current;
  bulkConfirm.disabled = active || !planBulkConfirmation(confirmationRows()).indices.length;
  savedStatus.textContent = !storageReady ? "Unlock your library to save these details." : current ? "Review the details, then choose a person and experience. This review stays open after saving." : "";
  const selected = rows.filter((r) => r.check.checked).length;
  document.body.dataset.busy = String(active);
  el("file").setAttribute("aria-busy", String(active));
  const count = document.getElementById("selection-count");
  if (count) count.textContent = `${selected} of ${rows.length} selected`;
  const empty = document.getElementById("review-empty");
  if (empty) empty.hidden = Boolean(current);
  const step = document.getElementById("workflow-step");
  if (step)
    step.textContent = active ? "Reading document…" : current ? "Review details" : "Ready to import";
  for (const row of rows) {
    row.value.disabled = active;
    row.check.disabled = active || !row.keyInput.checkValidity();
    row.keyInput.disabled = active;
    row.check
      .closest(".candidate")
      ?.classList.toggle("is-confirmed", row.check.checked);
  }
  for (const id of ["manual-page", "manual-line", "manual-key"])
    el<HTMLSelectElement>(id).disabled = active;
  el<HTMLInputElement>("manual-custom-key").disabled = active;
  el<HTMLButtonElement>("manual-add").disabled =
    active || !manualSelection() || !manualFactKey() || rows.length >= 60;
  file.disabled = active || groupReview.saving || !storageReady;
  sample.disabled = active || groupReview.saving || !storageReady;
  el<HTMLButtonElement>("cancel").hidden = !active || modelRunning;
  el<HTMLButtonElement>("model-cancel").hidden = !modelWorker;
  el<HTMLButtonElement>("model-cancel").textContent = modelRunning ? "Stop extraction" : "Release model memory";
  el<HTMLButtonElement>("model-run").disabled = active || groupReview.saving || !current;
  el<HTMLSelectElement>("model-page").disabled = active;
  save.disabled = active || !storageReady || !selected;
  save.textContent = selected
    ? `Save ${selected} selected ${selected === 1 ? "detail" : "details"}`
    : "Select details before saving";
}
function appendCandidate(
  candidate: Pick<
    ReviewCandidate,
    "key" | "value" | "pageNumber" | "line" | "excerpt" | "conflict"
  >,
) {
  el("candidates")
    .querySelectorAll(":scope > p")
    .forEach((item) => item.remove());
  const i = rows.length;
  const card = node("article", "", "candidate");
  const label = node("label", displayLabel(candidate.key));
  label.htmlFor = `value-${i}`;
  const keyInput = document.createElement("input");
  keyInput.type = "text";
  keyInput.id = `field-kind-${i}`;
  keyInput.value = factKeyLabel(candidate.key);
  keyInput.maxLength = 58;
  keyInput.setAttribute("aria-label", "Field name");
  keyInput.oninput = () => {
    const key = factKeyFromLabel(keyInput.value);
    keyInput.setCustomValidity(key ? "" : "Use letters, numbers, spaces, parentheses, or hyphens in the field name.");
    rows[i]!.check.checked = false;
    if (key) {
      rows[i]!.fact.key = key;
      label.textContent = `Value: ${displayLabel(key)}`;
      check.setAttribute("aria-label", `Confirm ${displayLabel(key)} and its source excerpt`);
    }
    reviewDirty = true; syncControls();
  };
  const input = document.createElement("input");
  input.id = `value-${i}`;
  input.value = candidate.value;
  input.maxLength = 2000;
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  const check = document.createElement("input");
  check.type = "checkbox";
  check.id = `check-${i}`;
  check.setAttribute("aria-label", `Confirm ${displayLabel(candidate.key)} and its source excerpt`);
  const approve = node("label", "Confirm this detail and its excerpt", "approve");
  approve.htmlFor = check.id;
  approve.prepend(check);
  const origin = node(
    "p",
    `Page ${candidate.pageNumber}, line ${candidate.line}: ${candidate.excerpt}`,
    "provenance",
  );
  origin.id = `origin-${i}`;
  const error = node("p", "", "field-error");
  error.id = `error-${i}`;
  error.hidden = true;
  input.setAttribute("aria-describedby", `${origin.id} ${error.id}`);
  if (candidate.conflict)
    card.append(
      node("p", "Values for this field disagree. Check the source and select one value.", "warning"),
    );
  input.addEventListener("input", () => {
    reviewDirty = true;
    check.checked = false;
    error.hidden = true;
    input.removeAttribute("aria-invalid");
    say("Value changed. Review it again against the original excerpt.");
    syncControls();
  });
  check.addEventListener("change", () => {
    reviewDirty = true;
    if (check.checked && !input.value.trim()) {
      check.checked = false;
      error.textContent = "Enter a value or skip this detail.";
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      say("Enter a value before confirming this detail.");
      input.focus();
    }
    if (check.checked) {
      say("Detail confirmed. Continue reviewing or save the selected details.");
      for (const row of rows) {
        if (row.check !== check && row.fact.key === rows[i]!.fact.key)
          row.check.checked = false;
      }
    }
    syncControls();
  });
  rows.push({
    check,
    value: input,
    conflict: candidate.conflict,
    keyInput,
    fact: {
      key: candidate.key,
      value: candidate.value,
      excerpt: candidate.excerpt,
      page: candidate.pageNumber,
      line: candidate.line,
    },
  });
  const kindLabel = node("label", "Field name");
  kindLabel.htmlFor = keyInput.id;
  label.textContent = `Value: ${displayLabel(candidate.key)}`;
  card.append(kindLabel, keyInput, label, input, error, origin, approve);
  el("candidates").append(card);
}

function manualSelection() {
  if (!current) return undefined;
  const page = current.pages.find(
    (p) => String(p.pageNumber) === el<HTMLSelectElement>("manual-page").value,
  );
  const index = Number(el<HTMLSelectElement>("manual-line").value);
  if (
    !page ||
    !Number.isInteger(index) ||
    index < 0 ||
    el<HTMLSelectElement>("manual-line").value === ""
  )
    return undefined;
  const excerpt = page.text.split("\n")[index];
  if (!excerpt?.trim() || excerpt.length > 2000) return undefined;
  return { pageNumber: page.pageNumber, line: index + 1, excerpt };
}
function updateManualPreview() {
  const selection = manualSelection();
  el("manual-excerpt").textContent = selection
    ? `Page ${selection.pageNumber}, line ${selection.line}: ${selection.excerpt}`
    : "Choose a source line of up to 2,000 characters.";
  syncControls();
}
function populateManualLines() {
  const select = el<HTMLSelectElement>("manual-line");
  select.replaceChildren(new Option("Choose a line", ""));
  const page = current?.pages.find(
    (p) => String(p.pageNumber) === el<HTMLSelectElement>("manual-page").value,
  );
  for (const [index, text] of (page?.text.split("\n") ?? []).entries()) {
    if (!text.trim()) continue;
    const option = new Option(
      `${index + 1} · ${text.slice(0, 100)}`,
      String(index),
    );
    option.disabled = text.length > 2000;
    select.append(option);
  }
  updateManualPreview();
}
function setupManualLines(doc: ReviewDocument) {
  const pages = el<HTMLSelectElement>("manual-page");
  pages.replaceChildren(
    ...doc.pages.map(
      (p) => new Option(`Page ${p.pageNumber}`, String(p.pageNumber)),
    ),
  );
  el<HTMLSelectElement>("manual-key").value = "name";
  el<HTMLInputElement>("manual-custom-key").value = "";
  updateManualField();
  populateManualLines();
}
function manualFactKey(): SavedFact["key"] | undefined {
  const selection = el<HTMLSelectElement>("manual-key").value;
  if (selection === "other") return factKeyFromLabel(el<HTMLInputElement>("manual-custom-key").value);
  return Object.hasOwn(labels, selection) ? selection as SavedFact["key"] : undefined;
}
function updateManualField() {
  const isCustom = el<HTMLSelectElement>("manual-key").value === "other";
  const input = el<HTMLInputElement>("manual-custom-key");
  el("manual-custom-field").hidden = !isCustom;
  const invalid = isCustom && !!input.value.trim() && !manualFactKey();
  el("manual-key-error").hidden = !invalid;
  if (invalid) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
  syncControls();
}
el("manual-page").addEventListener("change", populateManualLines);
el("manual-line").addEventListener("change", updateManualPreview);
el("manual-key").addEventListener("change", updateManualField);
el("manual-custom-key").addEventListener("input", updateManualField);
el("manual-add").addEventListener("click", () => {
  const selection = manualSelection();
  const key = manualFactKey();
  if (active || !selection || !key || rows.length >= 60)
    return;
  reviewDirty = true;
  appendCandidate({
    ...selection,
    key,
    value: selection.excerpt.trim(),
    conflict: false,
  });
  syncControls();
  say(
    "Detail added. Check the value and confirm it before saving.",
  );
  rows.at(-1)?.value.focus();
});

function showReview(doc: ReviewDocument, fileKind: SavedRecord["kind"]) {
  current = doc;
  kind = fileKind;
  el("source").textContent = `${doc.fileName} · ${doc.pages.length} ${doc.pages.length === 1 ? "page" : "pages"}`;
  el("source").title = `SHA-256 ${doc.digest}`;
  el("extracted").textContent = doc.pages
    .map((p) => `Page ${p.pageNumber}\n${p.text}`)
    .join("\n\n");
  const textDisclosure = document.querySelector<HTMLDetailsElement>(".text-disclosure");
  if (textDisclosure) textDisclosure.open = window.matchMedia("(min-width: 980px)").matches;
  for (const warning of doc.warnings)
    el("warnings").append(node("p", readableWarning(warning)));
  for (const candidate of doc.candidates) appendCandidate(candidate);
  setupManualLines(doc);
  el("model-page").replaceChildren(
    new Option("All pages", ""),
    ...doc.pages.map(
      (page) =>
        new Option(
          `Page ${page.pageNumber} · ${page.text.length} characters`,
          String(page.pageNumber),
        ),
    ),
  );
  const manualDetails =
    document.querySelector<HTMLDetailsElement>(".manual-fields");
  if (manualDetails) manualDetails.open = !doc.candidates.length;
  const modelDetails =
    document.querySelector<HTMLDetailsElement>(".model-fields");
  if (modelDetails) modelDetails.open = true;
  if (!doc.candidates.length)
    el("candidates").append(
      node(
        "p",
        "No labeled details found. Add a detail from the source to start your review.",
      ),
    );
  el("review").hidden = false;
  syncControls();
}
el("model-cancel").addEventListener("click", () => {
  autoStopped = true;
  stopModel("Extraction stopped. Your review is still available.");
  syncControls();
});
async function organizePage(chunk?: TextChunk): Promise<void> {
  if (active || !current) return;
  const doc = current;
  const page = doc.pages.find(
    (p) => chunk ? p.pageNumber === chunk.pageNumber : String(p.pageNumber) === el<HTMLSelectElement>("model-page").value,
  );
  if (!chunk && page) {
    const parts = chunkDocumentPages([page]);
    for(const skipped of parts.skipped) if(skipped.reason === "line-too-long") el("warnings").append(node("p",`Page ${skipped.pageNumber}, line ${skipped.startLine} is too long to extract. The original text is still available.`));
    for(const part of parts.chunks) {
      if(autoStopped || current !== doc) break;
      await organizePage(part);
    }
    return;
  }
  if (!page || !chunk || !chunk.text.trim()) {
    el("model-status").textContent =
      "This page has no selectable text. Try another page or a text document.";
    return;
  }
  const completion = new Promise<void>(resolve => { modelDone = resolve; });
  modelRunning = true;
  active = true;
  const epoch = ++modelEpoch;
  const documentEpoch = generation;
  const live = () =>
    modelRunning &&
    epoch === modelEpoch &&
    doc === current &&
    documentEpoch === generation;
  const finish = (message: string, retainWorker = false) => {
    if (!live()) return;
    stopModel(message, retainWorker);
    syncControls();
  };
  modelAbort = new AbortController();
  modelTimer = setTimeout(
    () => { autoStopped = true; finish("Extraction stopped after five minutes. Try again or review the source manually."); },
    300000,
  );
  el("model-status").textContent = "Checking on-device model files…";
  syncControls();
  try {
    const info = await fetch("/model-info", {
      signal: modelAbort.signal,
      cache: "no-store",
      credentials: "omit",
    });
    const modelInfo = info.ok ? await info.json() : undefined;
    if (!modelInfo?.ready)
      throw new Error("MODEL_NOT_READY");
    if (!live()) return;
    const worker = modelWorker ?? new Worker(new URL("./model.worker.js", import.meta.url), {
      type: "module",
    });
    modelWorker = worker;
    worker.onerror = () => { autoStopped = true;
      finish(
        "Could not start the on-device model. Try again or review the source manually.",
      ); };
    worker.onmessage = ({ data }) => {
      if (!live()) return;
      if (data?.type === "stage") {
        el("model-status").textContent =
          data.phase === "loading"
            ? "Loading the on-device model for extraction…"
            : "Extracting details from the selected page…";
      } else if (data?.type === "progress") {
        if (
          Number.isFinite(data.loaded) &&
          Number.isFinite(data.total) &&
          data.total > 0
        )
          el("model-status").textContent =
            `Loading model file ${Math.min(100, Math.max(0, Math.round((data.loaded / data.total) * 100)))}% complete`;
      } else if (data?.type === "error") {
        autoStopped = true;
        finish(
          data.code === "GPU_UNAVAILABLE"
            ? "This device cannot run this model. Review the source manually."
            : data.code === "CONTEXT_LIMIT"
              ? "This page exceeds the model limit. Review the source manually."
              : "Extraction failed. Your review is still available. Try again or review manually.",
        );
      } else if (data?.type === "result") {
        if (Number.isFinite(data.loadMs) && Number.isFinite(data.inferenceMs))
          el("model-summary").textContent = `Page ${page.pageNumber} · Model load ${(data.loadMs / 1000).toFixed(1)} s · Extraction ${(data.inferenceMs / 1000).toFixed(1)} s`;
        try {
          const candidates = groundedCandidates(data.accepted, page);
          const rejected = (Array.isArray(data.rejected) ? data.rejected.length : 0) + (Array.isArray(data.accepted) ? data.accepted.length - candidates.length : 0);
          if (rejected) el("warnings").append(node("p", `Page ${page.pageNumber} had ${rejected} suggestions without a valid source or format. Check the original text for missing details.`));
          const additions = candidates.filter(
            (candidate) =>
              !rows.some(
                (row) =>
                  row.fact.key === candidate.key &&
                  row.value.value === candidate.value &&
                  row.fact.page === candidate.pageNumber &&
                  row.fact.line === candidate.line &&
                  row.fact.excerpt === candidate.excerpt,
              ),
          );
          if (rows.length + additions.length > 60) {
            finish(
              "This review already has the maximum of 60 details. Finish it before adding more. ",
            );
            return;
          }
          for (const candidate of additions) {
            const conflicts = rows.filter(
              (row) =>
                row.fact.key === candidate.key &&
                row.value.value !== candidate.value,
            );
            for (const row of conflicts) {
              row.conflict = true;
              row.check.checked = false;
              const card = row.check.closest(".candidate");
              if (card && !card.querySelector(".warning"))
                card.prepend(
                  node(
                    "p",
                    "Values for this field disagree. Review the source and select one.",
                    "warning",
                  ),
                );
            }
            appendCandidate({ ...candidate, conflict: conflicts.length > 0 });
          }
          if (additions.length) reviewDirty = true;
          finish(
            additions.length
              ? `Added  ${additions.length}  suggestions. Confirm the values and full source excerpts before saving.`
              : "No new suggestions. You can add details manually from the source.",
            true,
          );
          if (additions.length) {
            say(
              `Review  ${rows.length}  suggested details and select what to save.`,
            );
            focusSection("candidates");
          }
        } catch {
          finish(
            "Could not link the results to the source. Your existing review is still available.",
          );
        }
      }
    };
    worker.postMessage({ type: "run", text: chunk.text, offlinePrepared: modelInfo.offlineReady === true });
  } catch (error) {
    autoStopped = true;
    finish(
      error instanceof Error && error.message === "MODEL_NOT_READY"
        ? "Model files are unavailable. Open Settings to set up offline use, or review the source manually."
        : "Could not load the model files. Check the connection to your computer or review the source manually.",
    );
  }
  await completion;
}
async function organizeDocument() {
  if (active || !current) return;
  autoStopped = false;
  const doc = current;
  const epoch = generation;
  const selection = el<HTMLSelectElement>("model-page");
  const selectedPage = selection.value;
  const pages = selectedPage ? doc.pages.filter(page => String(page.pageNumber) === selectedPage) : doc.pages;
  const skipped: number[] = [];
  for (const page of pages) {
    if (autoStopped || epoch !== generation || current !== doc) break;
    if (!page.text.trim()) { skipped.push(page.pageNumber); continue; }
    selection.value = String(page.pageNumber);
    await organizePage();
  }
  if (epoch !== generation || current !== doc) return;
  selection.value = selectedPage;
  if (skipped.length) {
    el("warnings").append(node("p", `No selectable text on ${skipped.length === 1 ? "page" : "pages"} ${skipped.join(", ")}. Check the remaining suggestions.`));
  }
  offerGroups(doc);
  syncControls();
}
el("model-run").addEventListener("click", () => void organizeDocument());
window.addEventListener("pagehide", () => { autoStopped = true; stopModel(); });
window.addEventListener("pageshow", syncControls);

async function run(input?: File) {
  if (active || groupReview.saving) return;
  if (
    current &&
    reviewDirty &&
    !window.confirm(
      "Replace this document and discard its unsaved review?",
    )
  )
    return;
  if (!window.isSecureContext || !crypto.subtle) {
    say(
      "Open PaperBridge over trusted HTTPS to import files on iPad.",
    );
    syncControls();
    return;
  }
  active = true;
  const epoch = ++generation;
  aborter = new AbortController();
  syncControls();
  say(
    "Reading the document on this device…",
  );
  try {
    let doc: ImportedDocument;
    let fileKind: SavedRecord["kind"] = "sample";
    if (!input) {
      const text =
        "Name: Alex Example\nEmail: alex@example.test\nSchool: Example University\nMajor: Computer Science\nEnrollment date: 2024-09-01\nCurrent status: Full-time";
      const digest = [
        ...new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
        ),
      ]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      const pages = [{ pageNumber: 1, text }];
      doc = {
        fileName: "Sample document",
        digest,
        pages,
        warnings: ["Fictional example text"],
        candidates: candidatesFor(pages),
      };
    } else if (input.name.toLowerCase().endsWith(".txt")) {
      if (input.size > 16000) throw new Error("Choose a TXT file up to 16 KB.");
      const bytes = await input.arrayBuffer();
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!text.trim()) throw new Error("This TXT file has no readable text.");
      const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(x => x.toString(16).padStart(2, "0")).join("");
      fileKind = "text";
      const pages = [{ pageNumber: 1, text }];
      doc = {fileName: input.name, digest, pages, candidates: candidatesFor(pages), warnings: []};
    } else if (input.name.toLowerCase().endsWith(".pdf")) {
      fileKind = "pdf";
      doc = await parseDocument(input);
    } else if (/\.(png|jpe?g)$/i.test(input.name)) {
      if (
        typeof createImageBitmap !== "function" ||
        typeof OffscreenCanvas !== "function" ||
        typeof Worker !== "function"
      )
        throw new Error(
          "This browser cannot process this image. Try a text PDF or TXT file.",
        );
      fileKind = "image";
      doc = await parseImage(input, aborter.signal);
    } else throw new Error("Choose a TXT file, PNG or JPEG image, or text PDF.");
    if (epoch !== generation) return;
    const review = input ? withLabeledSourceCandidates(doc) : doc;
    resetReview();
    showReview(review, fileKind);
    if (fileKind === "image" && input) {
      previewUrl = URL.createObjectURL(input);
      const preview = document.createElement("img");
      preview.id = "source-image";
      preview.src = previewUrl;
      preview.alt = "Original image";
      el("source").after(preview);
    }
    if (review.candidates.length) {
      const count = review.candidates.length;
      say(`Found ${count} suggested ${count === 1 ? "detail" : "details"}. Check the source before saving.`);
    } else {
      say("Document read. Add details from the source or try on-device extraction.");
    }
    offerGroups(review);
  } catch (error) {
    if (epoch === generation) {
      say(
        `${readableError(error)}${current ? " Your previous review is still available." : ""}`,
      );
    }
  } finally {
    active = false;
    aborter = undefined;
    syncControls();
    if (epoch === generation && current) focusSection("review-title");
  }
}
file.addEventListener("change", () => {
  const selected = file.files?.[0];
  file.value = "";
  if (selected) void run(selected);
});
sample.addEventListener("click", () => void run());
el("cancel").addEventListener("click", () => {
  generation++;
  aborter?.abort();
  say(
    `Import canceled. Wait for the file to close before importing again.${current ? " Your previous review is still available." : ""}`,
  );
});
window.addEventListener("beforeunload", (event) => {
  if (!reviewDirty || !current) return;
  event.preventDefault();
  event.returnValue = "";
});
const libraryUI = new LibraryUI();
window.addEventListener("paperbridge-library-view",()=>{storageReady=libraryUI.ready;syncControls();});
window.addEventListener("paperbridge-library-locked",()=>{generation++;aborter?.abort();resetReview();storageReady=false;syncControls();say("Library locked. The document preview and model memory were cleared.");});
save.addEventListener("click", async () => {
  if (!current || active || !storageReady) return;
  const selected=rows.filter(r=>r.check.checked);
  const facts=selected.map(r=>({...r.fact,value:r.value.value.trim()}));
  if(!facts.length)return;
  save.disabled=true;
  try{
    await libraryUI.saveImported({id:crypto.randomUUID(),sourceLabel:current.fileName.slice(0,255),digest:current.digest,kind,savedAt:new Date().toISOString(),facts},selected.map(r=>r.fact.value));
    reviewDirty=false;
    say("Saved on this device. Open Library to view or edit the record.");
    window.dispatchEvent(new Event("paperbridge-record-saved"));
  }catch(error){say(readableError(error));}finally{syncControls();}
});
syncControls();
