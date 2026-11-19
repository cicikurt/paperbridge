import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryStore } from "../apps/extension/lib/memory";
import { ManualReviewSession } from "../apps/extension/lib/manual-review-store";
import { demoMemory } from "../packages/test-fixtures";
const instances: { db: MemoryStore; review: ManualReviewSession }[] = [];
async function fixture() {
  const db = new MemoryStore(crypto.randomUUID());
  const review = new ManualReviewSession(db);
  instances.push({ db, review });
  const fact = structuredClone(
    demoMemory.facts.find((f) => f.key === "school")!,
  );
  const note = await db.save(
    {
      ...structuredClone(demoMemory),
      facts: [fact, { ...structuredClone(fact), id: "duplicate" }],
    },
    0,
  );
  return { db, review, note, proposal: (await review.scan()).proposals[0]! };
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const { db, review } of instances) {
    review.clear();
    await db.delete();
  }
  instances.length = 0;
});
it("applies and conditionally restores exact fact IDs/sources at newer revisions without sync work", async () => {
  const { db, review, note, proposal } = await fixture();
  const fetch = vi.spyOn(globalThis, "fetch");
  const { undoId } = await review.apply(proposal);
  expect((await db.notes.get(note.id))!.facts).toEqual([note.facts[0]]);
  expect(await db.projections.count()).toBe(1);
  expect(await db.outbox.count()).toBe(0);
  await review.undoLast(undoId);
  const restored = (await db.notes.get(note.id))!;
  expect(restored.facts).toEqual(note.facts);
  expect(restored.revision).toBe(3);
  expect(await db.projections.count()).toBe(2);
  expect(fetch).not.toHaveBeenCalled();
  await expect(review.undoLast(undoId)).rejects.toThrow("STALE");
});
it("rejects changed revisions and forged removal lists before any write", async () => {
  const { db, review, note, proposal } = await fixture();
  await expect(
    review.apply({ ...proposal, removeIds: [proposal.keepId] }),
  ).rejects.toThrow("STALE");
  expect(await db.notes.get(note.id)).toEqual(note);
  const changed = await db.save(
    {
      ...note,
      facts: note.facts.map((f) => ({
        ...f,
        source: { ...f.source, revision: 2 },
      })),
    },
    note.revision,
  );
  await expect(review.apply(proposal)).rejects.toThrow("STALE");
  expect(await db.notes.get(note.id)).toEqual(changed);
});
it.each(["approve", "conflict", "outbox"])(
  "rechecks %s arriving after preview and leaves memory untouched",
  async (kind) => {
    const { db, review, note, proposal } = await fixture();
    if (kind === "approve") {
      await db.finishPair(
        await db.beginPair(),
        { origin: "https://hub.example.test", displayName: "Test" },
        {
          deviceId: crypto.randomUUID(),
          token: "A".repeat(43),
          tokenExpiresAt: "2099-01-01T00:00:00.000Z",
        },
      );
      await db.approve(
        (await db.hubConnections.get("active"))!.connectionId,
        note.id,
        note.revision,
      );
    } else if (kind === "conflict") {
      await db.syncConflicts.put({
        connectionId: "old",
        noteId: note.id,
        reason: "collision",
      });
    } else {
      await db.outbox.put({
        stage: "unbound",
        kind: "push",
        opId: crypto.randomUUID(),
        noteId: note.id,
        memory: note,
      });
    }
    expect((await review.scan()).proposals).toEqual([]);
    await expect(review.apply(proposal)).rejects.toThrow("STALE");
    expect(await db.notes.get(note.id)).toEqual(note);
  },
);
it("undo cannot overwrite a later edit or survive session reset", async () => {
  const { db, review, note, proposal } = await fixture();
  const { undoId } = await review.apply(proposal);
  const current = (await db.notes.get(note.id))!;
  const edited = await db.save(
    {
      ...current,
      facts: current.facts.map((f) => ({ ...f, value: "User correction" })),
    },
    current.revision,
  );
  await expect(review.undoLast(undoId)).rejects.toThrow("STALE");
  expect(await db.notes.get(note.id)).toEqual(edited);
  review.clear();
  await expect(review.undoLast(undoId)).rejects.toThrow("STALE");
});
it("storage failures roll back both the note and projections", async () => {
  const { db, review, note, proposal } = await fixture();
  db.projections.hook("creating", () => {
    throw new Error("disk full");
  });
  await expect(review.apply(proposal)).rejects.toThrow("disk full");
  expect(await db.notes.get(note.id)).toEqual(note);
  expect(await db.projections.count()).toBe(2);
});
it("clearing a review during apply cannot restore an undo snapshot", async () => {
  const { review, proposal } = await fixture();
  const applying = review.apply(proposal);
  review.clear();
  expect(await applying).toEqual({});
});
it.each(["authorized", "done", "cancelled"] as const)(
  "cleanup invalidates grants without reviving %s tasks",
  async (status) => {
    const { db, review, proposal } = await fixture();
    await db.tasks.put({
      schemaVersion: 1,
      id: "task",
      epoch: 3,
      pageId: "page",
      tabId: 1,
      url: "https://example.test",
      status,
      authorized: true,
      proposals: [],
      missing: [],
    });
    const result = await review.apply(proposal);
    expect(await db.tasks.get("task")).toMatchObject({
      epoch: 4,
      authorized: false,
      status: status === "authorized" ? "paused" : status,
    });
    await review.undoLast(result.undoId);
    expect(await db.tasks.get("task")).toMatchObject({
      epoch: 5,
      authorized: false,
      status: status === "authorized" ? "paused" : status,
    });
  },
);
it("undo refuses a memory approved for sync after cleanup", async () => {
  const { db, review, note, proposal } = await fixture();
  const result = await review.apply(proposal);
  const after = (await db.notes.get(note.id))!;
  await db.finishPair(
    await db.beginPair(),
    { origin: "https://hub.example.test", displayName: "Test" },
    {
      deviceId: crypto.randomUUID(),
      token: "A".repeat(43),
      tokenExpiresAt: "2099-01-01T00:00:00.000Z",
    },
  );
  await db.approve(
    (await db.hubConnections.get("active"))!.connectionId,
    note.id,
    after.revision,
  );
  await expect(review.undoLast(result.undoId)).rejects.toThrow("STALE");
  expect(await db.notes.get(note.id)).toEqual(after);
});
it("undo cannot restore a deleted note or an expired snapshot", async () => {
  const { db, review, note, proposal } = await fixture();
  const result = await review.apply(proposal);
  await db.forget(note.id, 2);
  await expect(review.undoLast(result.undoId)).rejects.toThrow("STALE");
  expect((await db.notes.get(note.id))!.deleted).toBe(true);
  const other = await fixture();
  const otherResult = await other.review.apply(other.proposal);
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 600001);
  await expect(other.review.undoLast(otherResult.undoId)).rejects.toThrow(
    "STALE",
  );
});
