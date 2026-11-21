import "fake-indexeddb/auto";
import { expect, test } from "vitest";
import Dexie from "dexie";
import { MemoryStore } from "../apps/extension/lib/memory";
import {
  ProtectedStorage,
  reviewBackup,
} from "../apps/extension/lib/protected-storage";
import { demoMemory } from "../packages/test-fixtures";

const passphrase = "a synthetic passphrase for tests";

test("rolls back a migration interrupted before its header commit and keeps sync intent", async () => {
  const name = crypto.randomUUID();
  const original = new MemoryStore(name);
  const note = await original.save(demoMemory, 0);
  await original.finishPair(
    await original.beginPair(),
    {
      origin: "https://hub.example",
      displayName: "PB042 synthetic",
    },
    {
      deviceId: "fake-device",
      token: "a".repeat(43),
      tokenExpiresAt: "2099-01-01T00:00:00.000Z",
    },
  );
  const connectionId = (await original.hubConnections.get("active"))!
    .connectionId;
  await original.approve(connectionId, note.id, note.revision);
  const outbox = await original.outbox.toArray();
  original.close();

  const protection = new ProtectedStorage();
  const db = new MemoryStore(name, protection);
  try {
    const abort = () => {
      Dexie.currentTransaction?.abort();
    };
    db.table("vaultSettings").hook("creating", abort);
    await expect(protection.setup(db, passphrase)).rejects.toThrow(
      /Existing data is preserved/,
    );
    expect(await protection.status(db)).toEqual({
      configured: false,
      unlocked: false,
    });
    await expect(db.list()).rejects.toThrow(/Unlock/);
    db.table("vaultSettings").hook("creating").unsubscribe(abort);

    const code = await protection.setup(db, passphrase);
    expect(await db.outbox.toArray()).toEqual(outbox);
    expect(await db.notes.get(note.id)).toEqual(note);
    expect(await db.projections.count()).toBe(note.facts.length);
    protection.lock();
    db.close();
    await db.open();
    await expect(protection.unlock(db, "0".repeat(64), true)).rejects.toThrow(
      /could not unlock/,
    );
    await protection.unlock(db, code, true);
    expect(await db.list()).toEqual([note]);
    await db.forget(note.id, note.revision);
    expect(await db.list()).toEqual([]);
    expect(await db.projections.count()).toBe(0);
    expect(JSON.stringify(await db.outbox.toArray())).not.toContain(
      note.facts[0]!.value,
    );
  } finally {
    protection.lock();
    await db.delete();
  }
});

test("an interrupted archive import rolls back the note and every projection", async () => {
  const sourceKey = new ProtectedStorage();
  const targetKey = new ProtectedStorage();
  const source = new MemoryStore(crypto.randomUUID(), sourceKey);
  const target = new MemoryStore(crypto.randomUUID(), targetKey);
  try {
    const code = await sourceKey.setup(source, passphrase);
    await targetKey.setup(target, passphrase);
    const note = await source.save(demoMemory, 0);
    const archive = await sourceKey.backup(source, [note], false);
    const checkpoint = await sourceKey.backup(source, [note], true);
    const notes = await reviewBackup(archive, code, checkpoint);
    const interrupt = () => {
      Dexie.currentTransaction?.abort();
    };
    target.projections.hook("creating", interrupt);
    await expect(target.restoreProtectedNotes(notes)).rejects.toThrow();
    expect(await target.notes.count()).toBe(0);
    expect(await target.projections.count()).toBe(0);
    target.projections.hook("creating").unsubscribe(interrupt);
    await target.restoreProtectedNotes(notes);
    expect(await target.list()).toEqual([note]);
    expect(await target.projections.count()).toBe(note.facts.length);
  } finally {
    sourceKey.lock();
    targetKey.lock();
    await source.delete();
    await target.delete();
  }
});
