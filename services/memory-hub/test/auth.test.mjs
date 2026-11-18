import assert from "node:assert/strict";
import test from "node:test";
import process from "node:process";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub } from "../dist/app.js";
import { createAuthenticator, newSecret, secretDigest } from "../dist/auth.js";
import { issueCode, runAdmin } from "../dist/pairing-admin.js";

function fixture(t, options = { trustedProxyAddresses: ["127.0.0.1"] }) {
  const pool = new EventEmitter();
  const calls = [];
  let available = true;
  let revoked = false;
  let expiredToken = false;
  let expectedDigest;
  let released = 0;
  pool.query = async (sql, values = []) => {
    calls.push({ sql, values });
    if (sql.includes("JOIN hub.devices"))
      return {
        rows:
          revoked ||
          expiredToken ||
          (expectedDigest && values[0] !== expectedDigest)
            ? []
            : [{ device_id: "paired-device" }],
      };
    return { rows: [], rowCount: 1 };
  };
  const client = {
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      if (sql.startsWith("UPDATE hub.pairing_codes")) {
        const rowCount = available ? 1 : 0;
        available = false;
        return { rows: [], rowCount };
      }
      if (sql.startsWith("INSERT INTO hub.device_credentials"))
        return {
          rows: [{ expires_at: new Date("2026-12-17T00:00:00Z") }],
          rowCount: 1,
        };
      return { rows: [], rowCount: 1 };
    },
    release: () => released++,
  };
  pool.connect = async () => client;
  pool.end = async () => {};
  const app = createHub(pool, [], options);
  t.after(() => app.close());
  return {
    app,
    pool,
    calls,
    client,
    expectToken: (token) => {
      expectedDigest = secretDigest(token);
    },
    expireToken: () => {
      expiredToken = true;
    },
    revoke: () => {
      revoked = true;
    },
    expire: () => {
      available = false;
    },
    released: () => released,
  };
}
const pair = (code = newSecret(), extra = {}) => ({
  method: "POST",
  url: "/v1/pair",
  headers: { "x-forwarded-proto": "https" },
  payload: { code, displayName: "Synthetic device", ...extra },
});

test("readiness checks authentication tables and app exposes its shared authenticator", async (t) => {
  const f = fixture(t);
  await f.app.inject({ method: "GET", url: "/health" });
  assert(f.calls[0].sql.includes("to_regclass('hub.pairing_codes')"));
  assert(f.calls[0].sql.includes("to_regclass('hub.device_credentials')"));
  assert.equal(typeof f.app.authenticate, "function");
});

test("pairing atomically consumes code and stores only digests, response is no-store", async (t) => {
  const f = fixture(t);
  const code = newSecret();
  const response = await f.app.inject(pair(code));
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers["cache-control"], "no-store");
  const body = response.json();
  assert.match(body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(body.deviceId, /^[0-9a-f-]{36}$/);
  assert.equal(body.tokenExpiresAt, "2026-12-17T00:00:00.000Z");
  assert.equal(f.calls[0].sql, "BEGIN");
  assert.equal(f.calls.at(-1).sql, "COMMIT");
  assert.equal(f.calls[1].values[0], secretDigest(code));
  assert.equal(f.calls[3].values[1], secretDigest(body.token));
  assert(!JSON.stringify(f.calls).includes(body.token));
  assert(!JSON.stringify(f.calls).includes(code));
  assert.equal(f.released(), 1);
  assert.equal((await f.app.inject(pair(code))).statusCode, 401);
  assert.equal(f.calls.at(-1).sql, "ROLLBACK");
});

test("expired or unknown code produces the same generic rejection", async (t) => {
  const f = fixture(t);
  f.expire();
  const response = await f.app.inject(pair());
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.json(), { error: "Invalid pairing code" });
  assert.equal(
    f.calls.filter((call) => call.sql.startsWith("INSERT")).length,
    0,
  );
});

test("device insert failure rolls back consumption and hides database errors", async (t) => {
  const f = fixture(t);
  const original = f.client.query;
  f.client.query = async (sql, values) => {
    if (sql.startsWith("INSERT")) throw new Error("PRIVATE_DATABASE_CANARY");
    return original(sql, values);
  };
  const response = await f.app.inject(pair());
  assert.equal(response.statusCode, 503);
  assert(!response.body.includes("PRIVATE_DATABASE_CANARY"));
  assert.equal(f.calls.at(-1).sql, "ROLLBACK");
  assert.equal(f.released(), 1);
});

test("HTTP and spoofed forwarded protocol fail closed before any database call", async (t) => {
  const f = fixture(t, {});
  for (const headers of [{}, { "x-forwarded-proto": "https" }])
    assert.equal((await f.app.inject({ ...pair(), headers })).statusCode, 403);
  assert.equal(f.calls.length, 0);
});

