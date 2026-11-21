import type { DBCore, Dexie, Middleware } from "dexie";
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, hexToBytes, managedNonce } from "@noble/ciphers/utils.js";
import {
  canonicalJson,
  validateMemory,
  type Memory,
} from "@paperbridge/contracts";

const encode = new TextEncoder();
const decode = new TextDecoder("utf-8", { fatal: true });
const dataCipher = managedNonce(gcm);
const kw = { name: "AES-KW" } as const;
export const vaultTable = "vaultSettings";
export const vaultLocked = "Unlock protected storage to continue.";
export const protectedBuild = import.meta.env.MODE === "pb042";
export const maxBackupBytes = 24 * 1024 * 1024;
const backupFormat = "paperbridge-encrypted-notes-v1";

export type VaultHeader = {
  id: "key";
  version: 1;
  salt: Uint8Array<ArrayBuffer>;
  passphraseKey: ArrayBuffer;
  recoveryKey: ArrayBuffer;
};

async function passphraseKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
) {
  const material = await crypto.subtle.importKey(
    "raw",
    encode.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
    material,
    { ...kw, length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

function recoveryKey(code: string) {
  if (!/^[a-f0-9]{64}$/i.test(code)) throw new Error("Invalid recovery code.");
  return crypto.subtle.importKey("raw", hexToBytes(code), kw, false, [
    "wrapKey",
    "unwrapKey",
  ]);
}

export async function createHeader(
  passphrase: string,
  dataKey: Uint8Array<ArrayBuffer>,
) {
  if (passphrase.length < 16 || passphrase.length > 200)
    throw new Error("Use a passphrase between 16 and 200 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const code = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const key = await crypto.subtle.importKey("raw", dataKey, "AES-GCM", true, [
    "encrypt",
  ]);
  const [user, recovery] = await Promise.all([
    passphraseKey(passphrase, salt),
    recoveryKey(code),
  ]);
  const [passphraseKeyBytes, recoveryKeyBytes] = await Promise.all([
    crypto.subtle.wrapKey("raw", key, user, kw),
    crypto.subtle.wrapKey("raw", key, recovery, kw),
  ]);
  const header: VaultHeader = {
    id: "key",
    version: 1,
    salt,
    passphraseKey: passphraseKeyBytes,
    recoveryKey: recoveryKeyBytes,
  };
  return { header, code };
}

export async function unwrapHeader(
  header: VaultHeader,
  secret: string,
  recovery = false,
) {
  if (
    header.version !== 1 ||
    header.salt?.length !== 16 ||
    header.passphraseKey?.byteLength !== 40 ||
    header.recoveryKey?.byteLength !== 40
  )
    throw new Error(
      "Unsupported protected storage. Preserve the profile for recovery.",
    );
  try {
    const key = await (recovery
      ? recoveryKey(secret.trim())
      : passphraseKey(secret, header.salt));
    return await unwrap(
      recovery ? header.recoveryKey : header.passphraseKey,
      key,
    );
  } catch {
    throw new Error(
      "The passphrase or recovery code could not unlock this data.",
    );
  }
}

async function unwrap(wrapped: BufferSource, key: CryptoKey) {
  const dataKey = await crypto.subtle.unwrapKey(
    "raw",
    wrapped,
    key,
    kw,
    "AES-GCM",
    true,
    ["encrypt"],
  );
  return new Uint8Array(await crypto.subtle.exportKey("raw", dataKey));
}

async function fingerprint(
  material: Uint8Array<ArrayBuffer>,
  payload: Uint8Array<ArrayBuffer>,
) {
  const key = await crypto.subtle.importKey("raw", material, "HKDF", false, [
    "deriveKey",
  ]);
  const check = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encode.encode(backupFormat),
      info: encode.encode("checkpoint"),
    },
    key,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
  return bytesToHex(
    new Uint8Array(await crypto.subtle.sign("HMAC", check, payload)),
  );
}

export async function reviewBackup(
  file: string,
  code: string,
  current: string,
): Promise<Memory[]> {
  if (file.length > maxBackupBytes || !/^[0-9a-f]{64}$/.test(current))
    throw new Error(
      "A supported backup and a current checkpoint from the source profile are required.",
    );
  let key: Uint8Array<ArrayBuffer> | undefined;
  try {
    const archive = JSON.parse(file);
    if (
      archive.format !== backupFormat ||
      !/^[0-9a-f]{80}$/.test(archive.recoveryKey) ||
      typeof archive.sealed !== "string"
    )
      throw new Error("Invalid backup");
    key = await unwrap(
      hexToBytes(archive.recoveryKey),
      await recoveryKey(code.trim()),
    );
    const payload = new Uint8Array(
      dataCipher(key, encode.encode(backupFormat)).decrypt(
        hexToBytes(archive.sealed),
      ),
    );
    if ((await fingerprint(key, payload)) !== current)
      throw new Error("Checkpoint changed");
    const notes = JSON.parse(decode.decode(payload)) as Memory[];
    if (
      !Array.isArray(notes) ||
      notes.some((note) => !validateMemory(note)) ||
      new Set(notes.map((note) => note.id)).size !== notes.length
    )
      throw new Error("Invalid backup");
    return notes;
  } catch {
    throw new Error(
      "Backup stayed isolated. Check its recovery code, integrity and current source checkpoint.",
    );
  } finally {
    key?.fill(0);
  }
}

type StoredRow = Record<string, unknown>;

/** The store's IDB keys remain indexable. All values and index bindings are authenticated. */
export class ProtectedStorage {
  private key?: Uint8Array<ArrayBuffer>;
  private migrating = false;

  get unlocked() {
    return this.key !== undefined;
  }

  private headers(db: Dexie) {
    return db.table<VaultHeader, string>(vaultTable);
  }

  async status(db: Dexie) {
    return {
      configured: Boolean(await this.headers(db).get("key")),
      unlocked: this.unlocked,
    };
  }

  async setup(db: Dexie, passphrase: string) {
    if (this.unlocked) throw new Error("Protected storage is already open.");
    const key = crypto.getRandomValues(new Uint8Array(32));
    const { header, code } = await createHeader(passphrase, key);
    this.key = key;
    this.migrating = true;
    try {
      await db.transaction("rw", db.tables, async () => {
        const headers = this.headers(db);
        if (await headers.get("key"))
          throw new Error("Protected storage is already configured.");
        for (const table of db.tables) {
          if (table.name === vaultTable) continue;
          const before = await table.toArray();
          await table.bulkPut(before);
          if (JSON.stringify(await table.toArray()) !== JSON.stringify(before))
            throw new Error("Protected storage verification failed.");
        }
        await headers.add(header);
      });
      return code;
    } catch (cause) {
      this.lock();
      throw new Error(
        "Could not protect this profile. Existing data is preserved. Retry before using this profile.",
        { cause },
      );
    } finally {
      this.migrating = false;
    }
  }

  async unlock(db: Dexie, secret: string, recovery: boolean) {
    if (this.unlocked) return;
    const header = await this.headers(db).get("key");
    if (!header) throw new Error("Set up protected storage first.");
    this.key = await unwrapHeader(header, secret, recovery);
  }

  async backup(db: Dexie, notes: Memory[], checkpointOnly: boolean) {
    const key = this.requireKey();
    const payload = encode.encode(canonicalJson(notes));
    if (checkpointOnly) return fingerprint(key, payload);
    if (payload.length * 2 + 256 > maxBackupBytes)
      throw new Error("This backup exceeds the supported size.");
    const header = await this.headers(db).get("key");
    if (!header) throw new Error("Protected storage is unavailable.");
    return JSON.stringify({
      format: backupFormat,
      recoveryKey: bytesToHex(new Uint8Array(header.recoveryKey)),
      sealed: bytesToHex(
        dataCipher(key, encode.encode(backupFormat)).encrypt(payload),
      ),
    });
  }

  lock() {
    this.key?.fill(0);
    this.key = undefined;
  }

  requireKey() {
    if (!this.key) throw new Error(vaultLocked);
    return this.key;
  }

  middleware(): Middleware<DBCore> {
    return {
      stack: "dbcore",
      name: "paperbridge-protected-storage",
      create: (core) => ({
        ...core,
        table: (name) => {
          const table = core.table(name);
          if (name === vaultTable) return table;
          const paths = [
            ...new Set(
              [table.schema.primaryKey, ...table.schema.indexes].flatMap(
                (index) => index.keyPath ?? [],
              ),
            ),
          ].sort();
          const indexes = (row: StoredRow) =>
            Object.fromEntries(paths.map((path) => [path, row[path]]));
          const aad = (row: StoredRow) =>
            encode.encode(JSON.stringify([1, name, indexes(row)]));
          const seal = (row: StoredRow) => ({
            ...indexes(row),
            sealed: dataCipher(this.requireKey(), aad(row)).encrypt(
              encode.encode(JSON.stringify(row)),
            ),
          });
          const open = (row: StoredRow | undefined) => {
            const key = this.requireKey();
            if (row === undefined || (this.migrating && !("sealed" in row)))
              return row;
            if (!ArrayBuffer.isView(row.sealed))
              throw new Error("Invalid protected record.");
            const sealed = new Uint8Array(
              row.sealed.buffer,
              row.sealed.byteOffset,
              row.sealed.byteLength,
            );
            return JSON.parse(
              decode.decode(dataCipher(key, aad(row)).decrypt(sealed)),
            );
          };
          return {
            ...table,
            mutate: (request) => {
              this.requireKey();
              return table.mutate(
                "values" in request
                  ? { ...request, values: request.values.map(seal) }
                  : request,
              );
            },
            get: (request) => table.get(request).then(open),
            getMany: (request) =>
              table.getMany(request).then((values) => values.map(open)),
            count: (request) => {
              this.requireKey();
              return table.count(request);
            },
            query: (request) => {
              this.requireKey();
              return table
                .query(request)
                .then((response) =>
                  request.values
                    ? { ...response, result: response.result.map(open) }
                    : response,
                );
            },
            openCursor: (request) => {
              this.requireKey();
              return table.openCursor(request).then((cursor) => {
                if (!cursor || !request.values) return cursor;
                return new Proxy(cursor, {
                  get: (target, property) => {
                    if (property === "value") return open(target.value);
                    const value = Reflect.get(target, property, target);
                    return typeof value === "function"
                      ? value.bind(target)
                      : value;
                  },
                });
              });
            },
          };
        },
      }),
    };
  }
}
