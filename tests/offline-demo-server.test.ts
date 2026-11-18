// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { mkdtemp, writeFile, mkdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http, { type Server } from "node:http";
import { createDemoServer } from "../scripts/serve-offline-demo.mjs";

let folder: string, server: Server;
afterEach(async () => {
  if (server)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  if (folder) await rm(folder, { recursive: true, force: true });
});
it("serves only demo assets on loopback and rejects traversal, alternate hosts, writes and links", async () => {
  folder = await mkdtemp(path.join(tmpdir(), "pb-demo-server-"));
  const demo = path.join(folder, "demo");
  await mkdir(demo);
  await mkdir(path.join(folder, "private"));
  await writeFile(path.join(demo, "index.html"), "<h1>Synthetic demo</h1>");
  await writeFile(
    path.join(folder, "private", "secret.html"),
    "private-canary",
  );
  await writeFile(path.join(demo, ".env"), "secret-canary");
  await symlink(
    path.join(folder, "private"),
    path.join(demo, "linked"),
    "junction",
  );
  server = await createDemoServer(demo);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const get = (url: string, method = "GET", host = `127.0.0.1:${port}`) =>
    new Promise<{ status: number; body: string }>((resolve) => {
      http
        .request(
          { host: "127.0.0.1", port, path: url, method, headers: { host } },
          (response) => {
            let body = "";
            response.on("data", (chunk) => (body += chunk));
            response.on("end", () =>
              resolve({ status: response.statusCode!, body }),
            );
          },
        )
        .end();
    });
  expect(await get("/")).toEqual({
    status: 200,
    body: "<h1>Synthetic demo</h1>",
  });
  expect(await get("/", "HEAD")).toEqual({ status: 200, body: "" });
  for (const url of [
    "/../private/secret.html",
    "/%2e%2e/private/secret.html",
    "/%252e%252e/private/secret.html",
    "/linked/secret.html",
    "/.env",
    "/C:%5csecret.html",
    "/%00.html",
    "//private/secret.html",
    "/%E0%A4%A",
  ]) {
    const result = await get(url);
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.body).not.toContain("canary");
  }
  expect((await get("/", "POST")).status).toBe(405);
  expect((await get("/", "GET", "evil.example")).status).toBe(403);
});
