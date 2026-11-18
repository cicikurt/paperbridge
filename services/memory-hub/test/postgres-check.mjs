import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import pg from "pg";
import { databaseConfig } from "./dist/db.js";
import { readMigrations } from "./dist/migrations.js";

const { memory } = JSON.parse(
  await readFile(new URL("./fixture.json", import.meta.url), "utf8"),
);
const client = new pg.Client(await databaseConfig());
await client.connect();

const device = "pb021-synthetic-device";
const op = "pb021-synthetic-op";
const marker = "PB021_SYNTHETIC_BODY_MUST_NOT_LOG";
const insertNote = `
  INSERT INTO hub.notes (note_id, revision, deleted, markdown, facts, updated_by)
  VALUES ($1, $2, $3, $4, $5, $6)
`;
const readNote = async () => {
  const { rows } = await client.query(
    "SELECT revision, deleted, markdown, facts, updated_by FROM hub.notes WHERE note_id = $1",
    [memory.id],
  );
  assert.deepEqual(rows, [
    {
      revision: String(memory.revision),
      deleted: memory.deleted,
      markdown: memory.markdown,
      facts: memory.facts,
      updated_by: device,
    },
  ]);
};
const readHistory = async () => {
  const { rows } = await client.query(
    "SELECT version, checksum FROM hub.schema_migrations ORDER BY version",
  );
  const expected = (await readMigrations()).map(({ version, checksum }) => ({
    version,
    checksum,
  }));
  assert.deepEqual(rows, expected);
};

try {
  await readHistory();
  if (process.argv[2] === "roles") {
    await assert.rejects(
      client.query("CREATE TABLE hub.permission_test (id int)"),
      { code: "42501" },
    );
    await assert.rejects(client.query("SELECT note_id FROM hub.notes"), {
      code: "42501",
    });
    await assert.rejects(
      client.query(
        "INSERT INTO hub.pairing_codes(code_digest, expires_at) VALUES ($1, clock_timestamp() + interval '1 minute')",
        ["a".repeat(64)],
      ),
      { code: "42501" },
    );
    await assert.rejects(
      client.query(
        "UPDATE hub.devices SET revoked_at = clock_timestamp() WHERE device_id = $1",
        [device],
      ),
      { code: "42501" },
    );
    process.stdout.write(
      "Runtime role can read migration history; CREATE, note reads, pairing-code minting and device revocation denied.\n",
    );
  } else if (process.argv[2] === "verify") {
    await readNote();
    process.stdout.write(
      "Migration history and full synthetic note survived.\n",
    );
  } else {
    assert.equal(process.argv[2], "seed");
    const state = await client.query(
      "SELECT vault_epoch, last_change_seq FROM hub.hub_state",
    );
    assert.deepEqual(state.rows, [{ vault_epoch: "0", last_change_seq: "0" }]);
    await assert.rejects(
      client.query("INSERT INTO hub.hub_state DEFAULT VALUES"),
      { code: "23505" },
    );
    await client.query(
      "INSERT INTO hub.devices (device_id, display_name) VALUES ($1, $2)",
      [device, "Fictional device"],
    );
    const found = await client.query(
      "SELECT device_id FROM hub.devices WHERE device_id = $1",
      [device],
    );
    assert.deepEqual(found.rows, [{ device_id: device }]);

    const values = [
      memory.id,
      memory.revision,
      memory.deleted,
      memory.markdown,
      JSON.stringify(memory.facts),
      device,
    ];
    await client.query(insertNote, values);
    await readNote();
    await assert.rejects(
      client.query(insertNote, ["bad-device", 1, false, "", "[]", "missing"]),
      { code: "23503" },
    );
    await assert.rejects(
      client.query(insertNote, ["bad-version", 0, false, "", "[]", device]),
      { code: "23514" },
    );
    await assert.rejects(
      client.query(insertNote, ["bad-facts", 1, false, "", "{}", device]),
      { code: "23514" },
    );
    await assert.rejects(
      client.query(insertNote, ["bad-deletion", 1, true, marker, "[]", device]),
      { code: "23514" },
    );
    await assert.rejects(
      client.query(insertNote, [
        "bad-deletion-facts",
        1,
        true,
        "",
        values[4],
        device,
      ]),
      { code: "23514" },
    );
    assert.equal(
      (await client.query(insertNote, ["tombstone", 1, true, "", "[]", device]))
        .rowCount,
      1,
    );

    const receipt = `
      INSERT INTO hub.receipts (op_id, device_id, vault_epoch, request_digest, result)
      VALUES ($1, $2, $3, $4, $5)
    `;
    await client.query(receipt, [
      op,
      device,
      0,
      "fictional-digest",
      { status: "conflict" },
    ]);
    await assert.rejects(
      client.query(receipt, [
        op,
        device,
        0,
        "other-digest",
        { status: "conflict" },
      ]),
      { code: "23505" },
    );
    const event = `
      INSERT INTO hub.change_log (change_seq, vault_epoch, note_id, note_revision, change_type)
      VALUES ($1, $2, $3, $4, $5)
    `;
    await client.query(event, [1, 0, memory.id, 1, "upsert"]);
    await client.query(event, [2, 0, "tombstone", 1, "delete"]);
    await client.query(event, [3, 1, memory.id, 1, "upsert"]);
    await assert.rejects(client.query(event, [4, 0, memory.id, 1, "upsert"]), {
      code: "23505",
    });
    const page = await client.query(
      `
      SELECT change_seq FROM hub.change_log
      WHERE vault_epoch = $1 AND change_seq > $2 ORDER BY change_seq LIMIT $3
    `,
      [0, 1, 10],
    );
    assert.deepEqual(page.rows, [{ change_seq: "2" }]);

    const conflict = `
      INSERT INTO hub.conflicts (op_id, device_id, vault_epoch, note_id, base_revision, current_revision)
      VALUES ($1, $2, $3, $4, $5, $6)
    `;
    const conflictValues = [op, device, 0, memory.id, 0, 1];
    await client.query(conflict, conflictValues);
    await assert.rejects(client.query(conflict, conflictValues), {
      code: "23505",
    });
    const open =
      "SELECT op_id FROM hub.conflicts WHERE note_id = $1 AND resolved_at IS NULL";
    assert.deepEqual((await client.query(open, [memory.id])).rows, [
      { op_id: op },
    ]);
    await client.query(
      "UPDATE hub.conflicts SET resolved_at = now() WHERE op_id = $1",
      [op],
    );
    assert.equal((await client.query(open, [memory.id])).rowCount, 0);

    const { rows: indexes } = await client.query(
      `
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = $1 AND indexname = ANY($2::text[])
    `,
      ["hub", ["change_log_epoch_seq_idx", "conflicts_open_note_idx"]],
    );
    assert.equal(indexes.length, 2);
    assert.ok(
      indexes.some(({ indexdef }) =>
        indexdef.endsWith("(vault_epoch, change_seq)"),
      ),
    );
    assert.ok(
      indexes.some(({ indexdef }) =>
        indexdef.endsWith("(note_id) WHERE (resolved_at IS NULL)"),
      ),
    );
    process.stdout.write(
      "Schema constraints, round trip, indexed access patterns and migration history passed.\n",
    );
  }
} finally {
  await client.end();
}
