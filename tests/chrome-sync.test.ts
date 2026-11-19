import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { demoMemory } from "../packages/test-fixtures";
import type {
  Memory,
  SyncOperation,
  SyncPullResult,
} from "@paperbridge/contracts";
import { hubHostPattern, hubOrigin } from "../apps/extension/lib/hub-origin";
import { HubTransport } from "../apps/extension/lib/hub-transport";
import { MemoryStore } from "../apps/extension/lib/memory";
import { SyncClient } from "../apps/extension/lib/sync-client";

const origin = "https://hub.example.test:8443";
const identity = {
  deviceId: "5e87971d-7945-4b40-97db-faf83548129c",
  token: "A".repeat(43),
  tokenExpiresAt: "2099-01-01T00:00:00.000Z",
};
const otherDevice = "51b8e240-070e-4bdd-9b88-f85b781585b7";
const stores: MemoryStore[] = [];
const create = (name = crypto.randomUUID()) => {
  const db = new MemoryStore(name);
  stores.push(db);
  return db;
};
const pair = async (db: MemoryStore) => {
  expect(
    await db.finishPair(
      await db.beginPair(),
      { origin, displayName: "Test" },
      identity,
    ),
  ).toBe(true);
  return (await db.hubConnections.get("active"))!.connectionId;
};
const empty = (vaultEpoch = 0, nextCursor = "0"): SyncPullResult => ({
  vaultEpoch,
  nextCursor,
  highWatermark: nextCursor,
  hasMore: false,
  changes: [],
});
const pageFor = (memory: Memory, seq = "1", epoch = 0): SyncPullResult => ({
  ...empty(epoch, seq),
  changes: [{ seq, noteId: memory.id, updatedBy: otherDevice, memory }],
});
const change = (note: Memory, value: string) => ({
  ...note,
  facts: note.facts.map((fact, i) => (i === 0 ? { ...fact, value } : fact)),
});
const receipt = (op: SyncOperation, changeSeq = "1") => ({
  ok: true as const,
  noteId: op.noteId,
  opId: op.opId,
  vaultEpoch: op.vaultEpoch,
  serverRevision: op.baseRevision + 1,
  changeSeq,
});
const response = (body: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(body, { status, headers });
const read = async (db: MemoryStore) =>
  (await db.hubConnections.get("active"))!;
const clientFor = (
  db: MemoryStore,
  handler: typeof fetch,
  allowed = vi.fn(async () => true),
) =>
  new SyncClient(db, new HubTransport(handler), {
    commit: (work) => work(),
    changed: () => {},
    allowed,
  });
const finish = (client: SyncClient) =>
  vi.waitFor(() => expect(client.running).toBe(false));

it("does not refresh other panels for a local save when sync is off", async () => {
  const db = create();
  await pair(db);
  await db.save(demoMemory, 0);
  const changed = vi.fn();
  const fetchRequest = vi.fn();
  const sync = new SyncClient(db, new HubTransport(fetchRequest), {
    commit: (work) => work(),
    allowed: async () => true,
    changed,
  });
  sync.wake();
  await finish(sync);
  expect(changed).not.toHaveBeenCalled();
  expect(fetchRequest).not.toHaveBeenCalled();
});

async function prepare(db: MemoryStore) {
  const id = await pair(db);
  await db.setConnection(id, "enable");
  expect(await db.applyPull((await db.syncLease())!, empty())).toEqual({
    changed: false,
  });
  return id;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const db of stores.splice(0)) await db.delete();
});

it("upgrades a v2 outbox without binding or discarding it", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(2).stores({
    notes: "id,revision",
    tasks: "id",
    projections: "id,noteId",
    outbox: "opId,noteId",
    meta: "id",
  });
  await old.table("notes").put(demoMemory);
  await old.table("outbox").put({
    opId: "op-local",
    noteId: demoMemory.id,
    deviceId: "local",
    baseRevision: 4,
    vaultEpoch: 8,
    schemaVersion: 1,
    memory: demoMemory,
  });
  old.close();
  const db = create(name);
  const id = await pair(db);
  expect(await db.outbox.toArray()).toEqual([
    {
      opId: "op-local",
      noteId: demoMemory.id,
      stage: "unbound",
      kind: "push",
      memory: demoMemory,
    },
  ]);
  expect(
    await db.nextPush(
      (await (async () => {
        await db.setConnection(id, "enable");
        return db.syncLease();
      })())!,
      false,
    ),
  ).toBeNull();
});

