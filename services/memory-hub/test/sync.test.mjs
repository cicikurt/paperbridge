import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { EventEmitter } from "node:events";
import { URL } from "node:url";
import { createHub } from "../dist/app.js";
import { operationDigest } from "../dist/sync.js";
import { newSecret } from "../dist/auth.js";
import {
  validateSyncOperation,
  parseSyncPullQuery,
  validateSyncPushResult,
  validateSyncPullResult,
} from "@paperbridge/contracts/runtime";

const fixture = JSON.parse(
  await readFile(
    new URL("../../../packages/test-fixtures/sync.json", import.meta.url),
  ),
);
const operation = fixture.operation;
const clone = (value) => globalThis.structuredClone(value);

test("shared sync fixture preserves strings, local/Hub versions and bigint cursors", () => {
  assert.equal(validateSyncOperation(operation), true);
  assert.equal(validateSyncPushResult(fixture.push), true);
  assert.equal(validateSyncPullResult(fixture.pull), true);
  assert.equal(operation.memory.revision, 7);
  assert.equal(fixture.push.serverRevision, 1);
  assert.equal(fixture.pull.nextCursor, "9007199254740993");
  assert.equal(operation.memory.facts[0].value, "00123");
  const reversed = JSON.parse(JSON.stringify(operation), (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).reverse())
      : value,
  );
  assert.equal(operationDigest(reversed), operationDigest(operation));
  for (const patch of [
    { deviceId: "other" },
    { vaultEpoch: 1 },
    { baseRevision: 1 },
    { memory: { ...operation.memory, revision: 8 } },
    {
      memory: {
        ...operation.memory,
        markdown: operation.memory.markdown + " ",
      },
    },
  ]) {
    assert.notEqual(
      operationDigest({ ...operation, ...patch }),
      operationDigest(operation),
    );
  }
});

test("strict sync boundary rejects wrong types, extra fields, unsafe integers and inconsistent facts", () => {
  const invalid = [
    null,
    { ...operation, extra: true },
    { ...operation, vaultEpoch: "0" },
    { ...operation, baseRevision: 2 ** 53 },
    { ...operation, noteId: "other" },
  ];
  for (const change of [
    (m) => {
      m.facts.push(clone(m.facts[0]));
    },
    (m) => {
      m.facts[0].value = "changed";
    },
    (m) => {
      m.facts[0].source.revision = 2 ** 53;
    },
    (m) => {
      m.deleted = true;
    },
    (m) => {
      m.markdown = "bad JSON";
    },
    (m) => {
      m.updatedAt = "\u0000";
    },
    (m) => {
      m.updatedAt = "\ud800";
    },
  ]) {
    const next = clone(operation);
    change(next.memory);
    invalid.push(next);
  }
  for (const next of invalid) assert.equal(validateSyncOperation(next), false);
  const before = JSON.stringify(operation);
  validateSyncOperation(operation);
  assert.equal(JSON.stringify(operation), before);
});

test("pull query rejects duplicates, coercion, unknown parameters and bigint overflow", () => {
  assert.deepEqual(parseSyncPullQuery("vaultEpoch=0"), {
    vaultEpoch: 0,
    after: "0",
    limit: 20,
  });
  assert.equal(
    parseSyncPullQuery("vaultEpoch=0&after=9007199254740993&limit=50").after,
    "9007199254740993",
  );
  for (const query of [
    "",
    "vaultEpoch=00",
    "vaultEpoch=0&limit=0",
    "vaultEpoch=0&limit=51",
    "vaultEpoch=0&after=-1",
    "vaultEpoch=0&after=9223372036854775808",
    "vaultEpoch=0&vaultEpoch=0",
    "vaultEpoch=0&extra=1",
    "vaultEpoch=0&limit=1e1",
  ])
    assert.equal(parseSyncPullQuery(query), undefined);
});

test("real HTTP routes preserve auth errors and bound/validate sync requests", async (t) => {
  const pool = new EventEmitter();
  pool.query = async () => ({ rows: [{ device_id: operation.deviceId }] });
  pool.end = async () => {};
  pool.connect = async () => {
    throw new Error("PRIVATE_SQL_DETAIL");
  };
  const app = createHub(pool, [], { trustedProxyAddresses: ["127.0.0.1"] });
  t.after(() => app.close());
  const headers = {
    "x-forwarded-proto": "https",
    authorization: `Bearer ${newSecret()}`,
  };
  async function post(payload, expected, code) {
    const response = await app.inject({
      method: "POST",
      url: "/v1/sync/push",
      headers,
      payload,
    });
    assert.equal(response.statusCode, expected);
    assert.deepEqual(response.json(), { ok: false, code });
    assert.equal(response.headers["cache-control"], "no-store");
  }
  await post({ ...operation, extra: true }, 400, "INVALID_INPUT");
  await post({ ...operation, deviceId: "other" }, 403, "REJECTED");
  await post(operation, 503, "STORAGE_FAILED");
  await post(
    { ...operation, padding: "x".repeat(1024 * 1024) },
    413,
    "INVALID_INPUT",
  );
  const malformed = await app.inject({
    method: "POST",
    url: "/v1/sync/push",
    headers: { ...headers, "content-type": "application/json" },
    payload: "{",
  });
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.json().code, "INVALID_INPUT");
  const noAuth = await app.inject({
    url: "/v1/sync/pull?vaultEpoch=0",
    headers: { "x-forwarded-proto": "https" },
  });
  assert.equal(noAuth.statusCode, 401);
  assert.deepEqual(noAuth.json(), { error: "Invalid credentials" });
  const insecure = await app.inject({
    url: "/v1/sync/pull?vaultEpoch=0",
    headers: { authorization: headers.authorization },
  });
  assert.equal(insecure.statusCode, 403);
  for (let i = 0; i < 120; i++) {
    const response = await app.inject({
      url: i % 2 ? "/v1/device" : "/v1/sync/pull?vaultEpoch=bad",
      headers,
    });
    if (response.statusCode === 429) return;
  }
  assert.fail("Device and sync routes must share the authentication limiter");
});
