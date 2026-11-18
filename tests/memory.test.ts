import "fake-indexeddb/auto";
import { describe, it, expect, afterEach } from "vitest";
import Dexie from "dexie";
import { MemoryStore } from "../apps/extension/lib/memory";
import { demoMemory } from "../packages/test-fixtures";
const stores: MemoryStore[] = [];
const create = () => {
  const db = new MemoryStore(crypto.randomUUID());
  stores.push(db);
  return db;
};
async function pair(db: MemoryStore) {
  await db.finishPair(await db.beginPair(), {
    origin: "https://hub.example", displayName: "Test device",
  }, {
    deviceId: crypto.randomUUID(), token: "A".repeat(43),
    tokenExpiresAt: "2099-01-01T00:00:00.000Z",
  });
  return (await db.hubConnections.get("active"))!.connectionId;
}
afterEach(async () => {
  for (const s of stores) await s.delete();
  stores.length = 0;
});
describe("transactional local memory", () => {
  it("deletion removes old private values from unsent outbox operations", async () => {
    const db = create();
    const connectionId = await pair(db);
    const note = await db.save(demoMemory, 0);
    await db.approve(connectionId, note.id, note.revision);
    await db.forget(demoMemory.id, 1);
    expect(JSON.stringify(await db.outbox.toArray())).not.toContain(
      "Alex Example",
    );
    expect((await db.outbox.toArray())[0]).toMatchObject({ stage: "pending", memory: { deleted: true } });
  });
  it("persists documents, projections and optional outbox atomically; reopens", async () => {
    const db = create();
    const connectionId = await pair(db);
    const n = await db.save(demoMemory, 0);
    expect(await db.outbox.count()).toBe(0);
    await db.approve(connectionId, n.id, n.revision);
    expect(n.revision).toBe(1);
    expect(await db.projections.count()).toBe(5);
    expect(await db.outbox.count()).toBe(1);
    db.close();
    await db.open();
    expect((await db.list())[0].facts[0].value).toBe("Alex Example");
  });
  it("rolls back all writes when a later table operation fails", async () => {
    const db = create();
    const connectionId = await pair(db);
    const note = await db.save(demoMemory, 0);
    await db.approve(connectionId, note.id, note.revision);
    const original = await db.outbox.toArray();
    db.outbox.hook("creating", () => {
      throw new Error("disk failure");
    });
    await expect(db.forget(note.id, note.revision)).rejects.toThrow();
    expect(await db.notes.get(note.id)).toEqual(note);
    expect(await db.projections.count()).toBe(5);
    expect(await db.outbox.toArray()).toEqual(original);
  });
  it("rejects stale revisions rather than silently overwriting", async () => {
    const db = create();
    await db.save(demoMemory, 0);
    await expect(db.save(demoMemory, 0)).rejects.toThrow("CONFLICT");
    expect((await db.list())[0].revision).toBe(1);
  });
  it("rebuilds projection from canonical Markdown", async () => {
    const db = create();
    await db.save(demoMemory, 0);
    await db.projections.clear();
    await db.notes.update(demoMemory.id, { facts: [] });
    await db.rebuild();
    expect(await db.projections.count()).toBe(5);
    expect((await db.list())[0].facts).toHaveLength(5);
  });
  it("deletion removes values and projections, leaves tombstone; erase advances epoch", async () => {
    const db = create();
    await db.save(demoMemory, 0);
    await db.forget(demoMemory.id, 1);
    expect(await db.list()).toEqual([]);
    expect(await db.projections.count()).toBe(0);
    expect((await db.notes.get(demoMemory.id))?.facts).toEqual([]);
    await db.erase();
    expect(await db.notes.count()).toBe(0);
    expect((await db.meta.get("vaultEpoch"))?.value).toBe(1);
  });
  it("upgrades v1 without losing memory", async () => {
    const name = crypto.randomUUID();
    const old = new Dexie(name);
    old.version(1).stores({ notes: "id,revision", tasks: "id" });
    await old.table("notes").put(demoMemory);
    old.close();
    const db = new MemoryStore(name);
    stores.push(db);
    await db.open();
    expect(await db.projections.count()).toBe(5);
    expect((await db.list())[0].id).toBe(demoMemory.id);
  });
});