it("upgrades and reopens a v3 vault with all outbox stages and an unchanged frozen request", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(3).stores({
    notes: "id,revision",
    tasks: "id",
    projections: "id,noteId",
    meta: "id",
    outbox: "opId,noteId,connectionId",
    hubConnections: "id",
    noteSync: "[connectionId+noteId],connectionId,noteId",
    syncConflicts: "[connectionId+noteId],connectionId,noteId",
  });
  const noteId = demoMemory.id;
  const connectionId = "synthetic-old";
  const operation = {
    schemaVersion: 1,
    opId: "old-frozen",
    noteId,
    deviceId: identity.deviceId,
    vaultEpoch: 21,
    baseRevision: 9,
    memory: demoMemory,
  };
  const deleted = {
    ...demoMemory,
    revision: 2,
    deleted: true,
    facts: [],
    markdown: "",
  };
  const conflict = {
    connectionId,
    noteId,
    reason: "server-conflict",
    currentRevision: 12,
  };
  const entries = [
    { noteId, opId: operation.opId, connectionId, stage: "frozen", operation },
    {
      noteId,
      opId: "old-pending",
      connectionId,
      stage: "pending",
      memory: deleted,
    },
    { noteId, opId: "old-unbound", stage: "unbound", memory: deleted },
  ];
  await old.table("notes").put(deleted);
  await old.table("outbox").bulkPut(entries);
  await old.table("syncConflicts").put(conflict);
  old.close();
  const db = create(name);
  for (let index = 0; index < 2; index++) {
    await db.open();
    expect(await db.outbox.toArray()).toEqual(
      entries.map((entry) => ({ ...entry, kind: "push" })),
    );
    expect(await db.notes.get(noteId)).toEqual(deleted);
    expect(await db.syncConflicts.get([connectionId, noteId])).toEqual(
      conflict,
    );
    db.close();
  }
});

it("keeps a reviewed restore fixed when the next edit is saved before sending", async () => {
  const db = create();
  const id = await prepare(db);
  const local = await db.save(demoMemory, 0);
  await db.approve(id, local.id, local.revision);
  const lease = (await db.syncLease())!;
  const tombstone = {
    ...local,
    revision: 4,
    deleted: true,
    facts: [],
    markdown: "",
  };
  await db.applyPull(lease, pageFor(tombstone));
  const active = (await db.syncLease())!;
  const remote = {
    memory: tombstone,
    noteId: local.id,
    updatedBy: otherDevice,
    vaultEpoch: 0,
  };
  const comparison = (await db.openReview(active, remote))!;
  expect(
    await db.resolve(active, remote, {
      key: comparison.key,
      choice: "restore",
    }),
  ).toBe(true);
  const reviewed = (await db.notes.get(local.id))!;
  const newer = await db.save(
    change(reviewed, "Newer local value"),
    reviewed.revision,
  );
  expect(await db.outbox.toArray()).toHaveLength(2);
  const next = await db.nextPush(active, false);
  if (!next || "blocked" in next) throw new Error("Restore was not selected");
  expect(next.kind).toBe("restore");
  expect(next.operation.baseRevision).toBe(4);
  expect(next.operation.memory).toEqual(reviewed);
  const pending = await db.outbox.toArray();
  const mapping = await db.noteSync.get([id, local.id]);
  const blocked = await db.syncConflicts.get([id, local.id]);
  const fault = () => { throw new Error("receipt transaction interrupted"); };
  for (const hook of [
    db.noteSync.hook("updating"),
    db.outbox.hook("deleting"),
    db.syncConflicts.hook("updating"),
  ]) {
    hook.subscribe(fault);
    try {
      await expect(db.confirmPush(active, next, receipt(next.operation)))
        .rejects.toThrow("receipt transaction interrupted");
      expect(await db.outbox.toArray()).toEqual(pending);
      expect(await db.noteSync.get([id, local.id])).toEqual(mapping);
      expect(await db.syncConflicts.get([id, local.id])).toEqual(blocked);
      expect(await db.notes.get(local.id)).toEqual(newer);
    } finally {
      hook.unsubscribe(fault);
    }
  }
  expect(await db.confirmPush(active, next, receipt(next.operation))).toBe(
    true,
  );
  expect(await db.notes.get(local.id)).toEqual(newer);
  expect(await db.blockedNoteIds()).toEqual(new Set([local.id]));
  expect(await db.outbox.toArray()).toMatchObject([
    { stage: "pending", kind: "push", memory: newer },
  ]);
});

