import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, mkdir, copyFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "apps/extension/package.json"));
export async function prepareOcrAssets() {
  const model = resolve(root, "vendor/ocr/eng.traineddata");
  const hash = createHash("sha256")
    .update(await readFile(model))
    .digest("hex");
  if (
    hash !== "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"
  )
    throw new Error("OCR language asset integrity check failed");
  const output = resolve(root, "apps/extension/public/ocr");
  for (const [asset, expected] of [
    [
      "tesseract.js/dist/worker.min.js",
      "576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d",
    ],
    [
      "tesseract.js-core/tesseract-core-lstm.wasm.js",
      "eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680",
    ],
  ]) {
    if (
      createHash("sha256")
        .update(await readFile(require.resolve(asset)))
        .digest("hex") !== expected
    )
      throw new Error("OCR runtime asset integrity check failed");
  }
  await mkdir(output, { recursive: true });
  for (const [source, name] of [
    [require.resolve("tesseract.js/dist/worker.min.js"), "worker.min.js"],
    [
      require.resolve("tesseract.js/dist/worker.min.js.LICENSE.txt"),
      "worker.min.js.LICENSE.txt",
    ],
    [
      require.resolve("tesseract.js-core/tesseract-core-lstm.wasm.js"),
      "tesseract-core-lstm.wasm.js",
    ],
    [require.resolve("tesseract.js/LICENSE.md"), "TESSERACT-LICENSE"],
    [require.resolve("tesseract.js-core/LICENSE"), "CORE-LICENSE"],
    [resolve(root, "vendor/ocr/TESSDATA-LICENSE"), "TESSDATA-LICENSE"],
    [model, "eng.traineddata"],
    [resolve(root, "vendor/ocr/THIRD-PARTY-NOTICES"), "THIRD-PARTY-NOTICES"],
    [resolve(root, "vendor/ocr/NOTICE-SOURCES.json"), "NOTICE-SOURCES.json"],
  ])
    await copyFile(source, resolve(output, name));
}
