import { readFile } from "node:fs/promises";
import type { ClientConfig } from "pg";

const dbTimeoutMs = 1_000;

export async function databaseConfig(): Promise<ClientConfig> {
  const {
    PGHOST,
    PGPORT = "5432",
    PGDATABASE,
    PGUSER,
    PG_PASSWORD_FILE,
  } = process.env;
  const port = Number(PGPORT);
  if (
    !PGHOST ||
    !PGDATABASE ||
    !PGUSER ||
    !PG_PASSWORD_FILE ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("invalid database configuration");
  }
  const password = (await readFile(PG_PASSWORD_FILE, "utf8")).replace(
    /\r?\n$/,
    "",
  );
  if (!password || /[\r\n]/.test(password))
    throw new Error("invalid database secret");
  return {
    host: PGHOST,
    port,
    database: PGDATABASE,
    user: PGUSER,
    password,
    connectionTimeoutMillis: dbTimeoutMs,
  };
}

export const readinessTimeouts = {
  statement_timeout: dbTimeoutMs,
  query_timeout: dbTimeoutMs,
};