it("settles the exact persisted frozen request before reopening a conflict review", async () => {
  const db = create();
  const connectionId = await prepare(db);
  const initial = await db.save(demoMemory, 0);
  await db.approve(connectionId, initial.id, initial.revision);
  const lease = (await db.syncLease())!;
  const frozen = await db.nextPush(lease, false);
  if (!frozen || !("operation" in frozen)) throw new Error("Missing frozen push");
  const latest = await db.save(
    change(initial, "Later local draft"),
    initial.revision,
  );
  const remote = change(initial, "Newer Hub mirror");
  const mirror = {
    ...remote,
    revision: 2,
    markdown: "# Memory\n\n```json\n" + JSON.stringify(remote.facts, null, 2) + "\n```\n",
  };
  await db.applyPull(lease, pageFor(mirror));
  const queued = await db.outbox.toArray();
  expect(queued).toHaveLength(2);
  expect(queued.find((entry) => entry.stage === "frozen")).toEqual(frozen);
  expect(queued.find((entry) => entry.stage === "pending")).toMatchObject({
    memory: latest,
  });

  const routes: string[] = [];
  let unavailable = true;
  const transport: typeof fetch = async (input, init) => {
    const pathname = new URL(String(input)).pathname;
    routes.push(pathname);
    if (pathname.endsWith("/push")) {
      expect(init?.body).toBe(JSON.stringify(frozen.operation));
      return unavailable ? response({}, 503) : response(receipt(frozen.operation));
    }
    return response({
      vaultEpoch: 0,
      noteId: mirror.id,
      updatedBy: otherDevice,
      memory: mirror,
    });
  };

  await expect(
    clientFor(db, transport).review(connectionId, initial.id),
  ).rejects.toThrow("network");
  expect(routes).toEqual(["/v1/sync/push"]);
  expect(await db.outbox.toArray()).toEqual(queued);
  db.close();

  const reopened = create(db.name);
  expect(await reopened.outbox.toArray()).toEqual(queued);
  await reopened.hubConnections.update("active", { retryAt: 0 });
  unavailable = false;
  const view = await clientFor(reopened, transport).review(
    connectionId,
    initial.id,
  );
  expect(view).toMatchObject({ local: latest, remote: { memory: mirror } });
  expect(routes).toEqual(["/v1/sync/push", "/v1/sync/push", "/v1/sync/note"]);
  expect(await reopened.outbox.toArray()).toMatchObject([
    { stage: "pending", memory: latest },
  ]);
});

it("checks the fresh Hub version and local revision before adopting a conflict", async () => {
  const db = create();
  const id = await prepare(db);
  const local = await db.save(demoMemory, 0);
  const remote = {
    memory: local,
    noteId: local.id,
    updatedBy: otherDevice,
    vaultEpoch: 0,
  };
  await db.applyPull((await db.syncLease())!, pageFor(remote.memory));
  let latest = remote;
  const client = clientFor(db, async () => response(latest));
  const review = await client.review(id, local.id);
  if (!review || review === true) throw new Error("Missing conflict");
  latest = { ...remote, memory: { ...remote.memory, revision: 2 } };
  await expect(
    client.review(id, local.id, { key: review.key, choice: "adopt" }),
  ).rejects.toThrow("STALE");
  const next = await client.review(id, local.id);
  if (!next || next === true) throw new Error("Missing refreshed conflict");
  const edit = await db.save(change(local, "New local"), local.revision);
  await expect(
    client.review(id, local.id, { key: next.key, choice: "adopt" }),
  ).rejects.toThrow("STALE");
  expect(await db.notes.get(local.id)).toEqual(edit);
  expect((await read(db)).cursor).toBe("1");
  const reviewed = await client.review(id, local.id);
  if (!reviewed || reviewed === true)
    throw new Error("Missing current conflict");
  expect(
    await client.review(id, local.id, { key: reviewed.key, choice: "adopt" }),
  ).toBe(true);
  expect(await db.blockedNoteIds()).toEqual(new Set());
  expect((await db.notes.get(local.id))?.facts).toEqual(latest.memory.facts);
});

