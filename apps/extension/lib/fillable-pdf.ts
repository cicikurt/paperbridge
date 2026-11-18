import {
  fillablePdfLimits,
  type FillablePdf,
  type PdfExport,
  type PdfFormEdit,
} from "./fillable-pdf-types";
export * from "./fillable-pdf-types";
async function run(
  file: File,
  options: { signal?: AbortSignal },
  expectedDigest?: string,
  edits?: PdfFormEdit[],
): Promise<FillablePdf | PdfExport> {
  options.signal?.throwIfAborted();
  if (!file.size || file.size > fillablePdfLimits.bytes)
    throw new Error("PDF must be nonempty and at most 5 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  options.signal?.throwIfAborted();
  if (bytes.byteLength !== file.size)
    throw new Error("File changed. Select it again.");
  const request = {
    bytes,
    fileName: file.name,
    expectedDigest,
    edits: edits ? structuredClone(edits) : undefined,
  };
  // Node tests run the same engine against real PDF bytes. Production always uses
  // a disposable worker so synchronous malformed-PDF work can be terminated.
  if (typeof window === "undefined")
    return (await import("./fillable-pdf-core")).processFillablePdf(request);
  const { default: workerUrl } =
    await import("./fillable-pdf.worker?worker&url");
  options.signal?.throwIfAborted();
  const worker = new Worker(workerUrl, { type: "module" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort = () => {};
  try {
    return await new Promise((resolve, reject) => {
      abort = () =>
        reject(new Error("PDF operation cancelled. No copy was exported."));
      options.signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(
        () =>
          reject(new Error("PDF operation timed out. No copy was exported.")),
        fillablePdfLimits.timeoutMs,
      );
      worker.onerror = () =>
        reject(new Error("PDF worker failed. No copy was exported."));
      worker.onmessage = (event) =>
        event.data?.ok
          ? resolve(event.data.result)
          : reject(
              new Error(
                event.data?.error || "Unsupported PDF. No copy was exported.",
              ),
            );
      worker.postMessage(request, [bytes.buffer]);
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
    worker.terminate();
  }
}
export async function inspectFillablePdf(
  file: File,
  options: { signal?: AbortSignal } = {},
): Promise<FillablePdf> {
  return (await run(file, options)) as FillablePdf;
}
export async function exportFillablePdf(
  file: File,
  expectedDigest: string,
  edits: PdfFormEdit[],
  options: { signal?: AbortSignal } = {},
): Promise<PdfExport> {
  if (!/^[a-f0-9]{64}$/.test(expectedDigest))
    throw new Error("Select and inspect the source PDF first.");
  return (await run(file, options, expectedDigest, edits)) as PdfExport;
}
