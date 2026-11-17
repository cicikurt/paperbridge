import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import type { Client } from "pg";

type MigrationRecord = { version: string; checksum: string };
export type Migration = MigrationRecord & { sql: string };

export async function readMigrations(
  directory = new URL("../migrations/", import.meta.url),
): Promise<Migration[]> {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const versions = new Set<string>();
  if (!names.length) throw new Error("no migrations");
  return Promise.all(
    names.map(async (name) => {
      const version = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
      if (!version || versions.has(version))
        throw new Error("invalid migration filenames");
      versions.add(version);
      const sql = await readFile(new URL(name, directory));
      return {
        version,
        sql: sql.toString("utf8"),
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
}

export function matchesMigrationPrefix(
  applied: readonly MigrationRecord[],
  migrations: readonly MigrationRecord[],
) {
  return applied.every(
    (row, index) =>
      row.version === migrations[index]?.version &&
      row.checksum === migrations[index]?.checksum,
  );
}

export class MigrationHistoryError extends Error {}

export async function runMigrations(
  client: Client,
  migrations: readonly Migration[],
): Promise<string[]> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [21001]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS hub.schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query<MigrationRecord>(
      "SELECT version, checksum FROM hub.schema_migrations ORDER BY version",
    );
    if (!matchesMigrationPrefix(rows, migrations))
      throw new MigrationHistoryError();
    const pending = migrations.slice(rows.length);
    for (const { version, sql, checksum } of pending) {
      await client.query(sql);
      await client.query(
        "INSERT INTO hub.schema_migrations (version, checksum) VALUES ($1, $2)",
        [version, checksum],
      );
    }
    await client.query("COMMIT");
    return pending.map(({ version }) => version);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