it("does not recreate a deleted local note's private conflict candidate", async () => {
  const db = create();
  const id = await prepare(db);
  const local = await db.save(demoMemory, 0);
  await db.approve(id, local.id, local.revision);
  const original = await db.nextPush((await db.syncLease())!, false);
  if (!original || !("operation" in original))
    throw new Error("Missing frozen push before deletion");
  const deleted = await db.forget(local.id, local.revision);
  await db.applyPull(
    (await db.syncLease())!,
    pageFor({ ...local, revision: 2 }),
  );
  expect(await db.notes.get(local.id)).toEqual(deleted);
  const conflict = await db.syncConflicts.get([id, local.id]);
  expect(conflict?.currentRevision).toBe(2);
  expect(conflict?.candidate).toBeUndefined();
  expect(await db.projections.where("noteId").equals(local.id).count()).toBe(0);
  expect(await db.outbox.get(original.opId)).toEqual(original);
});

it("fences a late response and preserves local-only memories on epoch acceptance", async () => {
  const db = create();
  const id = await prepare(db);
  const local = await db.save({ ...demoMemory, id: "local-only" }, 0);
  await db.applyPull((await db.syncLease())!, pageFor(demoMemory));
  const old = (await db.syncLease())!;
  expect(await db.observeEpoch(old, 1)).toBe(true);
  expect(
    await db.applyPull(old, pageFor({ ...demoMemory, revision: 2 }, "2")),
  ).toBeUndefined();
  const scope = (await db.syncStatus(false)).epochReview!;
  expect(await db.blockedNoteIds()).toEqual(new Set([demoMemory.id]));
  await expect(db.beginPair()).rejects.toThrow("STALE");
  expect(await db.acceptEpoch(scope)).toBe(true);
  expect(await db.list()).toEqual([local]);
  expect(await read(db)).toMatchObject({
    vaultEpoch: 1,
    status: "disabled",
    cursor: "0",
    initialized: false,
  });
  expect(await db.applyPull(old, pageFor(demoMemory))).toBeUndefined();
  await expect(db.acceptEpoch(scope)).rejects.toThrow("STALE");
  await expect(db.approve(id, local.id, local.revision)).rejects.toThrow(
    "STALE",
  );
  await db.setConnection(id, "enable");
  const current = (await db.syncLease())!;
  expect(await db.observeEpoch(current, 2)).toBe(true);
  const newer = (await db.syncStatus(false)).epochReview!;
  await expect(db.acceptEpoch(scope)).rejects.toThrow("STALE");
  expect((await db.syncStatus(false)).epochReview).toEqual(newer);
  expect(await db.acceptEpoch(newer)).toBe(true);
  expect(await read(db)).toMatchObject({ vaultEpoch: 2, cursor: "0" });
});

it("leaves the old database intact when its upgrade fails", async () => {
  const name = crypto.randomUUID();
  const original = new Dexie(name);
  original.version(1).stores({ notes: "id,revision", tasks: "id" });
  const invalid = { ...demoMemory, revision: -1 };
  await original.table("notes").put(invalid);
  original.close();
  const upgrade = create(name);
  await expect(upgrade.open()).rejects.toThrow("INVALID_INPUT");
  upgrade.close();
  await original.open();
  expect(original.verno).toBe(1);
  expect(await original.table("notes").get(invalid.id)).toEqual(invalid);
  original.close();
});

