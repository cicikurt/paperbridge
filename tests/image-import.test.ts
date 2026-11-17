// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crc32 } from "node:zlib";
import {
  inspectImageHeader,
  parseImage,
  imageLimits,
} from "../apps/extension/lib/image-import";

function png(width = 100, height = 50, animated = false) {
  const bytes = new Uint8Array(animated ? 69 : 57);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 2;
  bytes.set([73, 68, 65, 84], 37);
  if (animated) bytes.set([97, 99, 84, 76], 49);
  bytes.set([73, 69, 78, 68], animated ? 61 : 49);
  for (let offset = 8; offset < bytes.length;) {
    const size = view.getUint32(offset);
    view.setUint32(
      offset + 8 + size,
      crc32(bytes.subarray(offset + 4, offset + 8 + size)),
    );
    offset += 12 + size;
  }
  return bytes;
}
const file = (bytes = png(), type = "image/png") =>
  new File([bytes], "synthetic.png", { type });
const instances: FakeWorker[] = [];
let reply = true;
let lines = [
  {
    text: "Full name: Alex Example",
    bbox: { x0: 1, y0: 1, x1: 90, y1: 20 },
    confidence: 95,
  },
];
class FakeWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  terminate = vi.fn();
  constructor() {
    instances.push(this);
  }
  postMessage() {
    if (reply)
      queueMicrotask(() => this.onmessage?.({ data: { ok: true, lines } }));
  }
}
beforeEach(() => {
  instances.length = 0;
  reply = true;
  lines = [
    {
      text: "Full name: Alex Example",
      bbox: { x0: 1, y0: 1, x1: 90, y1: 20 },
      confidence: 95,
    },
  ];
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 100, height: 50, close: vi.fn() })),
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return { drawImage: vi.fn() };
      }
      async convertToBlob() {
        return new Blob([png()]);
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("bounded local image import", () => {
  it("binds image digest, OCR line, bbox and score without auto-confirming facts", async () => {
    const parsed = await parseImage(file());
    expect(parsed).toMatchObject({
      kind: "image",
      imageWidth: 100,
      imageHeight: 50,
      candidates: [
        {
          key: "name",
          value: "Alex Example",
          line: 1,
          confidence: 95,
          bbox: { x0: 1, y0: 1, x1: 90, y1: 20 },
        },
      ],
    });
    expect(parsed.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(instances[0]!.terminate).toHaveBeenCalled();
  });
  it("preflights signature, animation and pixel dimensions before decoding", async () => {
    for (const bytes of [
      png(10_000, 1),
      png(3000, 3000),
      png(100, 50, true),
      new TextEncoder().encode("<svg/>"),
      png().slice(0, 40),
    ])
      await expect(parseImage(file(bytes))).rejects.toThrow(
        "valid, single-frame",
      );
    expect(createImageBitmap).not.toHaveBeenCalled();
    await expect(parseImage(file(png(), "image/jpeg"))).rejects.toThrow();
  });
  it("recognizes JPEG dimensions without decoding compressed pixels", () => {
    const bytes = new Uint8Array([
      255, 216, 255, 192, 0, 11, 8, 0, 50, 0, 100, 1, 1, 17, 0, 255, 218, 0, 8,
      1, 1, 0, 0, 63, 0, 123, 255, 217,
    ]);
    expect(inspectImageHeader(bytes)).toEqual({
      width: 100,
      height: 50,
      mimeType: "image/jpeg",
    });
    const dnl = new Uint8Array([
      ...bytes.subarray(0, bytes.length - 2),
      255,
      220,
      0,
      4,
      255,
      255,
      255,
      217,
    ]);
    expect(() => inspectImageHeader(dnl)).toThrow("valid, single-frame");
  });
  it("rejects blank OCR output without inventing candidates", async () => {
    lines = [];
    await expect(parseImage(file())).rejects.toThrow("No readable text");
    expect(instances[0]!.terminate).toHaveBeenCalled();
  });
  it("rejects corrupted CRC and decoder/header size disagreement", async () => {
    const corrupted = png();
    corrupted[29] ^= 1;
    await expect(parseImage(file(corrupted))).rejects.toThrow(
      "valid, single-frame",
    );
    expect(createImageBitmap).not.toHaveBeenCalled();
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 101, height: 50, close })),
    );
    await expect(parseImage(file())).rejects.toThrow("valid, single-frame");
    expect(close).toHaveBeenCalled();
    expect(instances).toHaveLength(0);
  });
  it("cancels the owning native worker while OCR initialization is pending", async () => {
    reply = false;
    const controller = new AbortController();
    const pending = parseImage(file(), controller.signal);
    const rejected = expect(pending).rejects.toThrow("cancelled");
    await vi.waitFor(() => expect(instances).toHaveLength(1));
    controller.abort();
    await rejected;
    expect(instances[0]!.terminate).toHaveBeenCalled();
    reply = true;
    await expect(parseImage(file())).resolves.toMatchObject({ kind: "image" });
  });
  it("closes a bitmap that resolves after cancellation", async () => {
    let release!: (value: unknown) => void;
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      ),
    );
    const controller = new AbortController();
    const pending = parseImage(file(), controller.signal);
    const rejected = expect(pending).rejects.toThrow("cancelled");
    await vi.waitFor(() => expect(createImageBitmap).toHaveBeenCalled());
    controller.abort();
    await rejected;
    release({ width: 100, height: 50, close });
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(instances).toHaveLength(0);
  });
  it("enforces single concurrency and a terminating deadline", async () => {
    vi.useFakeTimers();
    reply = false;
    const pending = parseImage(file());
    const rejected = expect(pending).rejects.toThrow("60 seconds");
    await expect(parseImage(file())).rejects.toThrow("still running");
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(imageLimits.timeoutMs);
    await rejected;
    expect(instances[0]!.terminate).toHaveBeenCalled();
  });
  it("rejects line splitting and out-of-image boxes instead of misassigning provenance", async () => {
    lines[0]!.text = "Full name: Alex\nEmail: wrong";
    await expect(parseImage(file())).rejects.toThrow(
      "Invalid local OCR output",
    );
    lines[0]!.text = "Full name: Alex";
    lines[0]!.bbox.x1 = 101;
    await expect(parseImage(file())).rejects.toThrow(
      "Invalid local OCR output",
    );
  });
});
