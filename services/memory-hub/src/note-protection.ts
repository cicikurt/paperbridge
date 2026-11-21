import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Client } from "pg";
import type { Memory } from "@paperbridge/contracts/runtime";

type Body = Pick<Memory, "markdown" | "facts">;
const verifierContext = "paperbridge-hub-key/1";

export class NoteProtection {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32) throw new Error("Invalid note protection key");
  }

  private encrypt(context: string, data: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(context));
    const ciphertext = Buffer.concat([
      cipher.update(data, "utf8"),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
      "base64url",
    );
  }

  private decrypt(context: string, data: string) {
    const bytes = Buffer.from(data, "base64url");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      bytes.subarray(0, 12),
    );
    cipher.setAAD(Buffer.from(context));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([
      cipher.update(bytes.subarray(28)),
      cipher.final(),
    ]).toString("utf8");
  }

  seal(id: string, revision: string, body: Body) {
    return this.encrypt(
      JSON.stringify([1, id, revision]),
      JSON.stringify({ markdown: body.markdown, facts: body.facts }),
    );
  }

  open(id: string, revision: string, data: string): Body {
    return JSON.parse(this.decrypt(JSON.stringify([1, id, revision]), data));
  }

  createVerifier() {
    return this.encrypt(verifierContext, verifierContext);
  }

  receiptDigest(digest: string) {
    return createHmac("sha256", this.key)
      .update("paperbridge-hub-receipt/1\0")
      .update(digest)
      .digest("hex");
  }

  checkVerifier(data: string) {
    if (this.decrypt(verifierContext, data) !== verifierContext)
      throw new Error("Invalid note protection verifier");
  }
}

export async function readNoteProtection() {
  const file = process.env.PB_HUB_DATA_KEY_FILE;
  if (!file) return undefined;
  const key = (await readFile(file, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw new Error("Invalid Hub data key file");
  return new NoteProtection(Buffer.from(key, "hex"));
}

export async function verifyNoteProtection(
  client: Pick<Client, "query">,
  protection?: NoteProtection,
) {
  const {
    rows: [state],
  } = await client.query<{ verifier: string }>(
    "SELECT verifier FROM hub.note_protection",
  );
  if (Boolean(state) !== Boolean(protection))
    throw new Error("Hub data protection must match this database");
  if (protection && state) protection.checkVerifier(state.verifier);
}

export async function enableNoteProtection(
  client: Client,
  protection: NoteProtection,
) {
  await client.query("BEGIN");
  try {
    await client.query(
      "LOCK TABLE hub.note_protection, hub.notes IN ACCESS EXCLUSIVE MODE",
    );
    const {
      rows: [state],
    } = await client.query<{ verifier: string }>(
      "SELECT verifier FROM hub.note_protection",
    );
    if (state) protection.checkVerifier(state.verifier);
    else {
      const { rows } = await client.query<
        Body & { note_id: string; revision: string }
      >(
        "SELECT note_id, revision, markdown, facts FROM hub.notes WHERE NOT deleted",
      );
      for (const row of rows) {
        const sealed = protection.seal(row.note_id, row.revision, row);
        const opened = protection.open(row.note_id, row.revision, sealed);
        if (
          opened.markdown !== row.markdown ||
          JSON.stringify(opened.facts) !== JSON.stringify(row.facts)
        )
          throw new Error("Could not verify sealed note");
        await client.query(
          "UPDATE hub.notes SET sealed_body = $2, markdown = '', facts = '[]'::jsonb WHERE note_id = $1",
          [row.note_id, sealed],
        );
      }
      const receipts = await client.query<{
        op_id: string;
        request_digest: string;
      }>("SELECT op_id, request_digest FROM hub.receipts FOR UPDATE");
      for (const receipt of receipts.rows)
        await client.query(
          "UPDATE hub.receipts SET request_digest = $2 WHERE op_id = $1",
          [receipt.op_id, protection.receiptDigest(receipt.request_digest)],
        );
      await client.query(
        "ALTER TABLE hub.notes ADD CONSTRAINT require_sealed_body CHECK (deleted OR sealed_body IS NOT NULL)",
      );
      await client.query(
        "INSERT INTO hub.note_protection(verifier) VALUES ($1)",
        [protection.createVerifier()],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