it("allows only normalized HTTPS origins and omits all ambient credentials, caching and redirects", async () => {
  for (const bad of [
    "http://hub.example.test",
    "https://user@host.test",
    "https://@host.test",
    "https://host.test/#",
    "https://host.test/?",
    "https://host.test//",
    "https://host.test/other",
    "https://host.test/../",
    "https://host.test\\",
  ])
    expect(() => hubOrigin(bad)).toThrow();
  expect(hubOrigin("https://HUB.example.test:443/")).toBe(
    "https://hub.example.test",
  );
  expect(hubHostPattern(origin)).toBe("https://hub.example.test/*");
  const request = vi.fn(async () => response(identity, 201));
  const hub = new HubTransport(request);
  const input = { origin, displayName: "Test", code: "C".repeat(43) };
  await expect(
    hub.pair({ ...input, origin: "http://hub.example.test" }),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await expect(hub.pair(input)).resolves.toEqual(identity);
  expect(request).toHaveBeenCalledWith(
    new URL("/v1/pair", origin),
    expect.objectContaining({
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify({
        code: input.code,
        displayName: input.displayName,
      }),
    }),
  );
});

it("only pairs and sends explicitly approved notes after epoch reconciliation", async () => {
  const db = create();
  const id = await pair(db);
  let approved = await db.save({ ...demoMemory, id: "private-A" }, 0);
  for (let revision = 1; revision < 7; revision++) {
    approved = await db.save(
      change(approved, `Version ${revision + 1}`),
      revision,
    );
  }
  await db.save({ ...demoMemory, id: "private-B" }, 0);
  await db.approve(id, approved.id, approved.revision);
  const calls: string[] = [];
  const sent: SyncOperation[] = [];
  const client = clientFor(db, async (input, init) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname.endsWith("push")) {
      const op = JSON.parse(String(init?.body)) as SyncOperation;
      sent.push(op);
      return response(receipt(op, "9007199254740993"));
    }
    if (url.searchParams.get("vaultEpoch") === "0")
      return response({ ok: false, code: "STALE", vaultEpoch: 9 }, 409);
    expect(url.searchParams.get("after")).toBe("0");
    return response(empty(9));
  });
  client.wake();
  await finish(client);
  expect(calls).toEqual([]);
  expect(JSON.stringify(await db.syncStatus(false))).not.toContain(
    identity.token,
  );
  await db.setConnection(id, "enable");
  client.wake();
  await finish(client);
  expect(calls).toEqual([
    "/v1/sync/pull",
    "/v1/sync/pull",
    "/v1/sync/push",
    "/v1/sync/pull",
  ]);
  expect(sent).toEqual([
    expect.objectContaining({
      noteId: approved.id,
      memory: approved,
      deviceId: identity.deviceId,
      vaultEpoch: 9,
      baseRevision: 0,
    }),
  ]);
  expect(await read(db)).toMatchObject({
    cursor: "0",
    initialized: true,
    vaultEpoch: 9,
  });
  expect(await db.noteSync.get([id, approved.id])).toMatchObject({
    localRevision: 7,
    hubRevision: 1,
  });
});

it.each([false, true])(
  "keeps the frozen request across response loss and preserves the later intent (deletion=%s)",
  async (deletion) => {
    const db = create();
    const id = await prepare(db);
    const note = await db.save(demoMemory, 0);
    await db.approve(id, note.id, note.revision);
    const sent = Promise.withResolvers<SyncOperation>();
    const release = Promise.withResolvers<void>();
    const first = clientFor(db, async (input, init) => {
      if (String(input).includes("/pull")) return response(empty());
      sent.resolve(JSON.parse(String(init?.body)));
      await release.promise;
      throw new Error("Connection closed after sending");
    });
    first.wake();
    const original = await sent.promise;
    if (deletion) await db.forget(note.id, note.revision);
    else await db.save(change(note, "Second edit"), note.revision);
    release.resolve();
    await finish(first);
    expect((await read(db)).retryAt).toBeGreaterThan(Date.now());
    db.close();
    await db.open();
    const replayed: SyncOperation[] = [];
    await db.setConnection(id, "retry");
    const reopened = clientFor(db, async (input, init) => {
      if (String(input).includes("/pull")) return response(empty());
      const op = JSON.parse(String(init?.body)) as SyncOperation;
      replayed.push(op);
      return response(receipt(op, String(replayed.length)));
    });
    reopened.wake();
    await finish(reopened);
    expect(replayed[0]).toEqual(original);
    expect(replayed[1]).toMatchObject({
      baseRevision: 1,
      memory: { revision: 2, deleted: deletion },
    });
    expect(replayed[1]!.opId).not.toBe(original.opId);
    if (deletion)
      expect(replayed[1]!.memory).toMatchObject({ markdown: "", facts: [] });
    expect(await db.outbox.count()).toBe(0);
    expect(await db.noteSync.get([id, note.id])).toMatchObject({
      localRevision: 2,
      hubRevision: 2,
    });
  },
);

