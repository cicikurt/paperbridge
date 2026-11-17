import { createWorker, OEM } from "tesseract.js";

// This owning worker also owns the nested OCR worker. Terminating it ends the
// complete worker tree, including an initialization that has not resolved yet.
self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    const root = new URL(/* @vite-ignore */ "/ocr/", import.meta.url).href;
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: root + "worker.min.js",
      corePath: root + "tesseract-core-lstm.wasm.js",
      langPath: root,
      workerBlobURL: false,
      gzip: false,
      cacheMethod: "none",
      logger: () => {},
      errorHandler: () => {},
    });
    const result = await worker.recognize(
      new Blob([event.data], { type: "image/png" }),
      {},
      { text: true, blocks: true },
    );
    const lines =
      result.data.blocks?.flatMap((block) =>
        block.paragraphs.flatMap((paragraph) =>
          paragraph.lines.map((line) => ({
            text: line.text.replace(/[\r\n]+$/g, ""),
            bbox: line.bbox,
            confidence: line.confidence,
          })),
        ),
      ) ?? [];
    if (
      lines.length > 2_000 ||
      lines.reduce((sum, line) => sum + line.text.length, 0) > 100_000
    )
      throw new Error("OCR output limit");
    self.postMessage({ ok: true, lines });
  } catch {
    self.postMessage({ ok: false });
  } finally {
    await worker?.terminate();
  }
};
