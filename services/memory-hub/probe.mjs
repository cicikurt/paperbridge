import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Buffer } from "node:buffer";
import console from "node:console";
import { performance } from "node:perf_hooks";

const token = readFileSync("/run/secrets/pb008_token", "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Invalid Hub probe token file");
const expected = Buffer.from(`Bearer ${token}`);

createServer((request, response) => {
  const start = performance.now();
  const supplied = Buffer.from(request.headers.authorization ?? "");
  const authenticated = supplied.length === expected.length && timingSafeEqual(supplied, expected);
  const status = request.url !== "/v1/connection-check" || request.method !== "GET"
    ? 404
    : authenticated ? 200 : 401;
  response.on("finish", () => {
    console.info(JSON.stringify({ status, ms: Math.round(performance.now() - start) }));
  });
  response.writeHead(status, {
    "Cache-Control": "no-store",
    ...(status === 401 && { "WWW-Authenticate": "Bearer" }),
    ...(status === 200 && { "Content-Type": "application/json" }),
  });
  response.end(status === 200 ? '{"ok":true}' : undefined);
}).listen(3000, "0.0.0.0");
