import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import {
  canonicalJson,
  parseSyncNoteQuery,
  parseSyncPullQuery,
  validateRestoreOperation,
  validateSyncOperation,
  type SyncOperation,
  type SyncPushResult,
  type SyncFailure,
  type SyncPullQuery,
  type SyncPullResult,
  type SyncNoteQuery,
  type SyncNoteResult,
  type SyncWriteKind,
  type Memory,
} from "@paperbridge/contracts/runtime";
import { AuthError, secretDigest } from "./auth.js";
import type { NoteProtection } from "./note-protection.js";

type Result = { status: number; body: SyncPushResult | SyncFailure };
type Identity = { deviceId: string };
type NoteRow = {
  note_id: string;
  revision: string;
  deleted: boolean;
  markdown: string;
  facts: Memory["facts"];
  sealed_body: string | null;
  updated_by: string;
  updated_at: Date;
};
type SyncApp = FastifyInstance & {
  authenticate(request: FastifyRequest): Promise<Identity>;
};
declare module "fastify" {
  interface FastifyRequest {
    syncDeviceId: string;
  }
}

export function operationDigest(
  operation: SyncOperation,
  kind: SyncWriteKind = "push",
) {
  const hash = createHash("sha256");
  if (kind === "restore") hash.update("restore\0");
  return hash.update(canonicalJson(operation)).digest("hex");
}

async function transaction<T>(
  pool: Pool,
  readOnly: boolean,
  run: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query(
      readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN",
    );
    await client.query("SET LOCAL lock_timeout = '750ms'");
    await client.query("SET LOCAL statement_timeout = '1000ms'");
    await client.query(
      "SET LOCAL idle_in_transaction_session_timeout = '3000ms'",
    );
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

function epochNumber(value: string) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0)
    throw new Error("Invalid stored version");
  return number;
}