it("retries the very same payload if an accepted push fails its local receipt transaction", async () => {
  const db = create();
  const id = await prepare(db);
  const note = await db.save(demoMemory, 0);
  await db.approve(id, note.id, 1);
  const fault = () => {
    throw new Error("receipt write interrupted");
  };
  db.noteSync.hook("updating", fault);
  const operations: SyncOperation[] = [];
  const client = clientFor(db, async (input, init) => {
    if (String(input).includes("/pull")) return response(empty());
    const op = JSON.parse(String(init?.body)) as SyncOperation;
    operations.push(op);
    return response(receipt(op));
  });
  client.wake();
  await finish(client);
  expect(await db.outbox.count()).toBe(1);
  expect(await db.noteSync.get([id, note.id])).toMatchObject({
    hubRevision: 0,
  });
  expect(await read(db)).toMatchObject({ retryReason: "local" });
  db.noteSync.hook("updating").unsubscribe(fault);
  await db.setConnection(id, "retry");
  client.wake();
  await finish(client);
  expect(operations).toEqual([operations[0], operations[0]]);
  expect(await db.outbox.count()).toBe(0);
});

it.each(["projection", "candidate", "cursor"])(
  "rolls back a pull on %s write failure",
  async (phase) => {
    const db = create();
    const id = await prepare(db);
    const local = await db.save(demoMemory, 0);
    const remote = { ...local, revision: 3, id: "from-hub" };
    const fault = () => {
      throw new Error("simulated write error");
    };
    if (phase === "projection") db.projections.hook("creating", fault);
    if (phase === "candidate") db.syncConflicts.hook("creating", fault);
    if (phase === "cursor") db.hubConnections.hook("updating", fault);
    const page: SyncPullResult = {
      ...empty(0, "9007199254740993"),
      changes: [
        {
          seq: "9007199254740992",
          memory: remote,
          noteId: remote.id,
          updatedBy: otherDevice,
        },
        {
          seq: "9007199254740993",
          memory: { ...local, revision: 4 },
          noteId: local.id,
          updatedBy: otherDevice,
        },
      ],
    };
    await expect(db.applyPull((await db.syncLease())!, page)).rejects.toThrow();
    expect(await db.list()).toEqual([local]);
    expect(await db.projections.count()).toBe(local.facts.length);
    expect(await db.syncConflicts.count()).toBe(0);
    expect(await db.noteSync.where("connectionId").equals(id).count()).toBe(0);
    expect((await read(db)).cursor).toBe("0");
  },
);

