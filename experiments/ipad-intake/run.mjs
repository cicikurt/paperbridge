import { createRequire } from "node:module";
import { dirname, resolve, extname, sep, relative } from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { readFile, lstat, realpath, open } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { prepareOcrAssets } from "../../scripts/prepare-ocr-assets.mjs";
import console from "node:console";
import process from "node:process";
import { serveModelAsset } from "./model-assets.mjs";
import { copyPwaAssets } from "./pwa-build.mjs";
import { buildOfflineWorker } from "./offline-build.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const repo = resolve(root, "../..");
const require = createRequire(resolve(repo, "apps/demo-forms/package.json"));
export async function serveStatic(request, response, directory, types = {}) {
  let handle;
  try {
    const pathname = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    if (/[\\:]/.test(pathname) || pathname.includes("\0")) throw new Error("invalid path");
    const base = resolve(directory);
    if ((await lstat(base)).isSymbolicLink()) throw new Error("linked root");
    const rootPath = await realpath(base);
    const path = resolve(
      base,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    if (!path.startsWith(base + sep)) throw new Error("outside root");
    let cursor = base;
    for (const part of relative(base, path).split(sep)) {
      cursor = resolve(cursor, part);
      if ((await lstat(cursor)).isSymbolicLink())
        throw new Error("linked path");
    }
    if (!(await realpath(path)).startsWith(rootPath + sep))
      throw new Error("outside real root");
    handle = await open(path, "r");
    const info = await handle.stat();
    if (!info.isFile()) throw new Error("not file");
    response.setHeader(
      "Content-Type",
      types[extname(path)] || "application/octet-stream",
    );
    response.setHeader("Content-Length", info.size);
    if (request.method === "HEAD") {
      await handle.close();
      handle = undefined;
      response.end();
      return;
    }
    const stream = handle.createReadStream();
    handle = undefined;
    const close = () => stream.destroy();
    response.once("close", close);
    stream.once("close", () => response.off("close", close));
    stream.once("error", () => response.destroy());
    stream.pipe(response);
  } catch {
    await handle?.close().catch(() => {});
    if (!response.headersSent) {
      response.removeHeader("Content-Length");
      response.writeHead(404);
      response.end("Not found");
    } else response.destroy();
  }
}
const direct =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const mode = direct ? process.argv[2] || "serve" : "import";
if (mode === "build") {
  await prepareOcrAssets();
  const { build } = await import(pathToFileURL(require.resolve("vite")).href);
  await build({
    configFile: false,
    root,
    publicDir: resolve(repo, "apps/extension/public"),
    build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
    worker: { format: "es" },
  });
  await copyPwaAssets(resolve(root,"dist"));
  await buildOfflineWorker(resolve(root,"dist"));
} else if (mode === "serve") {
  const dist = resolve(root, "dist");
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".png": "image/png",
    ".wasm": "application/wasm",
  };
  const handler = async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405);
      response.end();
      return;
    }
    if (await serveModelAsset(request, response, serveStatic)) return;
    await serveStatic(request, response, dist, types);
  };
  const tls = process.env.PB_IPAD_CERT && process.env.PB_IPAD_KEY;
  const server = tls
    ? createHttpsServer(
        {
          cert: await readFile(process.env.PB_IPAD_CERT),
          key: await readFile(process.env.PB_IPAD_KEY),
        },
        handler,
      )
    : createServer(handler);
  const host = process.env.PB_IPAD_HOST || "127.0.0.1";
  const port = Number(process.env.PB_IPAD_PORT || 5188);
  if (host !== "127.0.0.1" && host !== "localhost" && !tls)
    throw new Error(
      "LAN requires a trusted HTTPS certificate. Set PB_IPAD_CERT and PB_IPAD_KEY.",
    );
  server.listen(port, host, () =>
    console.log(
      `PaperBridge iPad Web App preview: ${tls ? "https" : "http"}://${host}:${port}`,
    ),
  );
} else if (direct) {
  throw new Error("Use: node experiments/ipad-intake/run.mjs build|serve");
}
