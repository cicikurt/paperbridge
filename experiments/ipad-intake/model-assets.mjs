import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { join, resolve } from "node:path";
const root = process.env.PB_MODEL_ASSET_ROOT ? resolve(process.env.PB_MODEL_ASSET_ROOT) : fileURLToPath(new URL("./model-probe/", import.meta.url));
const runtime = join(root, "node_modules/@huggingface/transformers/dist");
const modelFiles = new Set([
  "config.json",
  "generation_config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/model_q4f16.onnx",
  "onnx/model_q4.onnx",
]);
const runtimeFiles = new Set([
  "transformers.js",
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
]);
let checked;
async function verify() {
  const manifest = JSON.parse(
    await readFile(join(root, "model-manifest.json"), "utf8"),
  );
  const files = manifest.files.filter((f) => modelFiles.has(f.path));
  for (const file of files) {
    const hash = createHash("sha256");
    for await (const data of createReadStream(
      join(root, "models/qwen", file.path),
    ))
      hash.update(data);
    if (hash.digest("hex") !== file.sha256)
      throw new Error("Model integrity check failed");
  }
  return {
    ready: true,
    model: manifest.model,
    revision: manifest.revision,
    bytes: 793197262,
    backend: "wasm / CPU / q4",
  };
}
export async function serveModelAsset(req, res, serveStatic) {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/model-info") {
    checked ??= verify().catch(() => ({ ready: false }));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(await checked));
    return true;
  }
  for (const [prefix, directory, allowed] of [
    ["/models/qwen/", join(root, "models/qwen"), modelFiles],
    ["/model-runtime/", runtime, runtimeFiles],
  ]) {
    if (!pathname.startsWith(prefix)) continue;
    const file = pathname.slice(prefix.length);
    if (!allowed.has(file)) {
      res.writeHead(404);
      res.end();
      return true;
    }
    // Model downloads are public immutable artifacts; document text never reaches this route.
    req.url = "/" + file;
    await serveStatic(req, res, directory, {
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".json": "application/json",
      ".wasm": "application/wasm",
    });
    return true;
  }
  return false;
}