export async function pushOperation(
  pool: Pool,
  operation: SyncOperation,
  tokenDigest: string,
  kind: SyncWriteKind = "push",
  protection?: NoteProtection,
): Promise<Result> {
  const requestDigest = operationDigest(operation, kind);
  const digest = protection?.receiptDigest(requestDigest) ?? requestDigest;
  return transaction(pool, false, async (client) => {
    const state = (
      await client.query<{ vault_epoch: string }>(
        "SELECT vault_epoch FROM hub.hub_state WHERE singleton FOR UPDATE",
      )
    ).rows[0]!;
    const vaultEpoch = epochNumber(state.vault_epoch);
    if (vaultEpoch !== operation.vaultEpoch)
      return { status: 409, body: { ok: false, code: "STALE", vaultEpoch } };

    // Hold both identity rows until commit; revocation and expiry are rechecked after waiting.
    await client.query(
      `SELECT d.device_id FROM hub.devices d JOIN hub.device_credentials c USING (device_id)
       WHERE d.device_id = $1 FOR SHARE OF d, c`,
      [operation.deviceId],
    );
    const active = await client.query(
      `SELECT d.device_id FROM hub.devices d JOIN hub.device_credentials c USING (device_id)
       WHERE d.device_id = $1 AND d.revoked_at IS NULL AND c.token_digest = $2
         AND c.expires_at > clock_timestamp()`,
      [operation.deviceId, tokenDigest],
    );
    if (active.rowCount !== 1) throw new AuthError(401, "Invalid credentials");

    const receipt = (
      await client.query<{
        device_id: string;
        vault_epoch: string;
        request_digest: string;
        result: Result;
      }>(
        "SELECT device_id, vault_epoch, request_digest, result FROM hub.receipts WHERE op_id = $1",
        [operation.opId],
      )
    ).rows[0];
    if (receipt) {
      if (
        receipt.device_id === operation.deviceId &&
        receipt.vault_epoch === state.vault_epoch &&
        receipt.request_digest === digest
      )
        return receipt.result;
      return { status: 403, body: { ok: false, code: "REJECTED" } };
    }

    const current = (
      await client.query<{ revision: string; deleted: boolean }>(
        "SELECT revision, deleted FROM hub.notes WHERE note_id = $1",
        [operation.noteId],
      )
    ).rows[0];
    const currentRevision = current ? epochNumber(current.revision) : 0;
    let result: Result;
    let conflict = false;
    if (!current && (kind === "restore" || operation.baseRevision !== 0)) {
      result = {
        status: 409,
        body: {
          ok: false,
          code: "STALE",
          opId: operation.opId,
          noteId: operation.noteId,
          currentRevision,
        },
      };
    } else if (
      current &&
      (current.deleted !== (kind === "restore") ||
        operation.baseRevision !== currentRevision)
    ) {
      conflict = true;
      result = {
        status: 409,
        body: {
          ok: false,
          code: "CONFLICT",
          opId: operation.opId,
          noteId: operation.noteId,
          currentRevision,
        },
      };
    } else {
      const revision = currentRevision + 1;
      if (!Number.isSafeInteger(revision)) throw new Error("Version exhausted");
      const memory = operation.memory;
      const sealed = !memory.deleted && protection
        ? protection.seal(operation.noteId, String(revision), memory)
        : null;
      await client.query(
        `INSERT INTO hub.notes(note_id, revision, deleted, markdown, facts, updated_by, sealed_body)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (note_id) DO UPDATE SET revision = EXCLUDED.revision, deleted = EXCLUDED.deleted,
           markdown = EXCLUDED.markdown, facts = EXCLUDED.facts, sealed_body = EXCLUDED.sealed_body,
           updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [
          operation.noteId,
          revision,
          memory.deleted,
          sealed ? "" : memory.markdown,
          sealed ? "[]" : JSON.stringify(memory.facts),
          operation.deviceId,
          sealed,
        ],
      );
      const changeSeq = (
        await client.query<{ last_change_seq: string }>(
          "UPDATE hub.hub_state SET last_change_seq = last_change_seq + 1 WHERE singleton RETURNING last_change_seq",
        )
      ).rows[0]!.last_change_seq;
      await client.query(
        `INSERT INTO hub.change_log(change_seq, vault_epoch, note_id, note_revision, change_type)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          changeSeq,
          vaultEpoch,
          operation.noteId,
          revision,
          memory.deleted ? "delete" : "upsert",
        ],
      );
      result = {
        status: 200,
        body: {
          ok: true,
          opId: operation.opId,
          noteId: operation.noteId,
          vaultEpoch,
          serverRevision: revision,
          changeSeq,
        },
      };
    }
    await client.query(
      "INSERT INTO hub.receipts(op_id, device_id, vault_epoch, request_digest, result) VALUES ($1, $2, $3, $4, $5)",
      [
        operation.opId,
        operation.deviceId,
        vaultEpoch,
        digest,
        JSON.stringify(result),
      ],
    );
    if (conflict)
      await client.query(
        `INSERT INTO hub.conflicts(op_id, device_id, vault_epoch, note_id, base_revision, current_revision)
       VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          operation.opId,
          operation.deviceId,
          vaultEpoch,
          operation.noteId,
          operation.baseRevision,
          currentRevision,
        ],
      );
    return result;
  });
}

function noteMirror(row: NoteRow, protection?: NoteProtection): Omit<SyncNoteResult, "vaultEpoch"> {
  if (!row.deleted && Boolean(row.sealed_body) !== Boolean(protection))
    throw new Error("Unusable protected note");
  const body = row.sealed_body && protection
    ? protection.open(row.note_id, row.revision, row.sealed_body)
    : { markdown: row.markdown, facts: row.facts };
  return {
    noteId: row.note_id,
    updatedBy: row.updated_by,
    memory: {
      schemaVersion: 1,
      id: row.note_id,
      revision: epochNumber(row.revision),
      deleted: row.deleted,
      ...body,
      updatedAt: row.updated_at.toISOString(),
    },
  };
}

async function readNote(
  pool: Pool,
  query: SyncNoteQuery,
  protection?: NoteProtection,
): Promise<{ status: number; body: SyncNoteResult | SyncFailure }> {
  return transaction(pool, true, async (client) => {
    const state = await client.query<{ vault_epoch: string }>(
      "SELECT vault_epoch FROM hub.hub_state WHERE singleton",
    );
    const vaultEpoch = epochNumber(state.rows[0]!.vault_epoch);
    if (vaultEpoch !== query.vaultEpoch)
      return { status: 409, body: { ok: false, code: "STALE", vaultEpoch } };
    const {
      rows: [note],
    } = await client.query<NoteRow>(
      `SELECT note_id, revision, deleted, markdown, facts, sealed_body, updated_by, updated_at
       FROM hub.notes WHERE note_id = $1`,
      [query.noteId],
    );
    return note
      ? { status: 200, body: { vaultEpoch, ...noteMirror(note, protection) } }
      : {
          status: 404,
          body: {
            ok: false,
            code: "STALE",
            noteId: query.noteId,
            currentRevision: 0,
          },
        };
  });
}

export async function vaultStatus(pool: Pool) {
  return transaction(pool, true, async (client) => {
    const {
      rows: [row],
    } = await client.query<{
      vault_epoch: string;
      last_change_seq: string;
      notes: string;
      change_log: string;
      receipts: string;
      conflicts: string;
    }>(`SELECT vault_epoch, last_change_seq,
               (SELECT count(*) FROM hub.notes) AS notes,
               (SELECT count(*) FROM hub.change_log) AS change_log,
               (SELECT count(*) FROM hub.receipts) AS receipts,
               (SELECT count(*) FROM hub.conflicts) AS conflicts
        FROM hub.hub_state WHERE singleton`);
    return {
      vaultEpoch: epochNumber(row!.vault_epoch),
      highWatermark: row!.last_change_seq,
      counts: {
        notes: row!.notes,
        changes: row!.change_log,
        receipts: row!.receipts,
        conflicts: row!.conflicts,
      },
    };
  });
}

export async function clearVault(pool: Pool, expectedEpoch: number) {
  return transaction(pool, false, async (client) => {
    const role = await client.query<{ current_user: string }>(
      "SELECT current_user",
    );
    if (role.rows[0]?.current_user !== "paperbridge_migrate")
      throw new Error("Administrative database role required");
    const state = await client.query<{
      vault_epoch: string;
      last_change_seq: string;
    }>(
      "SELECT vault_epoch, last_change_seq FROM hub.hub_state WHERE singleton FOR UPDATE",
    );
    const row = state.rows[0]!;
    const vaultEpoch = epochNumber(row.vault_epoch);
    if (vaultEpoch !== expectedEpoch || vaultEpoch >= Number.MAX_SAFE_INTEGER)
      throw new Error("Vault epoch does not match or is exhausted");
    const conflicts = await client.query("DELETE FROM hub.conflicts");
    const changes = await client.query("DELETE FROM hub.change_log");
    const receipts = await client.query("DELETE FROM hub.receipts");
    const notes = await client.query("DELETE FROM hub.notes");
    await client.query(
      "UPDATE hub.hub_state SET vault_epoch = $1 WHERE singleton",
      [vaultEpoch + 1],
    );
    return {
      vaultEpoch: vaultEpoch + 1,
      highWatermark: row.last_change_seq,
      removed: {
        conflicts: conflicts.rowCount,
        changes: changes.rowCount,
        receipts: receipts.rowCount,
        notes: notes.rowCount,
      },
    };
  });
}

/** Activate a staged copy only after comparing it with the current source vault. */
export async function backupCheckpoint(pool: Pool) {
  const { rows: [row] } = await pool.query<{ vault_epoch: string; last_change_seq: string; verifier: string }>(
    "SELECT vault_epoch, last_change_seq, verifier FROM hub.hub_state CROSS JOIN hub.note_protection",
  );
  if (!row) throw new Error("Protected source vault required");
  return {
    vaultEpoch: epochNumber(row.vault_epoch),
    highWatermark: row.last_change_seq,
    vaultFingerprint: createHash("sha256").update(row.verifier).digest("hex"),
  };
}

export async function activateRestoredVault(
  pool: Pool,
  expectedEpoch: number,
  expectedCursor: string,
  expectedFingerprint: string,
  protection: NoteProtection,
) {
  return transaction(pool, false, async (client) => {
    const { rows: [role] } = await client.query<{ current_user: string }>("SELECT current_user");
    if (role?.current_user !== "paperbridge_migrate") throw new Error("Administrative database role required");
    const { rows: [state] } = await client.query<{ vault_epoch: string; last_change_seq: string }>(
      "SELECT vault_epoch, last_change_seq FROM hub.hub_state WHERE singleton FOR UPDATE",
    );
    const vaultEpoch = epochNumber(state!.vault_epoch);
    if (vaultEpoch !== expectedEpoch || state!.last_change_seq !== expectedCursor || vaultEpoch >= Number.MAX_SAFE_INTEGER)
      throw new Error("Backup cannot be matched to the current source. Keep the copy isolated.");
    const { rows: [header] } = await client.query<{ verifier: string }>("SELECT verifier FROM hub.note_protection");
    if (!header || createHash("sha256").update(header.verifier).digest("hex") !== expectedFingerprint)
      throw new Error("Restored vault does not match the current source identity");
    protection.checkVerifier(header.verifier);
    const { rows: notes } = await client.query<Pick<NoteRow, "note_id" | "revision" | "sealed_body">>(
      "SELECT note_id, revision, sealed_body FROM hub.notes WHERE NOT deleted",
    );
    for (const note of notes) {
      if (!note.sealed_body) throw new Error("Restored note is not protected");
      protection.open(note.note_id, note.revision, note.sealed_body);
    }
    await client.query("DELETE FROM hub.pairing_codes");
    await client.query("DELETE FROM hub.device_credentials");
    await client.query("UPDATE hub.devices SET revoked_at = COALESCE(revoked_at, clock_timestamp())");
    await client.query("DELETE FROM hub.conflicts");
    await client.query("DELETE FROM hub.receipts");
    await client.query("DELETE FROM hub.change_log");
    const epoch = vaultEpoch + 1;
    await client.query(
      `INSERT INTO hub.change_log(change_seq, vault_epoch, note_id, note_revision, change_type)
       SELECT row_number() OVER (ORDER BY note_id) + $2::bigint, $1::bigint,
         note_id, revision, CASE WHEN deleted THEN 'delete' ELSE 'upsert' END FROM hub.notes`,
      [epoch, expectedCursor],
    );
    await client.query(
      `UPDATE hub.hub_state SET vault_epoch = $1,
         last_change_seq = last_change_seq + (SELECT count(*) FROM hub.notes) WHERE singleton`,
      [epoch],
    );
    return { vaultEpoch: epoch, devicesMustPairAgain: true };
  });
}

export async function pullChanges(
  pool: Pool,
  query: SyncPullQuery,
  protection?: NoteProtection,
): Promise<{ status: number; body: SyncPullResult | SyncFailure }> {
  return transaction(pool, true, async (client) => {
    const state = (
      await client.query<{ vault_epoch: string; last_change_seq: string }>(
        "SELECT vault_epoch, last_change_seq FROM hub.hub_state WHERE singleton",
      )
    ).rows[0]!;
    const vaultEpoch = epochNumber(state.vault_epoch);
    if (vaultEpoch !== query.vaultEpoch)
      return { status: 409, body: { ok: false, code: "STALE", vaultEpoch } };
    if (BigInt(query.after) > BigInt(state.last_change_seq))
      return { status: 400, body: { ok: false, code: "INVALID_INPUT" } };
    const events = (
      await client.query<NoteRow & { change_seq: string }>(
        `SELECT e.change_seq, n.note_id, n.revision, n.deleted, n.markdown, n.facts, n.sealed_body, n.updated_by, n.updated_at
       FROM hub.change_log e JOIN hub.notes n USING (note_id)
       WHERE e.vault_epoch = $1 AND e.change_seq > $2 AND e.change_seq <= $3
       ORDER BY e.change_seq LIMIT $4`,
        [vaultEpoch, query.after, state.last_change_seq, query.limit + 1],
      )
    ).rows;
    const hasMore = events.length > query.limit;
    const consumed = events.slice(0, query.limit);
    const nextCursor = hasMore
      ? consumed.at(-1)!.change_seq
      : state.last_change_seq;
    const changes = new Map<string, SyncPullResult["changes"][number]>();
    for (const row of consumed) {
      changes.delete(row.note_id);
      changes.set(row.note_id, {
        seq: row.change_seq,
        ...noteMirror(row, protection),
      });
    }
    return {
      status: 200,
      body: {
        vaultEpoch,
        nextCursor,
        highWatermark: state.last_change_seq,
        hasMore,
        changes: [...changes.values()],
      },
    };
  });
}

export function registerSync(app: SyncApp, pool: Pool, protection?: NoteProtection) {
  app.decorateRequest("syncDeviceId", "");
  const options = {
    bodyLimit: 1024 * 1024,
    onRequest: async (
      request: FastifyRequest,
      reply: import("fastify").FastifyReply,
    ) => {
      reply.header("Cache-Control", "no-store");
      request.syncDeviceId = (await app.authenticate(request)).deviceId;
    },
    errorHandler: (
      error: Error & { statusCode?: number },
      _request: FastifyRequest,
      reply: import("fastify").FastifyReply,
    ) => {
      if (error instanceof AuthError)
        return reply.code(error.statusCode).send({ error: error.message });
      const status =
        error.statusCode && [400, 413, 415].includes(error.statusCode)
          ? error.statusCode
          : 503;
      return reply.code(status).send({
        ok: false,
        code: status < 500 ? "INVALID_INPUT" : "STORAGE_FAILED",
      });
    },
  };
  for (const kind of ["push", "restore"] as const) {
    const validate =
      kind === "restore" ? validateRestoreOperation : validateSyncOperation;
    app.post(`/v1/sync/${kind}`, options, async (request, reply) => {
      if (!validate(request.body))
        return reply.code(400).send({ ok: false, code: "INVALID_INPUT" });
      if (request.body.deviceId !== request.syncDeviceId)
        return reply.code(403).send({ ok: false, code: "REJECTED" });
      const result = await pushOperation(
        pool,
        request.body,
        secretDigest(request.headers.authorization!.slice(7)),
        kind,
        protection,
      );
      return reply
        .code(result.status)
        .type("application/json")
        .send(canonicalJson(result.body));
    });
  }
  app.get("/v1/sync/note", options, async (request, reply) => {
    const query = parseSyncNoteQuery(
      request.raw.url!.split("?").slice(1).join("?"),
    );
    if (!query)
      return reply.code(400).send({ ok: false, code: "INVALID_INPUT" });
    const result = await readNote(pool, query, protection);
    return reply.code(result.status).send(result.body);
  });
  app.get("/v1/sync/pull", options, async (request, reply) => {
    const query = parseSyncPullQuery(
      request.raw.url!.split("?").slice(1).join("?"),
    );
    if (!query)
      return reply.code(400).send({ ok: false, code: "INVALID_INPUT" });
    const result = await pullChanges(pool, query, protection);
    return reply.code(result.status).send(result.body);
  });
}
