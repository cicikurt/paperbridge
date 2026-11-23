import type { FactKey } from "@paperbridge/contracts";

export interface ImportCandidate {
  id: string;
  key: FactKey;
  value: string;
  pageNumber: number;
  /** One-based extracted text line, not a claim about the original PDF's layout. */
  line: number;
  excerpt: string;
  conflict: boolean;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
  confidence?: number;
}
export interface ImportedDocument {
  kind?: "pdf" | "image";
  imageWidth?: number;
  imageHeight?: number;
  imageLines?: { bbox: NonNullable<ImportCandidate["bbox"]>; confidence: number }[];
  fileName: string;
  digest: string;
  pages: { pageNumber: number; text: string }[];
  warnings: string[];
  candidates: ImportCandidate[];
}
export const documentLimits = Object.freeze({
  bytes: 5 * 1024 * 1024,
  pages: 20,
  characters: 100_000,
  candidates: 50,
  timeoutMs: 30_000,
});

const labels: Record<string, FactKey> = {
  name: "name",
  "full name": "name",
  姓名: "name",
  email: "email",
  "email address": "email",
  邮箱: "email",
  university: "school",
  school: "school",
  学校: "school",
  major: "major",
  专业: "major",
  "enrollment date": "enrollmentDate",
  入学日期: "enrollmentDate",
  "current status": "status",
  身份: "status",
};
export function candidatesFor(pages: ImportedDocument["pages"]): ImportCandidate[] {
  const candidates: ImportCandidate[] = [];
  for (const page of pages) {
    for (const [index, line] of page.text.split("\n").entries()) {
      const match = /^\s*([^:：]{1,40})\s*[:：]\s*(\S.*?)\s*$/.exec(line);
      if (!match) continue;
      const label = match[1]!.trim().toLowerCase();
      if (!Object.hasOwn(labels, label)) continue;
      const key = labels[label];
      const value = match[2]!.trim();
      if (!key) continue;
      if (value.length > 2000)
        throw new Error(
          "A labeled value exceeds 2,000 characters. Nothing was imported.",
        );
      if (candidates.length >= documentLimits.candidates)
        throw new Error(
          "Too many labeled candidates. Split the PDF into smaller files; nothing was imported.",
        );
      candidates.push({
        id: `p${page.pageNumber}-l${index + 1}`,
        key,
        value,
        pageNumber: page.pageNumber,
        line: index + 1,
        excerpt: line.slice(0, 2000),
        conflict: false,
      });
    }
  }
  for (const candidate of candidates)
    candidate.conflict = candidates.some(
      (other) => other.key === candidate.key && other.value !== candidate.value,
    );
  return candidates;
}

// Never resolve a URL supplied by a PDF or fetch missing external fonts/CMaps.
// pdfjs 6 removed its isEvalSupported/eval path; no PDF scripting API is used.
class NoExternalDataFactory {
  async fetch(): Promise<never> {
    throw new Error("External PDF resources are not supported.");
  }
}