it("holds same-ID collisions and dirty edits while continuing to update clean mirrors", async () => {
  const db = create();
  const id = await prepare(db);
  const local = await db.save(demoMemory, 0);
  const memory = { ...local, revision: 8, id: "downloaded" };
  await db.applyPull((await db.syncLease())!, pageFor(memory, "10"));
  expect(await db.notes.get(memory.id)).toMatchObject({ revision: 1 });
  await db.applyPull(
    (await db.syncLease())!,
    pageFor({ ...memory, revision: 7 }, "11"),
  );
  expect(await db.notes.get(memory.id)).toMatchObject({ revision: 1 });
  expect(await db.noteSync.get([id, memory.id])).toMatchObject({
    hubRevision: 8,
    localRevision: 1,
    downloaded: true,
    updatedBy: otherDevice,
  });
  await db.applyPull(
    (await db.syncLease())!,
    pageFor({ ...local, revision: 3 }, "12"),
  );
  const edit = await db.save(change(memory, "Private local edit"), 1);
  const tombstone = {
    ...memory,
    revision: 9,
    deleted: true,
    markdown: "",
    facts: [],
  };
  await db.applyPull((await db.syncLease())!, pageFor(tombstone, "13"));
  expect(await db.notes.get(memory.id)).toEqual(edit);
  expect(await db.notes.get(local.id)).toEqual(local);
  expect(await db.blockedNoteIds()).toEqual(new Set([local.id, memory.id]));
  expect(await db.syncConflicts.get([id, local.id])).toMatchObject({
    reason: "collision",
  });
  expect(await db.syncConflicts.get([id, memory.id])).toMatchObject({
    reason: "remote-edit",
    candidate: tombstone,
  });
  expect(await db.noteSync.get([id, memory.id])).toMatchObject({
    hubRevision: 8,
  });
  expect(await db.nextPush((await db.syncLease())!, false)).toBeNull();
});

it.each(["pull", "push"])(
  "ignores a late %s response after clearing, even when abort is ignored",
  async (kind) => {
    const db = create();
    const id = await prepare(db);
    const note = await db.save(demoMemory, 0);
    if (kind === "push") await db.approve(id, note.id, note.revision);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const requests: string[] = [];
    const client = clientFor(db, async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push(path);
      if (!path.endsWith(kind)) return response(empty());
      started.resolve();
      await release.promise;
      return path.endsWith("push")
        ? response(receipt(JSON.parse(String(init?.body))))
        : response(pageFor({ ...note, id: "remote" }));
    });
    client.wake();
    await started.promise;
    await db.erase();
    const requestCount = requests.length;
    release.resolve();
    await finish(client);
    db.close();
    await db.open();
    expect(await db.list()).toEqual([]);
    for (const table of [
      db.notes,
      db.projections,
      db.tasks,
      db.noteSync,
      db.syncConflicts,
      db.outbox,
    ])
      expect(await table.count()).toBe(0);
    expect(await db.meta.get("vaultEpoch")).toMatchObject({ value: 1 });
    expect(await read(db)).toMatchObject({
      status: "disabled",
      cursor: "0",
      vaultEpoch: 0,
    });
    expect(requests).toHaveLength(requestCount);
  },
);

it("a pause and rapid resume or a new pairing invalidates the previously issued lease", async () => {
  const db = create();
  const id = await prepare(db);
  const first = (await db.syncLease())!;
  await db.setConnection(id, "pause");
  await db.setConnection(id, "enable");
  expect(await db.applyPull(first, empty(0, "1"))).toBeUndefined();
  const second = (await db.syncLease())!;
  const replacement = await pair(db);
  expect(replacement).not.toBe(id);
  expect(await db.applyPull(second, empty(0, "1"))).toBeUndefined();
  expect(await read(db)).toMatchObject({ cursor: "0", status: "disabled" });
});

it.each([
  [401, "authentication", undefined],
  [403, "forbidden", undefined],
  [413, "protocol", undefined],
  [429, "active", "rate"],
  [503, "active", "network"],
])("maps HTTP %s to a durable safe state", async (status, state, reason) => {
  const db = create();
  await prepare(db);
  const client = clientFor(db, async () =>
    response({}, status, { "Retry-After": "360" }),
  );
  client.wake();
  await finish(client);
  expect(await read(db)).toMatchObject({ status: state });
  expect((await read(db)).retryReason).toBe(reason);
  if (status === 429)
    expect((await read(db)).retryAt - Date.now()).toBeGreaterThan(350000);
});

