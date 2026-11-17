import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createHub } from "../dist/app.js";
import { readMigrations } from "../dist/migrations.js";

test("health reports current migrations and hides database failures", async (t) => {
  const migrations = await readMigrations();
  const pool = new EventEmitter();
  let rows = migrations.map(({ version, checksum }) => ({ version, checksum }));
  let ended = false;
  pool.query = async () => ({ rows });
  pool.end = async () => {
    ended = true;
  };
  const app = createHub(pool, migrations);
  t.after(() => app.close());
  async function expectHealth(status, ok) {
    const response = await app.inject({ method: "GET", url: "/health" });
    assert.equal(response.statusCode, status);
    assert.deepEqual(response.json(), { ok });
  }

  await expectHealth(200, true);
  rows = [{ version: migrations[0].version, checksum: "wrong" }];
  await expectHealth(503, false);
  rows = [];
  await expectHealth(503, false);
  pool.query = async () => {
    throw new Error("FICTIONAL_SQL_DETAIL");
  };
  await expectHealth(503, false);
  await app.close();
  assert.equal(ended, true);
});