test("only exact proxy socket addresses with a single HTTPS declaration are trusted", async (t) => {
  const f = fixture(t);
  for (const headers of [
    { "x-forwarded-proto": "https,http" },
    { "x-forwarded-proto": "http" },
    { "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "https" },
  ]) {
    const response = await f.app.inject({
      ...pair(),
      headers,
      remoteAddress: "198.51.100.2",
    });
    assert.equal(response.statusCode, 403);
  }
  assert.equal(f.calls.length, 0);
  assert.throws(() =>
    createAuthenticator(f.pool, { trustedProxyAddresses: ["*"] }),
  );
});

test("strict JSON schema rejects extra fields, controls, wrong types and oversized bodies", async (t) => {
  const f = fixture(t);
  for (const extra of [
    { secret: "PRIVATE_CANARY" },
    { displayName: 7 },
    { displayName: "\nprivate" },
    { displayName: " " },
    { code: "short" },
  ]) {
    const response = await f.app.inject(pair(undefined, extra));
    assert.equal(response.statusCode, 400);
    assert(!response.body.includes("PRIVATE_CANARY"));
  }
  assert.equal(
    (await f.app.inject(pair(undefined, { displayName: "x".repeat(2000) })))
      .statusCode,
    413,
  );
  assert.equal(f.calls.length, 0);
});

test("pairing rate limit precedes DB access and does not trust spoofed client IPs", async (t) => {
  const f = fixture(t);
  f.expire();
  for (let n = 0; n < 10; n++) {
    const request = pair();
    request.headers["x-forwarded-for"] = `192.0.2.${n}`;
    assert.equal((await f.app.inject(request)).statusCode, 401);
  }
  const count = f.calls.length;
  assert.equal((await f.app.inject(pair())).statusCode, 429);
  assert.equal(f.calls.length, count);
});

test("authentication derives device identity, checks revocation on every request and does not echo token", async (t) => {
  const f = fixture(t);
  const token = newSecret();
  f.expectToken(token);
  const request = {
    method: "GET",
    url: "/v1/device",
    headers: { "x-forwarded-proto": "https", authorization: `Bearer ${token}` },
  };
  const first = await f.app.inject(request);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json(), { deviceId: "paired-device" });
  assert(!JSON.stringify(f.calls).includes(token));
  assert.equal(
    (
      await f.app.inject({
        ...request,
        headers: { ...request.headers, authorization: `Bearer ${newSecret()}` },
      })
    ).statusCode,
    401,
  );
  f.revoke();
  assert.equal((await f.app.inject(request)).statusCode, 401);
  assert.equal(f.calls.length, 3);
  for (const authorization of [
    "",
    "Bearer wrong",
    `Basic ${token}`,
    `Bearer ${token}, Bearer ${token}`,
  ]) {
    const response = await f.app.inject({
      ...request,
      headers: { ...request.headers, authorization },
    });
    assert.equal(response.statusCode, 401);
    assert(!response.body.includes(token));
  }
});

test("CLI code output is exclusive, private on POSIX, and SQL never includes plaintext code", async (t) => {
  const f = fixture(t);
  const directory = await mkdtemp(join(tmpdir(), "pb022-admin-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, "code.json");
  const result = await runAdmin(["issue-code", target], f.pool);
  const stored = JSON.parse(await readFile(target, "utf8"));
  assert.match(stored.code, /^[A-Za-z0-9_-]{43}$/);
  assert(!result.includes(stored.code));
  assert(!JSON.stringify(f.calls).includes(stored.code));
  if (process.platform !== "win32")
    assert.equal((await stat(target)).mode & 0o777, 0o600);
  await assert.rejects(issueCode(f.pool, target), { code: "EEXIST" });
  assert.equal(JSON.parse(await readFile(target, "utf8")).code, stored.code);
});

test("failed administrative transaction removes the secret output file", async (t) => {
  const f = fixture(t);
  const directory = await mkdtemp(join(tmpdir(), "pb022-admin-fail-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, "code.json");
  const original = f.client.query;
  f.client.query = async (sql, values) => {
    if (sql === "COMMIT") throw new Error("synthetic commit failure");
    return original(sql, values);
  };
  await assert.rejects(issueCode(f.pool, target));
  await assert.rejects(readFile(target), { code: "ENOENT" });
});

test("admin list excludes credential columns and revoke is idempotent parameterized SQL", async (t) => {
  const f = fixture(t);
  await runAdmin(["list"], f.pool);
  assert(!f.calls[0].sql.includes("token"));
  await runAdmin(["revoke", "device-123"], f.pool);
  assert.deepEqual(f.calls[1].values, ["device-123"]);
  assert(f.calls[1].sql.includes("COALESCE"));
  await assert.rejects(runAdmin(["revoke", "'; DROP TABLE devices"], f.pool));
});

test("expired device token is rejected by the per-request database predicate", async (t) => {
  const f = fixture(t);
  f.expireToken();
  const response = await f.app.inject({
    method: "GET",
    url: "/v1/device",
    headers: {
      "x-forwarded-proto": "https",
      authorization: `Bearer ${newSecret()}`,
    },
  });
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.json(), { error: "Invalid credentials" });
  assert(f.calls[0].sql.includes("c.expires_at > clock_timestamp()"));
});

test("rollback failure still discards broken connection and removes secret file", async (t) => {
  const f = fixture(t);
  const directory = await mkdtemp(join(tmpdir(), "pb022-rollback-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, "code.json");
  const original = f.client.query;
  let discarded = false;
  f.client.release = (broken) => {
    discarded = broken;
  };
  f.client.query = async (sql, values) => {
    if (sql === "COMMIT" || sql === "ROLLBACK")
      throw new Error("synthetic disconnect");
    return original(sql, values);
  };
  await assert.rejects(issueCode(f.pool, target));
  assert.equal(discarded, true);
  await assert.rejects(readFile(target), { code: "ENOENT" });
});