it("stops on permission removal or epoch replacement without discarding queued data", async () => {
  const db = create();
  const id = await prepare(db);
  const note = await db.save(demoMemory, 0);
  await db.approve(id, note.id, note.revision);
  const fetchRequest = vi.fn(async () =>
    response({ ok: false, code: "STALE", vaultEpoch: 1 }, 409),
  );
  const allowed = vi.fn(async () => false);
  const client = clientFor(db, fetchRequest, allowed);
  client.wake();
  await finish(client);
  expect(fetchRequest).not.toHaveBeenCalled();
  expect(await read(db)).toMatchObject({ status: "permission" });
  allowed.mockResolvedValue(true);
  await db.setConnection(id, "enable");
  client.wake();
  await finish(client);
  expect(await read(db)).toMatchObject({ status: "epoch", vaultEpoch: 0 });
  expect(await db.outbox.count()).toBe(1);
});

it("rejects malformed pages before spending the cursor", async () => {
  const db = create();
  await prepare(db);
  const note = await db.save(demoMemory, 0);
  const bad = pageFor(
    { ...note, id: "other", markdown: "" },
    "9007199254740993",
  );
  const client = clientFor(db, async () => response(bad));
  client.wake();
  await finish(client);
  expect(await read(db)).toMatchObject({ status: "protocol", cursor: "0" });
  expect(await db.notes.count()).toBe(1);
});

it("consumes paged decimal cursors beyond the safe integer range without reapplying a repeated mirror", async () => {
  const db = create();
  await prepare(db);
  const saved = await db.save(demoMemory, 0);
  const memory = { ...saved, id: "remote-large", revision: 8 };
  const first = "9007199254740993";
  const last = "9007199254740994";
  const pages = [
    { ...pageFor(memory, first), highWatermark: last, hasMore: true },
    pageFor(memory, last),
    empty(0, last),
  ];
  const after: (string | null)[] = [];
  const client = clientFor(db, async (input) => {
    after.push(new URL(String(input)).searchParams.get("after"));
    return response(pages.shift());
  });
  await db.saveTask({
    schemaVersion: 1,
    id: "task",
    epoch: 3,
    pageId: "page",
    tabId: 1,
    url: "https://form.example.test/",
    status: "authorized",
    proposals: [],
    missing: [],
    authorized: true,
  });
  client.wake();
  await finish(client);
  client.wake();
  await finish(client);
  expect(after).toEqual(["0", first, last]);
  expect((await read(db)).cursor).toBe(last);
  expect(await db.notes.get(memory.id)).toMatchObject({ revision: 1 });
  expect(await db.tasks.get("task")).toMatchObject({
    epoch: 4,
    authorized: false,
    status: "paused",
  });
  expect(await db.outbox.count()).toBe(0);
});

it("keeps a single-note STALE local and lets an unrelated approval send", async () => {
  const db = create();
  const id = await prepare(db);
  const first = await db.save(demoMemory, 0);
  await db.approve(id, first.id, first.revision);
  const initial = (await db.syncLease())!;
  const firstPush = await db.nextPush(initial, false);
  if (!firstPush || !("operation" in firstPush))
    throw new Error("Expected a frozen operation");
  await db.confirmPush(initial, firstPush, receipt(firstPush.operation));
  await db.save(change(first, "Local edit"), first.revision);
  const second = await db.save({ ...demoMemory, id: "unrelated" }, 0);
  await db.approve(id, second.id, second.revision);
  const pushed: string[] = [];
  const client = clientFor(db, async (input, init) => {
    if (!String(input).endsWith("/push")) return response(empty());
    const op = JSON.parse(String(init?.body)) as SyncOperation;
    pushed.push(op.noteId);
    return op.noteId === first.id
      ? response(
          {
            ok: false,
            code: "STALE",
            opId: op.opId,
            noteId: op.noteId,
            currentRevision: 0,
          },
          409,
        )
      : response(receipt(op));
  });
  client.wake();
  await finish(client);
  client.wake();
  await finish(client);
  expect(pushed.toSorted()).toEqual([first.id, second.id].toSorted());
  expect(await db.syncConflicts.get([id, first.id])).toMatchObject({
    reason: "stale",
    currentRevision: 0,
  });
  expect(await db.noteSync.get([id, first.id])).toMatchObject({
    hubRevision: 1,
  });
  expect(await db.noteSync.get([id, second.id])).toMatchObject({
    hubRevision: 1,
  });
  expect(await read(db)).toMatchObject({ status: "active" });
});