/** Best-effort bounded cleanup; a stalled transport must not retain its native worker. */
export async function cleanupDocumentResources(
  loading?: { destroy(): Promise<void> },
  worker?: { destroy(): void },
  nativeWorker?: { terminate(): void },
) {
  let cleanup: Promise<unknown> = Promise.resolve();
  try {
    cleanup = Promise.resolve(loading?.destroy()).catch(() => undefined);
  } catch {
    // Cleanup failure must not replace the parsing result/error.
  }
  try {
    worker?.destroy();
  } catch {
    // Still terminate the native worker if the PDF.js wrapper failed.
  }
  try {
    nativeWorker?.terminate();
  } catch {
    // There is no further local handle to dispose.
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      cleanup,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 1_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function parseDocument(file: File, manual = true): Promise<ImportedDocument> {
  if (!file.name.toLowerCase().endsWith(".pdf"))
    throw new Error(
      "Only text PDFs are supported here. Images and scanned PDFs need a separately verified OCR path.",
    );
  if (!file.size || file.size > documentLimits.bytes)
    throw new Error(
      "PDF must be nonempty and at most 5 MiB. Nothing was imported.",
    );
  const buffer = await file.arrayBuffer();
  if (
    buffer.byteLength !== file.size ||
    buffer.byteLength > documentLimits.bytes
  )
    throw new Error("File size changed while reading. Select the PDF again.");
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder("latin1");
  if (
    !decoder.decode(bytes.subarray(0, 8)).startsWith("%PDF-") ||
    !/%%EOF\s*$/.test(
      decoder.decode(bytes.subarray(Math.max(0, bytes.length - 1024))),
    )
  )
    throw new Error(
      "Damaged or unsupported PDF: header or end marker is missing. Nothing was imported.",
    );
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let nativeWorker: Worker | undefined;
  let worker: InstanceType<typeof pdfjs.PDFWorker> | undefined;
  let loading: ReturnType<typeof pdfjs.getDocument> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (typeof window !== "undefined") {
      const { default: workerUrl } =
        await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
      // Avoid PDF.js's blob wrapper for null chrome-extension origins: MV3
      // permits this bundled module worker without relaxing script/worker CSP.
      nativeWorker = new Worker(workerUrl, { type: "module" });
      worker = pdfjs.PDFWorker.create({ port: nativeWorker });
    }
    const task = (loading = pdfjs.getDocument({
      worker,
      data: bytes,
      stopAtErrors: true,
      useWorkerFetch: false,
      useWasm: false,
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: true,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      BinaryDataFactory: NoExternalDataFactory,
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      verbosity: 0,
    }));
    return await Promise.race([
      (async (): Promise<ImportedDocument> => {
        const pdf = await task.promise;
        if ((await pdf.getPermissions()) !== null)
          throw new Error(
            "Encrypted/password-protected PDFs are not supported. Nothing was imported.",
          );
        if (pdf.isPureXfa)
          throw new Error("XFA PDFs are not supported. Nothing was imported.");
        if (!pdf.numPages || pdf.numPages > documentLimits.pages)
          throw new Error(
            "PDF exceeds the 20-page limit. Split it into smaller files; no pages were imported.",
          );
        const pages: ImportedDocument["pages"] = [];
        const warnings: string[] = [
          "Only embedded text is read. Images, handwriting, attachments and PDF form widgets are not extracted. Check every candidate against the original file.",
        ];
        let characters = 0;
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          const page = await pdf.getPage(pageNumber);
          try {
            const content = await page.getTextContent();
            const lines: string[] = [];
            let line = "";
            for (const item of content.items) {
              if (!("str" in item)) continue;
              characters += item.str.length;
              if (characters > documentLimits.characters)
                throw new Error(
                  "Extracted text exceeds 100,000 characters. Split the PDF; nothing was imported.",
                );
              line += item.str;
              if (item.hasEOL) {
                lines.push(line);
                line = "";
              } else line += " ";
            }
            if (line.trim()) lines.push(line);
            const text = lines
              .map((value) => value.trim())
              .join("\n")
              .trim();
            if (text.includes("\uFFFD"))
              throw new Error(
                `Page ${pageNumber} contains undecodable text. Nothing was imported.`,
              );
            pages.push({ pageNumber, text });
            if (!text)
              warnings.push(
                `Page ${pageNumber}: no embedded text; it may be blank or scanned. This page was not extracted.`,
              );
          } catch (error) {
            if (
              error instanceof Error &&
              /nothing was imported/i.test(error.message)
            )
              throw error;
            throw new Error(
              `Page ${pageNumber} could not be fully parsed. Nothing was imported.`,
              { cause: error },
            );
          } finally {
            page.cleanup();
          }
        }
        if (pages.every((page) => !page.text))
          throw new Error(
            "No embedded text found on any page. Scanned/image PDFs need OCR; nothing was imported.",
          );
        return {
          fileName: file.name.slice(0, 255),
          digest,
          pages,
          warnings,
          candidates: manual ? candidatesFor(pages) : [],
        };
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "PDF parsing timed out. Try a smaller file; nothing was imported.",
              ),
            ),
          documentLimits.timeoutMs,
        );
      }),
    ]);
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException")
      throw new Error(
        "Encrypted/password-protected PDFs are not supported. Nothing was imported.",
        { cause: error },
      );
    if (
      error instanceof Error &&
      /nothing was imported|no pages were imported|20-page|unsupported/i.test(
        error.message,
      )
    )
      throw error;
    throw new Error("Damaged or unsupported PDF. Nothing was imported.", {
      cause: error,
    });
  } finally {
    clearTimeout(timer);
    await cleanupDocumentResources(loading, worker, nativeWorker);
  }
}
