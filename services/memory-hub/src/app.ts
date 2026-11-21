import Fastify from "fastify";
import type { Pool } from "pg";
import { matchesMigrationPrefix, type Migration } from "./migrations.js";
import { AuthError, registerAuthentication, type AuthOptions } from "./auth.js";
import { registerSync } from "./sync.js";
import type { NoteProtection } from "./note-protection.js";

const readinessSql = `
  SELECT version, checksum
  FROM hub.schema_migrations
  WHERE to_regclass('hub.hub_state') IS NOT NULL
    AND to_regclass('hub.devices') IS NOT NULL
    AND to_regclass('hub.notes') IS NOT NULL
    AND to_regclass('hub.receipts') IS NOT NULL
    AND to_regclass('hub.change_log') IS NOT NULL
    AND to_regclass('hub.conflicts') IS NOT NULL
    AND to_regclass('hub.pairing_codes') IS NOT NULL
    AND to_regclass('hub.device_credentials') IS NOT NULL
  ORDER BY version
`;

export function createHub(
  pool: Pool,
  migrations: readonly Migration[],
  options: AuthOptions & { noteProtection?: NoteProtection } = {},
) {
  const app = Fastify({
    ...(options.https ? { https: options.https } : {}),
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  app.setErrorHandler((error, _request, reply) => {
    const httpStatus = (error as { statusCode?: number } | null)?.statusCode;
    const status =
      error instanceof AuthError
        ? error.statusCode
        : httpStatus && [400, 413, 415].includes(httpStatus)
          ? httpStatus
          : 503;
    reply
      .header("Cache-Control", "no-store")
      .code(status)
      .send({
        error:
          error instanceof AuthError
            ? error.message
            : status < 500
              ? "Invalid request"
              : "Service unavailable",
      });
  });
  const authenticate = registerAuthentication(app, pool, options);
  app.decorate("authenticate", authenticate);
  registerSync(app as typeof app & { authenticate: typeof authenticate }, pool, options.noteProtection);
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
  return app as typeof app & { authenticate: typeof authenticate };
}
