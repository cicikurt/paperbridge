import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { URLSearchParams } from "node:url";
import pg from "pg";
import { createHub } from "./dist/app.js";
import { databaseConfig, readinessTimeouts } from "./dist/db.js";
import { readMigrations, runMigrations } from "./dist/migrations.js";
import { newSecret, secretDigest, redeemPairingCode } from "./dist/auth.js";
import { runAdmin } from "./dist/pairing-admin.js";
import {
  validateSyncPushResult,
  validateSyncPullResult,
  validateSyncNoteResult,
} from "@paperbridge/contracts/runtime";

const config = await databaseConfig();
const admin = new pg.Client(config);
const adminPool = new pg.Pool(config);
await admin.connect();
const migrations = await readMigrations();
const runtime = new pg.Pool({
  ...config,
  ...readinessTimeouts,
  user: "paperbridge_hub",
  password: (await readFile("/run/secrets/pb_hub_password", "utf8")).trim(),
});
const gates = new Map();
let snapshotGate;
let beforeTransaction;
let clearGate;
const wiredPool = {
  query: runtime.query.bind(runtime),
  on: runtime.on.bind(runtime),
  end: runtime.end.bind(runtime),
  connect: async () => {
    if (beforeTransaction) {
      const hook = beforeTransaction;
      beforeTransaction = undefined;
      await hook();
    }
    const client = await runtime.connect();
    return {
      release: client.release.bind(client),
      query: async (sql, values) => {
        const result = await client.query(sql, values);
        if (
          sql.startsWith("INSERT INTO hub.receipts") &&
          gates.has(values[0])
        ) {
          const gate = gates.get(values[0]);
          gate.started();
          await gate.wait;
          gates.delete(values[0]);
        }
        if (
          snapshotGate &&
          [
            "SELECT vault_epoch, last_change_seq FROM hub.hub_state WHERE singleton",
            "SELECT vault_epoch FROM hub.hub_state WHERE singleton",
          ].includes(sql)
        ) {
          const gate = snapshotGate;
          snapshotGate = undefined;
          gate.started();
          await gate.wait;
        }
        return result;
      },
    };
  },
};
const app = createHub(wiredPool, migrations, {
  trustedProxyAddresses: ["127.0.0.1"],
});
const fixture = JSON.parse(await readFile("sync-fixture.json", "utf8"));
let serial = 0;
function operation(
  device,
  noteId,
  baseRevision = 0,
  deleted = false,
  localRevision = 7,
  epoch = 0,
) {
  return {
    ...fixture.operation,
    opId: `pg-op-${++serial}`,
    deviceId: device.deviceId,
    vaultEpoch: epoch,
    noteId,
    baseRevision,
    memory: {
      ...fixture.operation.memory,
      id: noteId,
      revision: localRevision,
      ...(deleted ? { deleted: true, markdown: "", facts: [] } : {}),
    },
  };
}
const headers = (device) => ({
  authorization: `Bearer ${device.token}`,
  "x-forwarded-proto": "https",
});
const serializedReceipts = new Map();
async function push(device, op, expected = 200, kind = "push") {
  const result = await app.inject({
    method: "POST",
    url: `/v1/sync/${kind}`,
    headers: headers(device),
    payload: op,
  });
  assert.equal(result.statusCode, expected, result.body);
  if (expected === 200) {
    assert.equal(validateSyncPushResult(result.json()), true);
    if (serializedReceipts.has(op.opId))
      assert.equal(result.body, serializedReceipts.get(op.opId));
    serializedReceipts.set(op.opId, result.body);
  }
  return result.json();
}
async function note(device, id, expected = 200, epoch = 0) {
  const result = await app.inject({
    url: `/v1/sync/note?${new URLSearchParams({ vaultEpoch: String(epoch), noteId: id })}`,
    headers: headers(device),
  });
  assert.equal(result.statusCode, expected, result.body);
  assert.equal(result.headers["cache-control"], "no-store");
  if (expected === 200)
    assert.equal(validateSyncNoteResult(result.json()), true);
  return result.json();
}
async function pull(
  device,
  after = "0",
  limit = 50,
  epoch = 0,
  expected = 200,
) {
  const result = await app.inject({
    url: `/v1/sync/pull?vaultEpoch=${epoch}&after=${after}&limit=${limit}`,
    headers: headers(device),
  });
  assert.equal(result.statusCode, expected, result.body);
  if (expected === 200)
    assert.equal(validateSyncPullResult(result.json()), true);
  return result.json();
}
function gate() {
  let started, resume;
  const reached = new Promise((resolve) => {
    started = resolve;
  });
  const wait = new Promise((resolve) => {
    resume = resolve;
  });
  return { started, reached, wait, resume };
}
async function pair(name) {
  const code = newSecret();
  await admin.query(
    "INSERT INTO hub.pairing_codes(code_digest, expires_at) VALUES ($1, clock_timestamp() + interval '4 minutes')",
    [secretDigest(code)],
  );
  return redeemPairingCode(runtime, code, name);
}
async function counts() {
  return (
    await admin.query(`SELECT (SELECT last_change_seq FROM hub.hub_state) AS seq,
    (SELECT count(*) FROM hub.notes) AS notes, (SELECT count(*) FROM hub.change_log) AS events,
    (SELECT count(*) FROM hub.receipts) AS receipts, (SELECT count(*) FROM hub.conflicts) AS conflicts`)
  ).rows[0];
}
const pass = (text) => process.stdout.write(`PASS ${text}\n`);

