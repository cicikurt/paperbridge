import { open, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg, { type Pool } from "pg";
import { databaseConfig, readinessTimeouts } from "./db.js";
import { newSecret, secretDigest } from "./auth.js";
import { activateRestoredVault, backupCheckpoint, clearVault, vaultStatus } from "./sync.js";
import { readNoteProtection } from "./note-protection.js";

/** Output path must be new; mode 0600 is not a Windows ACL guarantee. */
export async function issueCode(pool: Pool, outputPath: string) {
  const file = await open(outputPath, "wx", 0o600);
  const client = await pool.connect().catch(async (error: unknown) => {
    await file.close();
    await unlink(outputPath);
    throw error;
  });
  let broken = false;
  try {
    await client.query("BEGIN");
    const code = newSecret();
    await client.query(
      `INSERT INTO hub.pairing_codes(code_digest, created_at, expires_at)
       VALUES ($1, statement_timestamp(), statement_timestamp() + interval '5 minutes')`,
      [secretDigest(code)],
    );
    await file.writeFile(
      JSON.stringify({ code, expiresInSeconds: 300 }) + "\n",
    );
    await file.sync();
    await file.close();
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    await file.close().catch(() => {});
    await unlink(outputPath).catch(() => {});
    throw error;
  } finally {
    client.release(broken);
  }
}

export async function runAdmin(args: string[], pool: Pool) {
  const [command, value] = args;
  if (command === "vault-status" && args.length === 1)
    return JSON.stringify(await vaultStatus(pool));
  if (command === "backup-checkpoint" && args.length === 1)
    return JSON.stringify(await backupCheckpoint(pool));
  if (
    command === "activate-restored-vault" && args.length === 5 &&
    /^(0|[1-9][0-9]*)$/.test(value ?? "") && Number.isSafeInteger(Number(value)) &&
    /^(0|[1-9][0-9]{0,18})$/.test(args[2] ?? "") &&
    /^[0-9a-f]{64}$/.test(args[3] ?? "") && args[4] === "--confirm-isolated-copy"
  ) {
    const protection = await readNoteProtection();
    if (!protection) throw new Error("Hub data key is required for restore");
    return JSON.stringify(await activateRestoredVault(pool, Number(value), args[2]!, args[3]!, protection));
  }
  if (
    command === "clear-vault" &&
    args.length === 4 &&
    value === "--expected-epoch" &&
    /^(0|[1-9][0-9]*)$/.test(args[2] ?? "") &&
    Number.isSafeInteger(Number(args[2])) &&
    args[3] === "--confirm-clear-vault"
  )
    return JSON.stringify(await clearVault(pool, Number(args[2])));
  if (command === "issue-code" && args.length === 2 && value) {
    await issueCode(pool, value);
    return "Pairing code written to private output file. Valid for at most 5 minutes.";
  }
  if (command === "list" && args.length === 1) {
    const { rows } = await pool.query(
      "SELECT device_id, display_name, created_at, revoked_at FROM hub.devices ORDER BY created_at, device_id",
    );
    return JSON.stringify(rows);
  }
  if (
    command === "revoke" &&
    args.length === 2 &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value ?? "")
  ) {
    await pool.query(
      "UPDATE hub.devices SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE device_id = $1",
      [value],
    );
    return "Device revoked if present. Previously copied data is not erased.";
  }
  throw new Error("Invalid administrative command");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  let pool: Pool | undefined;
  try {
    const config = await databaseConfig();
    // A remotely callable endpoint must never gain this administrative role.
    if (config.user !== "paperbridge_migrate")
      throw new Error("Administrative database role required");
    pool = new pg.Pool({ ...config, ...readinessTimeouts });
    console.info(await runAdmin(process.argv.slice(2), pool));
  } catch {
    console.error(
      "Hub administration failed. Check command, database role, target vault epoch and private output path.",
    );
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
