import {
  emptyLibrary,
  libraryLimits,
  validateLibrary,
  type LibraryState,
} from "./library-domain.ts";

interface Envelope {
  format: "paperbridge-library-vault";
  version: 1;
  generation: string;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}
const iterations = 310000;
const aad = new TextEncoder().encode("paperbridge-library-vault:1");
const encode = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(out);
};
const decode = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
function envelope(value: unknown): Envelope {
  if (!value || typeof value !== "object") throw new Error("INVALID_VAULT");
  const v = value as Envelope;
  if (
    Object.keys(v).sort().join() !==
      "ciphertext,format,generation,iterations,iv,salt,version" ||
    v.format !== "paperbridge-library-vault" ||
    v.version !== 1 ||
    v.iterations !== iterations ||
    typeof v.generation !== "string" ||
    !/^[a-f0-9-]{36}$/.test(v.generation)
  )
    throw new Error("INVALID_VAULT");
  for (const field of [v.salt, v.iv, v.ciphertext])
    if (
      typeof field !== "string" ||
      field.length > (libraryLimits.bytes + 32) * 1.4 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(field)
    )
      throw new Error("INVALID_VAULT");
  if (
    decode(v.salt).length !== 16 ||
    decode(v.iv).length !== 12 ||
    decode(v.ciphertext).length < 16
  )
    throw new Error("INVALID_VAULT");
  return v;
}
async function derive(
  passphrase: string,
  salt: Uint8Array,
): Promise<CryptoKey> {
  if (
    typeof passphrase !== "string" ||
    passphrase.length < 12 ||
    passphrase.length > 1024
  )
    throw new Error("PASSPHRASE_LENGTH_12_TO_1024");
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new Uint8Array(salt), iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function encrypt(
  state: LibraryState,
  key: CryptoKey,
  salt: Uint8Array,
): Promise<Envelope> {
  validateLibrary(state);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    new TextEncoder().encode(JSON.stringify(state)),
  );
  return {
    format: "paperbridge-library-vault",
    version: 1,
    generation: crypto.randomUUID(),
    iterations,
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(ciphertext)),
  };
}
async function decrypt(v: Envelope, key: CryptoKey): Promise<LibraryState> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(v.iv), additionalData: aad },
    key,
    decode(v.ciphertext),
  );
  if (bytes.byteLength > libraryLimits.bytes) throw new Error("INVALID_VAULT");
  return validateLibrary(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
}
/** This vault stores only an authenticated ciphertext envelope. Browser memory is not
 * a hardware enclave; lock drops references, not a claim of forensic zeroization.
 * Caller owns plaintext read() clones and must release its UI references on lock.
 */
