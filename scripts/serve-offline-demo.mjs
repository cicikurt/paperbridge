import { createServer } from "node:http";
import process from "node:process";
import console from "node:console";
import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// Serves only this package's synthetic demo, never the repository or extension.
export async function createDemoServer(folder) {
  const root = await realpath(folder);
  if ((await lstat(folder)).isSymbolicLink())
    throw new Error("Demo root must not be a symbolic link.");
  return createServer(async (request, response) => {
    const fail = (status) => {
      response.writeHead(status, {
        "Content-Type": "text/plain",
        "X-Content-Type-Options": "nosniff",
      });
      response.end("Request unavailable.");
    };
    if (request.headers.host !== `127.0.0.1:${response.socket.localPort}`)
      return fail(403);
    if (!["GET", "HEAD"].includes(request.method)) return fail(405);
    try {
      const raw = request.url.split("?")[0];
      const pathname = decodeURIComponent(raw);
      if (
        !pathname.startsWith("/") ||
        /[\\:%]/.test(pathname) ||
        [...pathname].some((char) => char.charCodeAt(0) < 32)
      )
        return fail(400);
      const parts =
        pathname === "/" ? ["index.html"] : pathname.slice(1).split("/");
      if (parts.some((part) => !part || part.startsWith("."))) return fail(404);
      let target = root;
      for (const part of parts) {
        target = resolve(target, part);
        if (
          !target.startsWith(root + sep) ||
          (await lstat(target)).isSymbolicLink()
        )
          return fail(404);
      }
      if (
        !(await lstat(target)).isFile() ||
        !(await realpath(target)).startsWith(root + sep)
      )
        return fail(404);
      const type = types[extname(target)];
      if (!type) return fail(404);
      const data = await readFile(target);
      response.writeHead(200, {
        "Content-Type": type,
        "Content-Length": data.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : data);
    } catch {
      fail(404);
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const server = await createDemoServer(
    resolve(dirname(fileURLToPath(import.meta.url)), "demo"),
  );
  server.on("error", () => {
    console.error(
      "Cannot start demo. Check that port 5173 is free and demo/ exists.",
    );
    process.exitCode = 1;
  });
  server.listen(5173, "127.0.0.1", () =>
    console.log("Synthetic demo: http://127.0.0.1:5173/ — Ctrl+C to stop."),
  );
}
