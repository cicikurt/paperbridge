import workerUrl from "./image-ocr.worker?worker&url";
import { candidatesFor, type ImportedDocument } from "./document-import";

export const imageLimits = Object.freeze({
  bytes: 5 * 1024 * 1024,
  pixels: 4_000_000,
  edge: 4096,
  timeoutMs: 60_000,
});
const invalid = () =>
  new Error(
    "Use a valid, single-frame PNG or JPEG up to 5 MiB, 4 megapixels and 4,096 pixels per edge.",
  );
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function inspectImageHeader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0,
    height = 0;
  let mimeType: "image/png" | "image/jpeg";
  if (
    bytes.length >= 33 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)
  ) {
    mimeType = "image/png";
    if (
      view.getUint32(8) !== 13 ||
      String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR"
    )
      throw invalid();
    width = view.getUint32(16);
    height = view.getUint32(20);
    let offset = 8,
      ended = false;
    let dataSeen = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(
        ...bytes.subarray(offset + 4, offset + 8),
      );
      if (type === "acTL" || length > bytes.length - offset - 12)
        throw invalid();
      if (
        !/^[A-Za-z]{4}$/.test(type) ||
        (type === "IHDR" && offset !== 8) ||
        (/^[A-Z]/.test(type) &&
          !["IHDR", "PLTE", "IDAT", "IEND"].includes(type))
      )
        throw invalid();
      if (
        crc32(bytes.subarray(offset + 4, offset + 8 + length)) !==
        view.getUint32(offset + 8 + length)
      )
        throw invalid();
      if (type === "IDAT") dataSeen = true;
      offset += length + 12;
      if (type === "IEND") {
        ended = length === 0 && offset === bytes.length;
        break;
      }
    }
    if (!ended || !dataSeen) throw invalid();
  } else if (
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes.at(-2) === 255 &&
    bytes.at(-1) === 217
  ) {
    mimeType = "image/jpeg";
    let offset = 2;
    let entropy = false,
      frameSeen = false,
      scanSeen = false,
      ended = false;
    while (offset < bytes.length) {
      if (entropy)
        while (offset < bytes.length && bytes[offset] !== 255) offset++;
      if (bytes[offset++] !== 255) throw invalid();
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (entropy && (marker === 0 || (marker! >= 208 && marker! <= 215)))
        continue;
      entropy = false;
      if (marker === 217) {
        ended = offset === bytes.length;
        break;
      }
      if (
        marker === undefined ||
        marker === 0 ||
        marker === 216 ||
        marker === 220 ||
        (marker >= 208 && marker <= 215) ||
        offset + 2 > bytes.length
      )
        throw invalid();
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) throw invalid();
      if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) {
        if (
          ![192, 193, 194].includes(marker) ||
          frameSeen ||
          length < 8 ||
          length !== 8 + 3 * bytes[offset + 7]!
        )
          throw invalid();
        frameSeen = true;
        height = view.getUint16(offset + 3);
        width = view.getUint16(offset + 5);
      }
      if (marker === 218) {
        if (!frameSeen || length < 6) throw invalid();
        entropy = true;
        scanSeen = true;
      }
      offset += length;
    }
    if (!ended || !frameSeen || !scanSeen) throw invalid();
  } else throw invalid();
  if (
    !width ||
    !height ||
    width > imageLimits.edge ||
    height > imageLimits.edge ||
    width * height > imageLimits.pixels
  )
    throw invalid();
  return { width, height, mimeType };
}
let running = false;
type OcrLine = {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  confidence: number;
};
export async function parseImage(
  file: File,
  signal?: AbortSignal,
  manual = true,
): Promise<ImportedDocument> {
  if (running) throw new Error("Another local image OCR is still running.");
  if (!file.size || file.size > imageLimits.bytes) throw invalid();
  signal?.throwIfAborted();
  running = true;
  let worker: Worker | undefined;
  let bitmap: ImageBitmap | undefined;
  let abort: () => void = () => {};
  const controller = new AbortController();
  const cancel = () =>
    controller.abort(
      new Error("Local image OCR cancelled. Nothing was imported."),
    );
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () =>
      controller.abort(
        new Error("Local image OCR exceeded 60 seconds. Nothing was imported."),
      ),
    imageLimits.timeoutMs,
  );
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        abort = () => {
          worker?.terminate();
          reject(controller.signal.reason);
        };
        controller.signal.addEventListener("abort", abort, { once: true });
      }),
      (async () => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        controller.signal.throwIfAborted();
        const header = inspectImageHeader(bytes);
        if (file.type && file.type !== header.mimeType) throw invalid();
        const decoded = await createImageBitmap(
          new Blob([bytes], { type: header.mimeType }),
        );
        if (controller.signal.aborted) {
          decoded.close();
          controller.signal.throwIfAborted();
        }
        bitmap = decoded;
        controller.signal.throwIfAborted();
        if (
          !bitmap.width ||
          !bitmap.height ||
          bitmap.width > imageLimits.edge ||
          bitmap.height > imageLimits.edge ||
          bitmap.width * bitmap.height > imageLimits.pixels
        )
          throw invalid();
        const width = bitmap.width,
          height = bitmap.height;
        if (!(
          (width === header.width && height === header.height) ||
          (header.mimeType === "image/jpeg" &&
            width === header.height &&
            height === header.width)
        ))
          throw invalid();
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
        bitmap.close();
        bitmap = undefined;
        const png = await (
          await canvas.convertToBlob({ type: "image/png" })
        ).arrayBuffer();
        controller.signal.throwIfAborted();
        worker = new Worker(workerUrl, { type: "module" });
        const lines = await new Promise<OcrLine[]>((resolve, reject) => {
          worker!.onerror = () =>
            reject(new Error("Local OCR worker failed. Nothing was imported."));
          worker!.onmessage = (event) =>
            event.data?.ok && Array.isArray(event.data.lines)
              ? resolve(event.data.lines)
              : reject(
                  new Error(
                    "Local OCR could not read this image. Nothing was imported.",
                  ),
                );
          worker!.postMessage(png, [png]);
        });
        controller.signal.throwIfAborted();
        if (
          lines.length > 2_000 ||
          lines.some(
            (line) =>
              typeof line.text !== "string" ||
              /[\r\n]/.test(line.text) ||
              line.text.length > 100_000 ||
              !line.bbox ||
              ![
                line.bbox.x0,
                line.bbox.y0,
                line.bbox.x1,
                line.bbox.y1,
                line.confidence,
              ].every(Number.isFinite) ||
              line.confidence < 0 ||
              line.confidence > 100 ||
              line.bbox.x0 < 0 ||
              line.bbox.y0 < 0 ||
              line.bbox.x1 > width ||
              line.bbox.y1 > height ||
              line.bbox.x0 >= line.bbox.x1 ||
              line.bbox.y0 >= line.bbox.y1,
          )
        )
          throw new Error("Invalid local OCR output. Nothing was imported.");
        const text = lines.map((line) => line.text).join("\n");
        if (!text.trim())
          throw new Error(
            "No readable text found. Try a clear image of printed English text.",
          );
        if (text.length > 100_000)
          throw new Error("Image text exceeds the import limit.");
        const pages = [{ pageNumber: 1, text }];
        const digest = [
          ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        ]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        controller.signal.throwIfAborted();
        return {
          kind: "image" as const,
          imageWidth: width,
          imageHeight: height,
          fileName: file.name,
          digest,
          pages,
          imageLines: lines.map(({ bbox, confidence }) => ({ bbox, confidence })),
          warnings: [
            "Local Tesseract OCR of printed English only. Recognition can be wrong; inspect the image and edit every candidate before confirming. Confidence is an OCR score, not proof of correctness.",
          ],
          candidates: (manual ? candidatesFor(pages) : []).map((candidate) => ({
            ...candidate,
            bbox: lines[candidate.line - 1]!.bbox,
            confidence: lines[candidate.line - 1]!.confidence,
          })),
        };
      })(),
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    controller.signal.removeEventListener("abort", abort);
    worker?.terminate();
    bitmap?.close();
    running = false;
  }
}
