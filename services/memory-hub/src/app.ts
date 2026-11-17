import Fastify from "fastify";
import type { Pool } from "pg";
import { matchesMigrationPrefix, type Migration } from "./migrations.js";

const readinessSql = `
  SELECT version, checksum
  FROM hub.schema_migrations
  WHERE to_regclass('hub.hub_state') IS NOT NULL
    AND to_regclass('hub.devices') IS NOT NULL
    AND to_regclass('hub.notes') IS NOT NULL
    AND to_regclass('hub.receipts') IS NOT NULL
    AND to_regclass('hub.change_log') IS NOT NULL
    AND to_regclass('hub.conflicts') IS NOT NULL
  ORDER BY version
`;

export function createHub(pool: Pool, migrations: readonly Migration[]) {
  const app = Fastify();
  pool.on("error", () => console.error("Memory Hub database connection lost"));
  app.addHook("onClose", () => pool.end());
  app.get("/health", async (_request, reply) => {
    try {
      const { rows } =
        await pool.query<Pick<Migration, "version" | "checksum">>(readinessSql);
      if (
        rows.length === migrations.length &&
        matchesMigrationPrefix(rows, migrations)
      )
        return { ok: true };
    } catch {
      // The response deliberately omits database error details.
    }
    return reply.code(503).send({ ok: false });
  });
  return app;
}
