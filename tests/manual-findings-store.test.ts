import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryStore } from "../apps/extension/lib/memory";
import { ManualFindingsSession } from "../apps/extension/lib/manual-findings-store";
import { demoMemory } from "../packages/test-fixtures";
const sessions: { db: MemoryStore; session: ManualFindingsSession }[] = [];
async function fixture() {
  const db = new MemoryStore(crypto.randomUUID());
  const session = new ManualFindingsSession(db);
  sessions.push({ db, session });
  const note = await db.save(
    {
      ...structuredClone(demoMemory),
      facts: demoMemory.facts.map((f) => ({
        ...structuredClone(f),
        validUntil: "2020-01-01",
      })),
    },
    0,
  );
  const scan = await session.scan();
  const payload = {
    scanId: scan.scanId,
    findingId: scan.findings[0]!.id,
    hidden: true,
  };
  return { db, session, note, scan, payload };
}
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const { db, session } of sessions) {
    session.clear();
    await db.delete();
  }
  sessions.length = 0;
});
async function contents(db: MemoryStore) {
  return Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()]));
}
it("scan, hide and restore only validate: all stored facts/tasks/consents stay identical and no fetch occurs", async () => {
  const { db, session, payload } = await fixture();
  await db.tasks.put({
    schemaVersion: 1,
    id: "task",
    epoch: 2,
    pageId: "page",
    tabId: 1,
    url: "https://example.test",
    status: "authorized",
    authorized: true,
    proposals: [],
    missing: [],
  });
  const before = await contents(db);
  const network = vi.spyOn(globalThis, "fetch");
  expect(await session.review(payload)).toEqual({ ok: true });
  expect(await session.review({ ...payload, hidden: false })).toEqual({
    ok: true,
  });
  expect(await contents(db)).toEqual(before);
  expect(network).not.toHaveBeenCalled();
});
it.each(["edit", "add", "delete", "approve", "conflict", "outbox"])(
  "rejects stale findings after %s, without overwriting the change",
  async (kind) => {
    const { db, session, note, payload } = await fixture();
    if (kind === "edit")
      await db.save(
        { ...note, facts: note.facts.map((f) => ({ ...f, value: "Changed" })) },
        note.revision,
      );
    if (kind === "add") await db.save({ ...note, id: "new-note" }, 0);
    if (kind === "delete") await db.forget(note.id, note.revision);
    if (kind === "approve") {
      await db.finishPair(
        await db.beginPair(),
        { origin: "https://hub.example.test", displayName: "test" },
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
    }
    if (kind === "conflict")
      await db.syncConflicts.put({
        connectionId: "old",
        noteId: note.id,
        reason: "collision",
      });
    if (kind === "outbox")
      await db.outbox.put({
        stage: "unbound",
        kind: "push",
        opId: crypto.randomUUID(),
        noteId: note.id,
        memory: note,
      });
    const before = await contents(db);
    await expect(session.review(payload)).rejects.toThrow("STALE");
    await expect(session.review({ ...payload, hidden: false })).rejects.toThrow(
      "STALE",
    );
    expect(await contents(db)).toEqual(before);
  },
);
it("a new scan or session clear invalidates old handles and late scan responses", async () => {
  const { session, payload } = await fixture();
  await session.scan();
  await expect(session.review(payload)).rejects.toThrow("STALE");
  const pending = session.scan();
  session.clear();
  await expect(pending).rejects.toThrow("STALE");
});
it("rejects guessed findings and nonboolean hide operations", async () => {
  const { session, payload } = await fixture();
  await expect(
    session.review({ ...payload, findingId: "invented" }),
  ).rejects.toThrow("STALE");
  await expect(session.review({ ...payload, hidden: "true" })).rejects.toThrow(
    "STALE",
  );
});
it("UTC rollover and expiry invalidate review even without a memory edit", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T23:59:59Z"));
  const { session, payload } = await fixture();
  vi.setSystemTime(new Date("2026-11-20T00:00:01Z"));
  await expect(session.review(payload)).rejects.toThrow("STALE");
  const scan = await session.scan();
  vi.setSystemTime(new Date("2026-11-20T00:11:01Z"));
  await expect(
    session.review({
      scanId: scan.scanId,
      findingId: scan.findings[0]!.id,
      hidden: true,
    }),
  ).rejects.toThrow("STALE");
});
it("over-budget scan offers no partial findings", async () => {
  const { db, session, note } = await fixture();
  await db.notes.bulkPut(
    Array.from({ length: 101 }, (_, i) => ({ ...note, id: `note-${i}` })),
  );
  expect(await session.scan()).toMatchObject({ limited: true, findings: [] });
});
it("finding-count overflow is reported as a limit rather than a partial result", async () => {
  const { db, session, note } = await fixture();
  await db.notes.clear();
  await db.notes.bulkPut(
    Array.from({ length: 10 }, (_, i) => ({
      ...note,
      id: `bounded-${i}`,
      facts: Array.from({ length: 100 }, (_, f) => ({
        ...note.facts[0]!,
        id: `fact-${f}`,
      })),
    })),
  );
  expect(await session.scan()).toMatchObject({ limited: true, findings: [] });
});