export class LibraryVault {
  private dbName: string;
  private key?: CryptoKey;
  private salt?: Uint8Array;
  private state?: LibraryState;
  private generation?: string;
  private epoch = 0;
  private writes = new Set<IDBTransaction>();
  constructor({
    dbName = "paperbridge-ipad-library-v1",
  }: { dbName?: string } = {}) {
    this.dbName = dbName;
  }
  get isUnlocked(): boolean {
    return !!this.key;
  }
  lock(): void {
    this.epoch++;
    for (const tx of this.writes) {
      try {
        tx.abort();
      } catch {
        /* An already committed transaction cannot be undone. */
      }
    }
    this.writes.clear();
    this.key = undefined;
    this.salt = undefined;
    this.state = undefined;
    this.generation = undefined;
  }
  private async db(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("vault");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("VAULT_STORAGE_FAILED"));
      request.onblocked = () => reject(new Error("VAULT_STORAGE_BLOCKED"));
    });
  }
  private async stored(): Promise<Envelope | undefined> {
    const db = await this.db();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("vault", "readonly"),
          request = tx.objectStore("vault").get("current");
        let result: Envelope | undefined;
        request.onsuccess = () => {
          result = request.result;
        };
        tx.oncomplete = () => {
          try {
            resolve(result ? envelope(result) : undefined);
          } catch (error) {
            reject(error);
          }
        };
        tx.onabort = () => reject(new Error("VAULT_STORAGE_FAILED"));
      });
    } finally {
      db.close();
    }
  }
  private async cas(
    next: Envelope,
    expected: string | undefined,
    epoch: number,
  ): Promise<void> {
    const db = await this.db();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("vault", "readwrite"),
          store = tx.objectStore("vault"),
          request = store.get("current");
        this.writes.add(tx);
        let conflict = false;
        request.onsuccess = () => {
          if (this.epoch !== epoch || request.result?.generation !== expected) {
            conflict = true;
            tx.abort();
            return;
          }
          store.put(next, "current");
        };
        tx.oncomplete = () => {
          this.writes.delete(tx);
          resolve();
        };
        tx.onabort = () => {
          this.writes.delete(tx);
          reject(
            new Error(
              conflict || this.epoch !== epoch
                ? "VAULT_CONFLICT_OR_LOCKED"
                : "VAULT_STORAGE_FAILED",
            ),
          );
        };
      });
    } finally {
      db.close();
    }
  }
  private ensure(epoch: number) {
    if (this.epoch !== epoch) throw new Error("VAULT_LOCKED");
  }
  async exists(): Promise<boolean> {
    return !!(await this.stored());
  }
  async create(
    passphrase: string,
    initial: LibraryState = emptyLibrary(),
  ): Promise<LibraryState> {
    this.lock();
    const epoch = this.epoch;
    const state = structuredClone(validateLibrary(initial));
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      key = await derive(passphrase, salt);
    const next = await encrypt(state, key, salt);
    this.ensure(epoch);
    await this.cas(next, undefined, epoch);
    this.ensure(epoch);
    this.key = key;
    this.salt = salt;
    this.state = state;
    this.generation = next.generation;
    return structuredClone(state);
  }
  async unlock(passphrase: string): Promise<LibraryState> {
    this.lock();
    const epoch = this.epoch,
      v = await this.stored();
    if (!v) throw new Error("VAULT_NOT_FOUND");
    try {
      const salt = decode(v.salt),
        key = await derive(passphrase, salt),
        state = await decrypt(v, key);
      this.ensure(epoch);
      this.key = key;
      this.salt = salt;
      this.state = state;
      this.generation = v.generation;
      return structuredClone(state);
    } catch {
      throw new Error("VAULT_UNLOCK_FAILED");
    }
  }
  async read(): Promise<LibraryState> {
    if (!this.key || !this.state) throw new Error("VAULT_LOCKED");
    const epoch = this.epoch,
      key = this.key,
      v = await this.stored();
    if (!v || v.salt !== encode(this.salt!)) {
      this.lock();
      throw new Error("VAULT_REPLACED");
    }
    const state = await decrypt(v, key);
    this.ensure(epoch);
    this.state = state;
    this.generation = v.generation;
    return structuredClone(state);
  }
  async transact(
    expectedGlobalRevision: number,
    mutator: (draft: LibraryState) => LibraryState | void,
  ): Promise<LibraryState> {
    if (!this.key || !this.salt || !this.state) throw new Error("VAULT_LOCKED");
    const epoch = this.epoch,
      key = this.key,
      salt = this.salt,
      generation = this.generation;
    if (this.state.revision !== expectedGlobalRevision)
      throw new Error("VAULT_CONFLICT");
    const draft = structuredClone(this.state),
      returned = mutator(draft);
    if (
      returned &&
      typeof (returned as unknown as { then?: unknown }).then === "function"
    )
      throw new Error("ASYNC_MUTATOR_FORBIDDEN");
    const state = structuredClone(returned ?? draft);
    if (state.revision !== expectedGlobalRevision)
      throw new Error("REVISION_IS_VAULT_MANAGED");
    state.revision++;
    validateLibrary(state);
    const next = await encrypt(state, key, salt);
    this.ensure(epoch);
    await this.cas(next, generation, epoch);
    this.ensure(epoch);
    this.state = state;
    this.generation = next.generation;
    return structuredClone(state);
  }
  async exportEncrypted(): Promise<string> {
    const v = await this.stored();
    if (!v) throw new Error("VAULT_NOT_FOUND");
    return JSON.stringify(v);
  }
  async restoreEncrypted(
    serialized: string,
    passphrase: string,
    expectedGlobalRevision?: number,
  ): Promise<LibraryState> {
    if (
      typeof serialized !== "string" ||
      serialized.length > libraryLimits.bytes * 1.5
    )
      throw new Error("INVALID_VAULT");
    const epoch = this.epoch,
      existing = await this.stored(),
      expected = existing?.generation;
    if (
      existing &&
      (!this.isUnlocked ||
        this.generation !== expected ||
        this.state?.revision !== expectedGlobalRevision)
    )
      throw new Error("VAULT_CONFLICT_OR_LOCKED");
    const v = envelope(JSON.parse(serialized)),
      salt = decode(v.salt),
      key = await derive(passphrase, salt),
      state = await decrypt(v, key);
    // Restores also advance the current vault revision, preventing stale UI writes.
    state.revision = existing ? expectedGlobalRevision! + 1 : state.revision;
    const next = await encrypt(state, key, salt);
    this.ensure(epoch);
    await this.cas(next, expected, epoch);
    this.ensure(epoch);
    this.key = key;
    this.salt = salt;
    this.state = state;
    this.generation = next.generation;
    return structuredClone(state);
  }
}
