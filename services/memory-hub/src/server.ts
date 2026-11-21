import pg from "pg";
import { createHub } from "./app.js";
import { databaseConfig, readinessTimeouts } from "./db.js";
import { readMigrations } from "./migrations.js";
import { readNoteProtection, verifyNoteProtection } from "./note-protection.js";

let app: ReturnType<typeof createHub> | undefined;
try {
  const port = Number(process.env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("invalid port");
  const config = await databaseConfig();
  const migrations = await readMigrations();
  const trustedProxyAddresses = (process.env.PB_TRUSTED_PROXY_ADDRESSES ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  const noteProtection = await readNoteProtection();
  const pool = new pg.Pool({ ...config, ...readinessTimeouts });
  app = createHub(
    pool,
    migrations,
    {
      trustedProxyAddresses,
      noteProtection,
    },
  );
  await verifyNoteProtection(pool, noteProtection);
  await app.listen({ host: process.env.HOST ?? "127.0.0.1", port });
  console.info("Memory Hub listening");
} catch {
  console.error("Memory Hub startup failed");
  await app?.close();
  process.exitCode = 1;
}

if (app && !process.exitCode) {
  const listening = app;
  async function shutdown() {
    try {
      await listening.close();
    } catch {
      console.error("Memory Hub shutdown failed");
      process.exitCode = 1;
    }
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
