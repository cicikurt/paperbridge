import "fake-indexeddb/auto";
import { IDBObjectStore } from "fake-indexeddb";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LibraryVault } from "./library-vault.ts";
import { emptyLibrary } from "./library-domain.ts";
const pass = "synthetic passphrase only";
test("lock aborts an active IndexedDB write before commit", async () => {
  const vault = newVault(); await vault.create(pass);
  const original = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function(...args) {
    const request = original.apply(this,args);
    if (this.name === "vault") vault.lock();
    return request;
  };
  try { await assert.rejects(vault.transact(0,d=>{d.sync.pending=true;}),/LOCKED/); }
  finally { IDBObjectStore.prototype.put = original; }
  assert.equal((await vault.unlock(pass)).revision,0);
});
function newVault(dbName = crypto.randomUUID()) {
  return new LibraryVault({ dbName });
}
test("vault persists ciphertext only, locks, rejects wrong passwords and decrypts real AES-GCM", async () => {
  const v = newVault();
  assert.equal(await v.exists(), false);
  const initial = emptyLibrary();
  initial.people.push({
    id: "person",
    name: "PRIVATE_SENTINEL",
    relation: "unknown",
  });
  await v.create(pass, initial);
  assert.equal(v.isUnlocked, true);
  const exported = await v.exportEncrypted();
  assert.ok(!exported.includes("PRIVATE_SENTINEL"));
  assert.ok(!exported.includes(pass));
  assert.deepEqual(
    Object.keys(JSON.parse(exported)).sort(),
    [
      "ciphertext",
      "format",
      "generation",
      "iterations",
      "iv",
      "salt",
      "version",
    ].sort(),
  );
  v.lock();
  assert.equal(v.isUnlocked, false);
  await assert.rejects(v.read(), /LOCKED/);
  await assert.rejects(v.unlock("wrong passphrase only"), /UNLOCK/);
  assert.equal((await v.unlock(pass)).people[0].name, "PRIVATE_SENTINEL");
  const copy = await v.read();
  copy.people[0].name = "mutated";
  assert.equal((await v.read()).people[0].name, "PRIVATE_SENTINEL");
});
test("atomic CAS prevents concurrent tab and same-instance lost updates", async () => {
  const db = crypto.randomUUID(),
    a = newVault(db),
    b = newVault(db);
  await a.create(pass);
  await b.unlock(pass);
  const outcomes = await Promise.allSettled([
    a.transact(0, (d) => {
      d.sync.a = true;
    }),
    b.transact(0, (d) => {
      d.sync.b = true;
    }),
  ]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  const latest = await a.read();
  assert.equal(latest.revision, 1);
  assert.equal(Object.keys(latest.sync).length, 1);
  const twice = await Promise.allSettled([
    a.transact(1, (d) => {
      d.sync.c = true;
    }),
    a.transact(1, (d) => {
      d.sync.d = true;
    }),
  ]);
  assert.equal(twice.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal((await a.read()).revision, 2);
});
test("invalid/async mutations and lock during encryption never replace committed state", async () => {
  const v = newVault();
  await v.create(pass);
  await assert.rejects(
    v.transact(0, (d) => {
      d.version = 2 as 1;
    }),
  );
  await assert.rejects(
    v.transact(0, (async () => emptyLibrary()) as unknown as () => never),
    /ASYNC/,
  );
  const pending = v.transact(0, (d) => {
    d.sync.late = "do not commit";
  });
  v.lock();
  await assert.rejects(pending, /LOCKED/);
  assert.equal((await v.unlock(pass)).revision, 0);
});
test("encrypted restore requires current unlocked CAS, verifies authentication, and increments revision", async () => {
  const a = newVault(),
    b = newVault();
  await a.create(pass);
  await a.transact(0, (d) => {
    d.sync.retained = "yes";
  });
  const backup = await a.exportEncrypted();
  await b.restoreEncrypted(backup, pass);
  assert.equal((await b.read()).sync.retained, "yes");
  await assert.rejects(b.restoreEncrypted(backup, pass), /CONFLICT/);
  await b.restoreEncrypted(backup, pass, 1);
  assert.equal((await b.read()).revision, 2);
  const tampered = JSON.parse(backup);
  tampered.ciphertext =
    (tampered.ciphertext[0] === "A" ? "B" : "A") + tampered.ciphertext.slice(1);
  await assert.rejects(b.restoreEncrypted(JSON.stringify(tampered), pass, 2));
  assert.equal((await b.read()).revision, 2);
  await assert.rejects(b.create(pass), /CONFLICT/);
});
test("restoring a different encrypted vault rejects stale unlocked tab writes and invalidates its key", async () => {
  const db = crypto.randomUUID(),
    a = newVault(db),
    stale = newVault(db),
    other = newVault();
  await a.create(pass);
  await stale.unlock(pass);
  await other.create("different synthetic passphrase");
  await a.restoreEncrypted(
    await other.exportEncrypted(),
    "different synthetic passphrase",
    0,
  );
  await assert.rejects(
    stale.transact(0, (d) => {
      d.sync.overwrite = true;
    }),
    /CONFLICT/,
  );
  await assert.rejects(stale.read(), /REPLACED/);
  assert.equal(stale.isUnlocked, false);
  assert.equal((await a.read()).revision, 1);
});