try {
  assert.deepEqual(await runMigrations(admin, migrations.slice(0, 2)), [
    "001",
    "002",
  ]);
  const history = (
    await admin.query(
      "SELECT version, checksum FROM hub.schema_migrations ORDER BY version",
    )
  ).rows;
  assert.deepEqual(await runMigrations(admin, migrations), ["003", "004"]);
  assert.deepEqual(await runMigrations(admin, migrations), []);
  assert.deepEqual(
    (
      await admin.query(
        "SELECT version, checksum FROM hub.schema_migrations WHERE version < '003' ORDER BY version",
      )
    ).rows,
    history,
  );
  await assert.rejects(runtime.query("CREATE TABLE hub.denied(id int)"), {
    code: "42501",
  });
  await assert.rejects(
    runtime.query("UPDATE hub.devices SET revoked_at=clock_timestamp()"),
    { code: "42501" },
  );
  pass(
    "001/002 upgrade through 004, unchanged checksums, repeat migrations; runtime DDL/revocation denied",
  );
  const a = await pair("Synthetic PostgreSQL A"),
    b = await pair("Synthetic PostgreSQL B");
  const original = operation(a, "pg-idempotent");
  const receipts = await Promise.all([push(a, original), push(a, original)]);
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(receipts[0].serverRevision, 1);
  assert.deepEqual(await counts(), {
    seq: "1",
    notes: "1",
    events: "1",
    receipts: "1",
    conflicts: "0",
  });
  assert.deepEqual(await push(a, original), receipts[0]);
  const reordered = Object.fromEntries(Object.entries(original).reverse());
  assert.deepEqual(await push(a, reordered), receipts[0]);
  assert.deepEqual(
    await push(
      a,
      { ...original, memory: { ...original.memory, revision: 8 } },
      403,
    ),
    { ok: false, code: "REJECTED" },
  );
  assert.deepEqual(await push(b, { ...original, deviceId: b.deviceId }, 403), {
    ok: false,
    code: "REJECTED",
  });
  await push(a, { ...original, deviceId: b.deviceId }, 403);
  pass(
    "concurrent replay/response loss: exactly one revision/event/receipt; changed payload and another device rejected",
  );

  const x = operation(a, original.noteId, 1),
    y = operation(b, original.noteId, 1);
  const concurrent = await Promise.all([
    app.inject({
      method: "POST",
      url: "/v1/sync/push",
      headers: headers(a),
      payload: x,
    }),
    app.inject({
      method: "POST",
      url: "/v1/sync/push",
      headers: headers(b),
      payload: y,
    }),
  ]);
  assert.deepEqual(concurrent.map((r) => r.statusCode).sort(), [200, 409]);
  const failedIndex = concurrent.findIndex((r) => r.statusCode === 409);
  const loser = failedIndex === 0 ? a : b,
    losingOp = failedIndex === 0 ? x : y;
  assert.deepEqual(
    await push(loser, losingOp, 409),
    concurrent[failedIndex].json(),
  );
  assert.equal((await counts()).conflicts, "1");
  const stale = operation(a, "pg-missing", 12);
  assert.equal((await push(a, stale, 409)).code, "STALE");
  assert.equal((await push(a, stale, 409)).code, "STALE");
  assert.equal((await counts()).conflicts, "1");
  pass(
    "same-baseline race yields one success/one replayable conflict; missing nonzero baseline is STALE without invalid FK",
  );

  const before = await counts();
  await admin.query(`CREATE FUNCTION hub.fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.op_id = 'pg-fail-receipt' THEN RAISE EXCEPTION 'SYNTHETIC_SQL_MUST_NOT_LOG'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail_receipt BEFORE INSERT ON hub.receipts FOR EACH ROW EXECUTE FUNCTION hub.fail_receipt()`);
  const rollbackOp = {
    ...operation(a, "pg-rollback"),
    opId: "pg-fail-receipt",
  };
  assert.deepEqual(await push(a, rollbackOp, 503), {
    ok: false,
    code: "STORAGE_FAILED",
  });
  assert.deepEqual(await counts(), before);
  await admin.query(
    "DROP TRIGGER fail_receipt ON hub.receipts; DROP FUNCTION hub.fail_receipt()",
  );
  await push(a, rollbackOp);
  pass(
    "receipt failure rolls back note, cursor, event and receipt; identical retry succeeds",
  );

  for (const expire of [false, true]) {
    const device = await pair(expire ? "Expiring" : "Revoking");
    const op = operation(device, expire ? "pg-expired" : "pg-revoked");
    const previous = await counts();
    beforeTransaction = async () => {
      if (expire)
        await admin.query(
          "UPDATE hub.device_credentials SET created_at=clock_timestamp()-interval '31 days', expires_at=clock_timestamp()-interval '2 days' WHERE device_id=$1",
          [device.deviceId],
        );
      else
        await admin.query(
          "UPDATE hub.devices SET revoked_at=clock_timestamp() WHERE device_id=$1",
          [device.deviceId],
        );
    };
    assert.deepEqual(await push(device, op, 401), {
      error: "Invalid credentials",
    });
    assert.deepEqual(await counts(), previous);
  }
  pass(
    "actual credential revocation/expiry after authentication and before write transaction rejects all writes",
  );

  const baseCursor = (await counts()).seq;
  const first = operation(a, "pg-order-a"),
    second = operation(b, "pg-order-b");
  const ga = gate(),
    gb = gate();
  gates.set(first.opId, ga);
  gates.set(second.opId, gb);
  const writingA = push(a, first);
  await ga.reached;
  const writingB = push(b, second);
  const beforeCommit = await pull(a, baseCursor);
  assert.equal(beforeCommit.nextCursor, baseCursor);
  ga.resume();
  const receiptA = await writingA;
  await gb.reached;
  const between = await pull(a, baseCursor, 1);
  assert.equal(between.nextCursor, receiptA.changeSeq);
  assert.equal(between.changes[0].noteId, first.noteId);
  gb.resume();
  const receiptB = await writingB;
  const after = await pull(a, between.nextCursor, 1);
  assert.equal(after.changes[0].noteId, second.noteId);
  assert.equal(after.nextCursor, receiptB.changeSeq);
  pass(
    "two real concurrent pushes with pulls before/between commits paginate without skipped committed changes",
  );

  const start = (await counts()).seq;
  const repeat = operation(a, "pg-repeat");
  await push(a, repeat);
  await push(a, operation(a, repeat.noteId, 1));
  await push(a, operation(a, repeat.noteId, 2));
  const page1 = await pull(a, start, 2);
  assert.equal(page1.changes.length, 1);
  assert.equal(page1.changes[0].memory.revision, 3);
  assert.equal(page1.nextCursor, String(BigInt(start) + 2n));
  assert.equal(page1.hasMore, true);
  const page2 = await pull(a, page1.nextCursor, 2);
  assert.equal(page2.changes[0].memory.revision, 3);
  assert.equal(page2.hasMore, false);
  const empty = await pull(a, page2.nextCursor, 1);
  assert.equal(empty.changes.length, 0);
  await pull(a, String(BigInt(empty.highWatermark) + 1n), 1, 0, 400);
  pass(
    "dedup advances raw event cursor; same note across pages returns current higher revision; empty/future cursors checked",
  );

  for (const deleted of [false, true]) {
    const oldCursor = (await counts()).seq;
    const op = operation(
      a,
      deleted ? "pg-snapshot-delete" : "pg-snapshot-update",
    );
    await push(a, op);
    const gs = gate();
    snapshotGate = gs;
    const reading = pull(a, oldCursor, 1);
    await gs.reached;
    await push(b, operation(b, op.noteId, 1, deleted));
    gs.resume();
    const snapshot = await reading;
    assert.equal(snapshot.changes[0].memory.revision, 1);
    assert.equal(snapshot.changes[0].memory.deleted, false);
    assert.equal(snapshot.highWatermark, String(BigInt(oldCursor) + 1n));
    const nextPage = await pull(a, snapshot.nextCursor);
    assert.equal(nextPage.changes[0].memory.revision, 2);
    assert.equal(nextPage.changes[0].memory.deleted, deleted);
    const received = new Map();
    for (const page of [nextPage, snapshot]) {
      for (const change of page.changes) {
        if (
          (received.get(change.noteId)?.revision ?? 0) < change.memory.revision
        )
          received.set(change.noteId, change.memory);
      }
    }
    assert.equal(received.get(op.noteId).revision, 2);
    assert.equal(received.get(op.noteId).deleted, deleted);
    const olderEvents = await pull(a, oldCursor, 1);
    assert.equal(olderEvents.changes[0].memory.revision, 2);
    if (deleted) {
      assert.equal(olderEvents.changes[0].memory.markdown, "");
      assert.deepEqual(olderEvents.changes[0].memory.facts, []);
    }
  }
  pass(
    "repeatable-read snapshot remains consistent during update/deletion; old events expose only current tombstone",
  );

  const deletion = operation(a, repeat.noteId, 3, true);
  const deletedReceipt = await push(a, deletion);
  assert.deepEqual(await push(a, deletion), deletedReceipt);
  assert.equal(
    (await push(b, operation(b, repeat.noteId, 4), 409)).code,
    "CONFLICT",
  );
  await push(a, operation(a, "pg-unpublished-delete", 0, true));
  await push(b, operation(b, "pg-unpublished-delete"), 409);
  pass(
    "delete replay, cleared values, first-version tombstone and resurrection rejection",
  );

  // Protocol client keeps local revisions and frozen intents separate from confirmed Hub versions.
  let confirmed = 0;
  let pending = operation(a, "pg-offline", confirmed, false, 3);
  const frozen = globalThis.structuredClone(pending);
  pending = operation(a, "pg-offline", confirmed, false, 4);
  const accepted = await push(a, frozen);
  confirmed = accepted.serverRevision;
  assert.notEqual(pending.opId, accepted.opId);
  const queue = [frozen, pending].filter(
    (op) =>
      op.opId !== accepted.opId ||
      op.memory.revision !== frozen.memory.revision,
  );
  assert.deepEqual(queue, [pending]);
  assert.deepEqual(await push(a, frozen), accepted);
  pending = { ...pending, baseRevision: confirmed };
  assert.equal((await push(a, pending)).serverRevision, 2);
  const offlineA = operation(a, "pg-offline", 2),
    offlineB = operation(b, "pg-offline", 2);
  await push(a, offlineA);
  await push(b, offlineB, 409);
  assert.equal(offlineB.memory.facts[0].value, "00123");
  await push(a, operation(a, "pg-offline", 3, true));
  await push(b, offlineB, 409);
  pass(
    "protocol offline simulation: coalesced edits, in-flight edit retention, response loss, conflict candidate retention and late stale client",
  );

  const clearedMirror = await note(a, repeat.noteId);
  assert.equal(clearedMirror.memory.revision, 4);
  assert.deepEqual(
    [clearedMirror.memory.markdown, clearedMirror.memory.facts],
    ["", []],
  );
  assert.deepEqual(await note(a, "missing", 404), {
    ok: false,
    code: "STALE",
    noteId: "missing",
    currentRevision: 0,
  });
  const beforeRestore = await counts();
  const restores = [
    operation(a, repeat.noteId, 4),
    operation(b, repeat.noteId, 4),
  ];
  const restored = await Promise.all(
    restores.map((op, i) =>
      app.inject({
        method: "POST",
        url: "/v1/sync/restore",
        headers: headers(i === 0 ? a : b),
        payload: op,
      }),
    ),
  );
  assert.deepEqual(restored.map((r) => r.statusCode).sort(), [200, 409]);
  for (const [i, result] of restored.entries()) {
    assert.deepEqual(
      await push(i === 0 ? a : b, restores[i], result.statusCode, "restore"),
      result.json(),
    );
    await push(i === 0 ? a : b, restores[i], 403);
  }
  assert.equal(
    (await counts()).events,
    String(BigInt(beforeRestore.events) + 1n),
  );
  assert.equal((await note(a, repeat.noteId)).memory.revision, 5);
  await push(a, operation(a, repeat.noteId, 5), 409, "restore");
  await push(a, operation(a, "missing", 1), 409, "restore");
  await push(a, operation(a, repeat.noteId, 5, true), 400, "restore");
  await push(a, operation(a, repeat.noteId, 0), 400, "restore");
  await push(a, { ...original, baseRevision: 1 }, 403, "restore");
  pass(
    "PB-026 current mirror/tombstone/missing, concurrent restore, replay and kind-separated receipts",
  );

  const clear = [
    "clear-vault",
    "--expected-epoch",
    "0",
    "--confirm-clear-vault",
  ];
  await assert.rejects(runAdmin(clear, runtime), /role/);
  await assert.rejects(
    runAdmin(
      ["clear-vault", "--expected-epoch", "1", "--confirm-clear-vault"],
      adminPool,
    ),
    /epoch/,
  );
  await admin.query(`CREATE FUNCTION hub.pb026_fail_clear() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'synthetic clear failure'; END; $$;
    CREATE TRIGGER pb026_fail_clear BEFORE DELETE ON hub.receipts FOR EACH STATEMENT
    EXECUTE FUNCTION hub.pb026_fail_clear()`);
  const beforeClear = await counts();
  await assert.rejects(runAdmin(clear, adminPool), /synthetic clear failure/);
  assert.deepEqual(await counts(), beforeClear);
  await admin.query(
    "DROP TRIGGER pb026_fail_clear ON hub.receipts; DROP FUNCTION hub.pb026_fail_clear()",
  );
  const restoreFirst = operation(a, "pg-unpublished-delete", 1);
  const readGate = gate();
  snapshotGate = readGate;
  const reading = note(b, restoreFirst.noteId);
  await readGate.reached;
  const beforeFailure = await counts();
  await admin.query(`CREATE FUNCTION hub.pb026_fail_receipt() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'synthetic restore receipt failure'; END; $$;
    CREATE TRIGGER pb026_fail_receipt BEFORE INSERT ON hub.receipts FOR EACH STATEMENT
    EXECUTE FUNCTION hub.pb026_fail_receipt()`);
  await push(a, restoreFirst, 503, "restore");
  assert.deepEqual(await counts(), beforeFailure);
  await admin.query(
    "DROP TRIGGER pb026_fail_receipt ON hub.receipts; DROP FUNCTION hub.pb026_fail_receipt()",
  );
  const held = gate();
  gates.set(restoreFirst.opId, held);
  const restoreWrite = push(a, restoreFirst, 200, "restore");
  await held.reached;
  const locked = gate();
  clearGate = locked;
  const clearRun = runAdmin(clear, {
    connect: async () => {
      const client = await adminPool.connect();
      return {
        release: client.release.bind(client),
        query: async (sql, values) => {
          const result = await client.query(sql, values);
          if (sql.includes("hub.hub_state WHERE singleton FOR UPDATE")) {
            locked.started();
            await locked.wait;
          }
          return result;
        },
      };
    },
  });
  held.resume();
  const stored = await restoreWrite;
  readGate.resume();
  assert.equal((await reading).memory.deleted, true);
  await locked.reached;
  const afterLock = [];
  for (const kind of ["push", "restore"]) {
    const arrived = gate();
    beforeTransaction = async () => arrived.started();
    afterLock.push(push(b, operation(b, repeat.noteId, 5), 409, kind));
    await arrived.reached;
  }
  locked.resume();
  const cleared = JSON.parse(await clearRun);
  clearGate = undefined;
  for (const result of await Promise.all(afterLock))
    assert.deepEqual(result, { ok: false, code: "STALE", vaultEpoch: 1 });
  assert.equal(cleared.vaultEpoch, 1);
  assert.equal(cleared.highWatermark, stored.changeSeq);
  assert.deepEqual(await counts(), {
    seq: stored.changeSeq,
    notes: "0",
    events: "0",
    receipts: "0",
    conflicts: "0",
  });
  assert.equal((await pull(a, "0", 50, 1)).nextCursor, stored.changeSeq);
  await note(a, repeat.noteId, 409);
  await push(a, restoreFirst, 409, "restore");
  assert.deepEqual(await push(a, original, 409), {
    ok: false,
    code: "STALE",
    vaultEpoch: 1,
  });
  assert.equal((await pull(a, "0", 20, 0, 409)).vaultEpoch, 1);
  assert.equal(frozen.vaultEpoch, 0);
  const fresh = await push(a, operation(a, "pg-new-intent", 0, false, 1, 1));
  await assert.rejects(runAdmin(clear, adminPool), /epoch/);
  assert.equal((await note(a, fresh.noteId, 200, 1)).memory.revision, 1);
  pass(
    "epoch reset under state lock rejects old push/pull and successful receipt replay; fresh intent works without relabeling old queue",
  );
} finally {
  for (const g of gates.values()) g.resume();
  snapshotGate?.resume();
  clearGate?.resume();
  await app.close();
  await admin.end();
  await adminPool.end();
}
