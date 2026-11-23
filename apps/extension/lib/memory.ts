import Dexie, { type Table } from "dexie";
import {
  validateMemory,
  canonicalJson,
  validateTask,
  type Fact,
  type Memory,
  type Task,
  type SyncOperation,
  type SyncNoteResult,
  type SyncPullResult,
  type SyncPushResult,
} from "@paperbridge/contracts";
import { validPushBytes } from "./hub-transport";
import { eligible, evidencedFact } from "@paperbridge/core";
import {
  extractionRevision,
  type ExtractedChoice,
  type ExtractedExisting,
  type ExtractedSaveResult,
} from "./extracted-memory";
import { type ProtectedStorage, vaultTable } from "./protected-storage";
import type {
  FrozenOperation,
  PendingOperation,
  EpochReview,
  ReviewDecision,
  SyncReview,
  HubConnection,
  NoteSync,
  OutboxEntry,
  PairIdentity,
  SyncConflict,
  SyncLease,
  SyncStatus,
} from "./sync-types";

const markdownFor = (facts: Fact[]) =>
  `# Memory\n\n\`\`\`json\n${JSON.stringify(facts, null, 2)}\n\`\`\`\n`;

export class MemoryStore extends Dexie {
  notes!: Table<Memory, string>;
  projections!: Table<{ id: string; noteId: string; fact: Fact }, string>;
  tasks!: Table<Task, string>;
  outbox!: Table<OutboxEntry, string>;
  hubConnections!: Table<HubConnection, string>;
  noteSync!: Table<NoteSync, [string, string]>;
  syncConflicts!: Table<SyncConflict, [string, string]>;
  meta!: Table<{ id: string; value: number }, string>;
  constructor(name = "paperbridge", protection?: ProtectedStorage) {
    super(name);
    this.version(1).stores({ notes: "id,revision", tasks: "id" });
    this.version(2)
      .stores({
        notes: "id,revision",
        tasks: "id",
        projections: "id,noteId",
        outbox: "opId,noteId",
        meta: "id",
      })
      .upgrade(async (tx) => {
        for (const note of await tx.table("notes").toArray()) {
          if (!validateMemory(note)) throw new Error("INVALID_INPUT");
          await tx.table("notes").put({
            ...note,
            markdown: note.deleted ? "" : markdownFor(note.facts),
          });
          if (!note.deleted)
            for (const fact of note.facts)
              await tx
                .table("projections")
                .put({ id: `${note.id}:${fact.id}`, noteId: note.id, fact });
        }
      });
    this.version(3)
      .stores({
        hubConnections: "id",
        noteSync: "[connectionId+noteId],connectionId,noteId",
        syncConflicts: "[connectionId+noteId],connectionId,noteId",
        outbox: "opId,noteId,connectionId",
      })
      .upgrade((tx) =>
        tx
          .table("outbox")
          .toCollection()
          .modify((old: SyncOperation, ctx: { value: OutboxEntry }) => {
            ctx.value = {
              stage: "unbound",
              kind: "push",
              opId: old.opId,
              noteId: old.noteId,
              memory: old.memory,
            };
          }),
      );
    this.version(4)
      .stores({})
      .upgrade((tx) =>
        tx.table("outbox").toCollection().modify({ kind: "push" }),
      );
    if (protection) {
      this.version(5).stores({ [vaultTable]: "id" });
      this.use(protection.middleware());
    }
  }

  private syncTransaction<T>(work: () => Promise<T>) {
    return this.transaction(
      "rw",
      [
        this.notes,
        this.projections,
        this.tasks,
        this.outbox,
        this.meta,
        this.hubConnections,
        this.noteSync,
        this.syncConflicts,
      ],
      work,
    );
  }

  private async metaValue(id: string) {
    return (await this.meta.get(id))?.value ?? 0;
  }

  private async advanceFence() {
    const fence = (await this.metaValue("syncFence")) + 1;
    await this.meta.put({ id: "syncFence", value: fence });
    return fence;
  }

  async list() {
    return (await this.notes.toArray()).filter((n) => !n.deleted);
  }

  extractionGeneration() {
    return this.metaValue("vaultEpoch");
  }

  async saveExtraction(
    input: Memory,
    generation: number,
    choice?: ExtractedChoice,
  ): Promise<ExtractedSaveResult> {
    if (
      !validateMemory(input) ||
      input.deleted ||
      input.facts.length < 1 ||
      input.facts.length > 20 ||
      input.facts.some((fact) => !evidencedFact(fact)) ||
      new Set(input.facts.map((fact) => fact.id)).size !== input.facts.length
    )
      throw new Error("Invalid extracted facts.");
    return this.syncTransaction(async () => {
      if (generation !== (await this.extractionGeneration()))
        throw new Error("Memory was reset. Select the document again.");
      const notes = await this.list();
      if (await this.notes.get(input.id))
        throw new Error("Import already saved.");
      const sharedIds = new Set(
        (await this.noteSync.toArray()).map((mapping) => mapping.noteId),
      );
      const facts: Fact[] = [];
      const conflicts: ExtractedSaveResult["conflicts"] = [];
      const keys = new Set(input.facts.map((fact) => fact.key));
      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      if (choice && (keys.size !== 1 || !keys.has(choice.key)))
        throw new Error("Invalid conflict choice.");
      for (const key of keys) {
        const incoming = [
          ...new Map(
            input.facts
              .filter((fact) => fact.key === key)
              .map((fact) => [fact.value.trim(), fact]),
          ).values(),
        ];
        const { context, validUntil } = incoming[0]!;
        if (incoming.some((fact) => fact.context !== context || fact.validUntil !== validUntil))
          throw new Error("Import one scope per field.");
        const historical = validUntil !== "" && validUntil < today;
        const existing: ExtractedExisting[] = notes.flatMap((note) =>
          note.facts
            .filter(
              (fact) =>
                fact.key === key && fact.context === context && (historical
                  ? fact.validUntil === validUntil && evidencedFact(fact)
                  : eligible({ ...fact, conflict: false }, today, context)),
            )
            .map((fact) => ({
              noteId: note.id,
              fact,
              shared: sharedIds.has(note.id),
            })),
        );
        if (!choice) {
          const values = new Set(
            [...incoming, ...existing.map((item) => item.fact)].map((fact) =>
              fact.value.trim(),
            ),
          );
          if (values.size > 1 || existing.some(({ fact }) => fact.conflict))
            conflicts.push({ key, incoming, existing });
          else if (existing.length === 0)
            facts.push({ ...incoming[0]!, conflict: false });
          continue;
        }
        if (choice.revision !== extractionRevision(existing))
          throw new Error(
            "Memory changed. Import the file again to review the latest values.",
          );
        const selected = incoming.find((fact) => fact.id === choice.factId);
        const kept = existing.find(({ fact }) => fact.id === choice.factId);
        if (!selected && !kept) throw new Error("Invalid conflict choice.");
        const affected = existing.filter(
          ({ fact }) => !kept || fact.id !== kept.fact.id || fact.conflict,
        );
        if (affected.some(({ shared }) => shared))
          throw new Error(
            "Resolve the shared memory in Hub settings before replacing it locally.",
          );
        for (const note of notes.filter((note) =>
          affected.some((item) => item.noteId === note.id),
        )) {
          const affectedIds = new Set(affected.filter((item) => item.noteId === note.id).map(({ fact }) => fact.id));
          const revised = note.facts.map((fact) =>
            affectedIds.has(fact.id)
              ? {
                  ...fact,
                  confirmed: fact.id === kept?.fact.id,
                  conflict: false,
                }
              : fact,
          );
          await this.putNote({
            ...note,
            revision: note.revision + 1,
            facts: revised,
            markdown: markdownFor(revised),
            updatedAt: now,
          });
        }
        if (selected) facts.push({ ...selected, conflict: false });
      }
      if (facts.length)
        await this.putNote({
          ...input,
          revision: 1,
          facts,
          markdown: markdownFor(facts),
          updatedAt: now,
        });
      if (facts.length || choice) await this.invalidateTasks();
      return { saved: facts.length, conflicts };
    });
  }

  async save(input: Memory, expectedRevision: number): Promise<Memory> {
    if (
      !validateMemory(input) ||
      new Set(input.facts.map((f) => f.id)).size !== input.facts.length
    )
      throw new Error("INVALID_INPUT");
    return this.syncTransaction(async () => {
      const old = await this.notes.get(input.id);
      if ((old?.revision ?? 0) !== expectedRevision)
        throw new Error("CONFLICT");
      const facts = input.deleted ? [] : input.facts;
      // Canonical Markdown contains the structured facts; projection can be discarded.
      const note: Memory = {
        ...input,
        facts,
        revision: expectedRevision + 1,
        updatedAt: new Date().toISOString(),
        markdown: input.deleted ? "" : markdownFor(facts),
      };
      await this.putNote(note);
      const connection = await this.hubConnections.get("active");
      if (
        connection &&
        (await this.noteSync.get([connection.connectionId, note.id]))
      ) {
        await this.queueIntent(connection.connectionId, note);
      } else {
        // Upgraded intents remain local. A deletion replaces their older private snapshots.
        const unbound = this.outbox
          .where("noteId")
          .equals(note.id)
          .and((entry) => entry.stage === "unbound");
        const prior = await unbound.first();
        await unbound.delete();
        if (note.deleted && prior) {
          await this.outbox.add({
            stage: "unbound",
            kind: "push",
            opId: prior.opId,
            noteId: note.id,
            memory: note,
          });
        }
      }
      if (note.deleted) {
        await this.outbox
          .where("noteId")
          .equals(note.id)
          .and(
            (entry) =>
              entry.stage === "pending" &&
              entry.connectionId !== connection?.connectionId,
          )
          .delete();
        // A local deletion must also discard the candidate's private values.
        await this.syncConflicts
          .where("noteId")
          .equals(note.id)
          .modify((conflict) => {
            delete conflict.candidate;
          });
      }
      await this.invalidateTasks();
      return note;
    });
  }

  private async putNote(note: Memory) {
    await this.notes.put(note);
    await this.projections.where("noteId").equals(note.id).delete();
    await this.projections.bulkPut(
      note.facts.map((fact) => ({
        id: `${note.id}:${fact.id}`,
        noteId: note.id,
        fact,
      })),
    );
  }

  async restoreProtectedNotes(notes: Memory[]) {
    await this.syncTransaction(async () => {
      const existing = await Promise.all(this.tables.filter((table) => table.name !== vaultTable)
        .map((table) => table.count()));
      if (existing.some(Boolean)) throw new Error("Restore requires a fresh, empty PaperBridge profile.");
      for (const note of notes) await this.putNote(note);
    });
  }

  private async invalidateTasks() {
    await this.tasks.toCollection().modify((task) => {
      task.epoch++;
      if (task.status !== "cancelled" && task.status !== "done")
        task.status = "paused";
      task.authorized = false;
      task.proposals = [];
      if (task.progress) {
        task.progress.current.inspected = false;
        task.progress.current.pendingCount = 0;
      }
    });
  }

  private async queueIntent(connectionId: string, memory: Memory) {
    const conflict = await this.syncConflicts.get([connectionId, memory.id]);
    const decision = conflict?.resolutionOpId
      ? await this.outbox.get(conflict.resolutionOpId)
      : undefined;
    if (decision?.stage === "pending" && decision.baseRevision !== undefined) {
      const live = await this.hubConnections.get("active");
      if (live?.connectionId === connectionId && live.vaultEpoch !== undefined)
        await this.outbox.put(
          this.freeze(live, decision, decision.baseRevision),
        );
    }
    await this.outbox
      .where("noteId")
      .equals(memory.id)
      .and(
        (entry) =>
          entry.stage === "unbound" ||
          (entry.stage === "pending" && entry.connectionId === connectionId),
      )
      .delete();
    await this.outbox.add({
      stage: "pending",
      kind: "push",
      connectionId,
      memory,
      opId: crypto.randomUUID(),
      noteId: memory.id,
    });
    await this.hubConnections.update("active", { hasMore: true });
  }

  private freeze(
    live: HubConnection,
    pending: PendingOperation,
    baseRevision: number,
  ): FrozenOperation {
    return {
      stage: "frozen",
      kind: pending.kind,
      connectionId: live.connectionId,
      opId: pending.opId,
      noteId: pending.noteId,
      operation: {
        schemaVersion: 1,
        opId: pending.opId,
        noteId: pending.noteId,
        deviceId: live.deviceId,
        vaultEpoch: live.vaultEpoch!,
        baseRevision,
        memory: pending.memory,
      },
    };
  }

  async forget(id: string, revision: number) {
    const note = await this.notes.get(id);
    if (!note) throw new Error("STALE");
    return this.save({ ...note, deleted: true }, revision);
  }
  async erase() {
    await this.syncTransaction(async () => {
      const generation = await this.metaValue("vaultEpoch");
      await Promise.all([
        this.notes.clear(),
        this.projections.clear(),
        this.tasks.clear(),
        this.outbox.clear(),
        this.noteSync.clear(),
        this.syncConflicts.clear(),
      ]);
      await this.meta.put({ id: "vaultEpoch", value: generation + 1 });
      await this.advanceFence();
      await this.hubConnections.update("active", {
        status: "disabled",
        cursor: "0",
        initialized: false,
        hasMore: true,
        attempts: 0,
        retryAt: 0,
        retryReason: undefined,
      });
    });
  }

  async beginPair() {
    return this.transaction(
      "rw",
      [this.meta, this.hubConnections],
      async () => {
        if (
          (await this.hubConnections.get("active"))?.observedEpoch !== undefined
        )
          throw new Error("STALE");
        return this.advanceFence();
      },
    );
  }

  async finishPair(
    fence: number,
    config: { origin: string; displayName: string },
    identity: PairIdentity,
  ) {
    return this.transaction(
      "rw",
      [this.meta, this.hubConnections],
      async () => {
        if (fence !== (await this.metaValue("syncFence"))) return false;
        await this.hubConnections.put({
          id: "active",
          connectionId: crypto.randomUUID(),
          origin: config.origin,
          displayName: config.displayName,
          ...identity,
          status: "disabled",
          initialized: false,
          cursor: "0",
          hasMore: true,
          attempts: 0,
          retryAt: 0,
        });
        await this.advanceFence();
        return true;
      },
    );
  }

  async setConnection(
    connectionId: string,
    action: "enable" | "pause" | "retry" | "permission",
  ) {
    return this.transaction(
      "rw",
      [this.meta, this.hubConnections],
      async () => {
        const live = await this.hubConnections.get("active");
        if (live?.connectionId !== connectionId) throw new Error("STALE");
        if (live.observedEpoch !== undefined) {
          if (action === "permission" || action === "pause") return;
          throw new Error("STALE");
        }
        if (action === "pause" || action === "permission") {
          if (live.status !== "active" && action === "pause") {
            await this.advanceFence();
            return;
          }
        } else if (
          (action === "retry" && live.status !== "active") ||
          !["active", "paused", "disabled", "permission"].includes(live.status)
        ) {
          throw new Error(
            "This Hub connection needs attention before it can sync.",
          );
        }
        const status =
          action === "permission"
            ? "permission"
            : action === "pause"
              ? "paused"
              : Date.parse(live.tokenExpiresAt) <= Date.now()
                ? "authentication"
                : "active";
        await this.advanceFence();
        await this.hubConnections.update("active", {
          status,
          ...(status === "active" && live.retryReason !== "rate"
            ? { retryAt: 0 }
            : {}),
        });
      },
    );
  }

  async approve(connectionId: string, noteId: string, revision: number) {
    return this.syncTransaction(async () => {
      const connection = await this.hubConnections.get("active");
      const note = await this.notes.get(noteId);
      if (
        connection?.connectionId !== connectionId ||
        connection.observedEpoch !== undefined ||
        (!connection.initialized && connection.vaultEpoch !== undefined) ||
        !note ||
        note.deleted ||
        note.revision !== revision
      )
        throw new Error("STALE");
      if (await this.syncConflicts.where("noteId").equals(noteId).count())
        throw new Error("Review the synchronization conflict first.");
      if (await this.noteSync.get([connectionId, noteId])) return;
      await this.noteSync.add({
        connectionId,
        noteId,
        hubRevision: 0,
        localRevision: 0,
      });
      await this.queueIntent(connectionId, note);
    });
  }

  async blockedNoteIds() {
    const ids = new Set(
      (await this.syncConflicts.toCollection().primaryKeys()).map(
        ([, id]) => id,
      ),
    );
    const live = await this.hubConnections.get("active");
    if (live?.observedEpoch !== undefined)
      for (const [, id] of await this.noteSync
        .where("connectionId")
        .equals(live.connectionId)
        .primaryKeys())
        ids.add(id);
    return ids;
  }

  private async epochReview(
    live: HubConnection,
  ): Promise<EpochReview | undefined> {
    if (live.observedEpoch === undefined || live.vaultEpoch === undefined)
      return;
    const scope: EpochReview["scope"] = [];
    for (const [, id] of await this.noteSync
      .where("connectionId")
      .equals(live.connectionId)
      .primaryKeys())
      scope.push([id, (await this.notes.get(id))?.revision ?? 0]);
    return {
      connectionId: live.connectionId,
      generation: await this.metaValue("vaultEpoch"),
      vaultEpoch: live.vaultEpoch,
      observedEpoch: live.observedEpoch,
      scope,
    };
  }

  async observeEpoch(lease: SyncLease, observedEpoch: number) {
    return this.withLease(lease, async (live) => {
      if (live.vaultEpoch === undefined || live.vaultEpoch === observedEpoch)
        return false;
      await this.advanceFence();
      await this.invalidateTasks();
      await this.hubConnections.update("active", {
        status: "epoch",
        observedEpoch,
      });
      return true;
    });
  }

  async acceptEpoch(review: EpochReview) {
    return this.syncTransaction(async () => {
      const live = await this.hubConnections.get("active");
      const current = live && (await this.epochReview(live));
      if (!current || canonicalJson(review) !== canonicalJson(current))
        throw new Error("STALE");
      for (const [id] of current.scope) {
        await this.notes.delete(id);
        await this.projections.where("noteId").equals(id).delete();
        await this.syncConflicts.where("noteId").equals(id).delete();
      }
      await this.outbox
        .where("connectionId")
        .equals(current.connectionId)
        .delete();
      await this.syncConflicts
        .where("connectionId")
        .equals(current.connectionId)
        .delete();
      await this.noteSync
        .where("connectionId")
        .equals(current.connectionId)
        .delete();
      await this.invalidateTasks();
      await this.meta.put({ id: "vaultEpoch", value: current.generation + 1 });
      await this.advanceFence();
      await this.hubConnections.update("active", {
        status: "disabled",
        vaultEpoch: current.observedEpoch,
        observedEpoch: undefined,
        cursor: "0",
        initialized: false,
        hasMore: true,
        attempts: 0,
        retryAt: 0,
        retryReason: undefined,
      });
      return true;
    });
  }

  async syncStatus(running: boolean): Promise<SyncStatus> {
    const live = await this.hubConnections.get("active");
    const entries = await this.outbox.toArray();
    const conflicts = await this.syncConflicts.toArray();
    const tombstones: NonNullable<SyncStatus["tombstones"]> = [];
    const notes: SyncStatus["notes"] = Object.create(null);
    if (!live)
      return {
        pending: 0,
        previousPending: entries.length,
        running,
        notes,
        conflicts,
      };
    const {
      connectionId,
      origin,
      deviceId,
      displayName,
      tokenExpiresAt,
      status,
      initialized,
      hasMore,
      retryAt,
      retryReason,
    } = live;
    const associated = await this.noteSync
      .where("connectionId")
      .equals(connectionId)
      .toArray();
    const localNotes = await this.notes.bulkGet(
      associated.map((row) => row.noteId),
    );
    for (const [index, row] of associated.entries()) {
      notes[row.noteId] = {
        approved: true,
        updatedBy: row.updatedBy,
        downloaded: row.downloaded,
      };
      if (
        live.status === "active" &&
        localNotes[index]?.deleted &&
        !conflicts.some(
          (conflict) =>
            conflict.connectionId === connectionId &&
            conflict.noteId === row.noteId,
        )
      )
        tombstones.push({
          connectionId,
          noteId: row.noteId,
          currentRevision: row.hubRevision,
        });
    }
    const pending = entries.filter(
      (entry) =>
        entry.stage !== "unbound" && entry.connectionId === connectionId,
    ).length;
    return {
      connection: {
        connectionId,
        origin,
        deviceId,
        displayName,
        tokenExpiresAt,
        status,
        initialized,
        hasMore,
        retryAt,
        retryReason,
      },
      pending,
      previousPending: entries.length - pending,
      running,
      notes,
      conflicts,
      tombstones,
      epochReview: await this.epochReview(live),
    };
  }

  async syncLease(): Promise<SyncLease | undefined> {
    return this.transaction("r", [this.hubConnections, this.meta], async () => {
      const connection = await this.hubConnections.get("active");
      if (connection?.status !== "active") return;
      return {
        connection,
        generation: await this.metaValue("vaultEpoch"),
        fence: await this.metaValue("syncFence"),
      };
    });
  }

  private async withLease<T>(
    lease: SyncLease,
    work: (live: HubConnection) => Promise<T>,
  ) {
    return this.syncTransaction(async () => {
      const live = await this.hubConnections.get("active");
      if (
        live?.status !== "active" ||
        live.connectionId !== lease.connection.connectionId ||
        lease.generation !== (await this.metaValue("vaultEpoch")) ||
        lease.fence !== (await this.metaValue("syncFence")) ||
        live.vaultEpoch !== lease.connection.vaultEpoch ||
        live.cursor !== lease.connection.cursor
      )
        return;
      return work(live);
    });
  }

  async storeSyncStatus(
    lease: SyncLease,
    update: Partial<
      Pick<
        HubConnection,
        "status" | "vaultEpoch" | "attempts" | "retryAt" | "retryReason"
      >
    >,
  ) {
    return this.withLease(lease, async () => {
      await this.hubConnections.update("active", update);
      return true;
    });
  }

  async nextPush(lease: SyncLease, frozenOnly: boolean) {
    return this.withLease(
      lease,
      async (live): Promise<FrozenOperation | { blocked: true } | null> => {
        if (!live.initialized || live.vaultEpoch === undefined) return null;
        const conflicts = await this.syncConflicts.toArray();
        const allowed = (entry: OutboxEntry) => {
          const matches = conflicts.filter(
            (conflict) => conflict.noteId === entry.noteId,
          );
          return matches.every(
            (conflict) =>
              conflict.connectionId === live.connectionId &&
              conflict.resolutionOpId === entry.opId,
          );
        };
        const entries = await this.outbox
          .where("connectionId")
          .equals(live.connectionId)
          .toArray();
        const frozen = entries.find(
          (entry): entry is FrozenOperation =>
            entry.stage === "frozen" && allowed(entry),
        );
        if (frozen || frozenOnly) return frozen ?? null;
        for (const pending of entries) {
          if (pending.stage !== "pending" || !allowed(pending)) continue;
          const mapping = await this.noteSync.get([
            live.connectionId,
            pending.noteId,
          ]);
          if (!mapping) continue;
          const record = this.freeze(
            live,
            pending,
            pending.baseRevision ?? mapping.hubRevision,
          );
          if (!validPushBytes(record.operation)) {
            await this.syncConflicts.put({
              connectionId: live.connectionId,
              noteId: pending.noteId,
              reason: "invalid",
            });
            await this.invalidateTasks();
            return { blocked: true };
          }
          await this.outbox.put(record);
          return record;
        }
        return null;
      },
    );
  }

  async confirmPush(
    lease: SyncLease,
    frozen: FrozenOperation,
    result: SyncPushResult,
  ) {
    return this.withLease(lease, async (live) => {
      const record = await this.outbox.get(frozen.opId);
      const key: [string, string] = [live.connectionId, frozen.noteId];
      const row = await this.noteSync.get(key);
      if (
        record?.stage !== "frozen" ||
        record.connectionId !== live.connectionId ||
        record.kind !== frozen.kind ||
        canonicalJson(record.operation) !== canonicalJson(frozen.operation) ||
        !row ||
        result.opId !== record.opId ||
        result.noteId !== record.noteId ||
        result.vaultEpoch !== live.vaultEpoch ||
        result.serverRevision !== record.operation.baseRevision + 1
      )
        return false;
      if (result.serverRevision >= row.hubRevision)
        await this.noteSync.put({
          ...row,
          hubRevision: result.serverRevision,
          updatedBy: live.deviceId,
          localRevision: record.operation.memory.revision,
        });
      await this.outbox.delete(record.opId);
      const conflict = await this.syncConflicts.get(key);
      if (conflict?.resolutionOpId === record.opId) {
        const local = await this.notes.get(record.noteId);
        if (
          local?.revision === record.operation.memory.revision &&
          Math.max(conflict.currentRevision ?? 0, row.hubRevision) <=
            result.serverRevision
        )
          await this.syncConflicts.delete(key);
        else
          await this.syncConflicts.update(key, { resolutionOpId: undefined });
      }
      await this.hubConnections.update("active", {
        attempts: 0,
        retryAt: 0,
        retryReason: undefined,
        hasMore: true,
      });
      return true;
    });
  }

  async blockPush(
    lease: SyncLease,
    frozen: FrozenOperation,
    reason: SyncConflict["reason"],
    currentRevision?: number,
  ) {
    return this.withLease(lease, async (live) => {
      const record = await this.outbox.get(frozen.opId);
      if (
        record?.stage !== "frozen" ||
        record.connectionId !== live.connectionId ||
        record.kind !== frozen.kind ||
        canonicalJson(record.operation) !== canonicalJson(frozen.operation)
      )
        return false;
      const key: [string, string] = [live.connectionId, record.noteId];
      const prior = await this.syncConflicts.get(key);
      await this.outbox.delete(record.opId);
      await this.syncConflicts.put({
        ...prior,
        connectionId: live.connectionId,
        noteId: record.noteId,
        reason,
        currentRevision: Math.max(
          currentRevision ?? 0,
          prior?.currentRevision ?? 0,
        ),
        resolutionOpId:
          prior?.resolutionOpId === record.opId
            ? undefined
            : prior?.resolutionOpId,
      });
      await this.hubConnections.update("active", {
        attempts: 0,
        retryAt: 0,
        retryReason: undefined,
        hasMore: true,
      });
      await this.invalidateTasks();
      return true;
    });
  }

  async applyPull(lease: SyncLease, page: SyncPullResult) {
    return this.withLease(lease, async (live) => {
      if ((live.vaultEpoch ?? 0) !== page.vaultEpoch) return;
      let changed = false;
      for (const { noteId, memory, updatedBy } of page.changes) {
        const key: [string, string] = [live.connectionId, noteId];
        const mapping = await this.noteSync.get(key);
        const conflict = await this.syncConflicts.get(key);
        if (
          memory.revision <=
            Math.max(
              mapping?.hubRevision ?? 0,
              conflict?.candidate?.revision ?? 0,
            ) ||
          memory.revision < (conflict?.currentRevision ?? 0)
        )
          continue;
        const old = await this.notes.get(noteId);
        const dirty =
          old && (!mapping || old.revision !== mapping.localRevision);
        if (conflict || dirty) {
          await this.syncConflicts.put({
            ...conflict,
            connectionId: live.connectionId,
            noteId,
            reason:
              conflict?.reason ??
              (mapping?.hubRevision ? "remote-edit" : "collision"),
            currentRevision: memory.revision,
            candidate: old?.deleted && !memory.deleted ? undefined : memory,
            updatedBy,
          });
        } else {
          const revision = (old?.revision ?? 0) + 1;
          await this.putNote({ ...memory, revision });
          if (memory.deleted) await this.removeDeletedIntents(noteId);
          await this.noteSync.put({
            connectionId: live.connectionId,
            noteId,
            hubRevision: memory.revision,
            localRevision: revision,
            updatedBy,
            downloaded: mapping?.downloaded ?? true,
          });
        }
        changed = true;
      }
      if (changed) await this.invalidateTasks();
      await this.hubConnections.update("active", {
        vaultEpoch: page.vaultEpoch,
        cursor: page.nextCursor,
        hasMore: page.hasMore,
        initialized: live.initialized || !page.hasMore,
        attempts: 0,
        retryAt: 0,
        retryReason: undefined,
      });
      return { changed };
    });
  }

  async frozenForReview(lease: SyncLease, noteId: string) {
    return this.withLease(lease, async (live) => {
      const key: [string, string] = [live.connectionId, noteId];
      if (
        !(await this.syncConflicts.get(key)) &&
        !(
          (await this.notes.get(noteId))?.deleted &&
          (await this.noteSync.get(key))
        )
      )
        throw new Error("STALE");
      return (await this.outbox
        .where("noteId")
        .equals(noteId)
        .and(
          (entry) =>
            entry.stage === "frozen" &&
            entry.connectionId === live.connectionId,
        )
        .first()) as FrozenOperation | undefined;
    });
  }

  async openReview(lease: SyncLease, remote: SyncNoteResult) {
    return this.withLease(lease, async (live): Promise<SyncReview> => {
      const { noteId, memory, vaultEpoch } = remote;
      const key: [string, string] = [live.connectionId, noteId];
      const conflict = await this.syncConflicts.get(key);
      const local = await this.notes.get(noteId);
      const mapping = await this.noteSync.get(key);
      if (
        (!conflict && !(local?.deleted && mapping)) ||
        conflict?.resolutionOpId ||
        live.vaultEpoch !== vaultEpoch
      )
        throw new Error("STALE");
      return {
        key: {
          connectionId: live.connectionId,
          generation: lease.generation,
          noteId,
          localRevision: local?.revision ?? 0,
          vaultEpoch,
          hubRevision: memory.revision,
          deleted: memory.deleted,
        },
        local,
        remote,
        approved: !!mapping,
      };
    });
  }

  async resolve(
    lease: SyncLease,
    remote: SyncNoteResult,
    decision: ReviewDecision,
  ) {
    return this.withLease(lease, async (live) => {
      const key: [string, string] = [live.connectionId, remote.noteId];
      const conflict = await this.syncConflicts.get(key);
      const mapping = await this.noteSync.get(key);
      const local = await this.notes.get(remote.noteId);
      const entries = this.outbox
        .where("noteId")
        .equals(remote.noteId)
        .and(
          (entry) =>
            entry.stage === "unbound" ||
            entry.connectionId === live.connectionId,
        );
      const reviewed = decision.key;
      if (
        (!conflict && !(local?.deleted && mapping)) ||
        conflict?.resolutionOpId ||
        reviewed.connectionId !== live.connectionId ||
        reviewed.generation !== lease.generation ||
        reviewed.noteId !== remote.noteId ||
        reviewed.localRevision !== (local?.revision ?? 0) ||
        reviewed.vaultEpoch !== remote.vaultEpoch ||
        reviewed.hubRevision !== remote.memory.revision ||
        reviewed.deleted !== remote.memory.deleted ||
        remote.memory.revision <
          Math.max(conflict?.currentRevision ?? 0, mapping?.hubRevision ?? 0) ||
        (await entries.toArray()).some((entry) => entry.stage === "frozen")
      )
        throw new Error("STALE");
      const revision = (local?.revision ?? 0) + 1;
      if (decision.choice === "adopt") {
        await this.putNote({ ...remote.memory, revision });
        await this.noteSync.put({
          connectionId: live.connectionId,
          noteId: remote.noteId,
          hubRevision: remote.memory.revision,
          localRevision: revision,
          updatedBy: remote.updatedBy,
          downloaded: mapping?.downloaded ?? true,
        });
        await entries.delete();
        if (remote.memory.deleted)
          await this.removeDeletedIntents(remote.noteId);
        await this.syncConflicts.delete(key);
      } else {
        const restore = decision.choice === "restore";
        const deleted = decision.choice === "delete";
        if (
          remote.memory.deleted !== restore ||
          (!mapping && !decision.approve)
        )
          throw new Error("INVALID_INPUT");
        const replacement = decision.replacement;
        const replacementId = replacement ? crypto.randomUUID() : "";
        if (
          replacement &&
          (!restore || decision.facts || !replacement.value.trim())
        )
          throw new Error("INVALID_INPUT");
        const facts: Fact[] | undefined = replacement
          ? [
              {
                id: replacementId,
                key: replacement.key,
                value: replacement.value.trim(),
                subject: "self",
                confirmed: true,
                conflict: false,
                sensitive: false,
                context: "general",
                validUntil: "",
                source: {
                  id: replacementId,
                  label: "Entered and confirmed by you",
                  revision: 1,
                  available: true,
                },
              },
            ]
          : deleted
            ? []
            : (decision.facts ?? local?.facts);
        if (!facts) throw new Error("INVALID_INPUT");
        if (decision.facts) {
          if (decision.choice !== "merge" && !restore)
            throw new Error("INVALID_INPUT");
          const originals = [...(local?.facts ?? []), ...remote.memory.facts];
          if (
            !facts.every((fact) =>
              originals.some(
                (original) =>
                  canonicalJson({
                    ...original,
                    value: fact.value,
                    confirmed:
                      original.value === fact.value
                        ? original.confirmed
                        : false,
                  }) === canonicalJson(fact),
              ),
            )
          )
            throw new Error("INVALID_INPUT");
        } else if (!replacement && !deleted && (!local || local.deleted))
          throw new Error("INVALID_INPUT");
        const note: Memory = {
          schemaVersion: 1,
          id: remote.noteId,
          revision,
          facts,
          deleted,
          markdown: deleted ? "" : markdownFor(facts),
          updatedAt: new Date().toISOString(),
        };
        const pending: PendingOperation = {
          stage: "pending",
          kind: restore ? "restore" : "push",
          connectionId: live.connectionId,
          noteId: note.id,
          opId: crypto.randomUUID(),
          baseRevision: remote.memory.revision,
          memory: note,
        };
        if (
          !validPushBytes(
            this.freeze(live, pending, pending.baseRevision!).operation,
          )
        )
          throw new Error("INVALID_INPUT");
        await this.putNote(note);
        if (!mapping)
          await this.noteSync.add({
            connectionId: live.connectionId,
            noteId: note.id,
            hubRevision: remote.memory.revision,
            localRevision: 0,
          });
        await entries.delete();
        if (deleted) await this.removeDeletedIntents(note.id);
        await this.outbox.add(pending);
        await this.syncConflicts.put({
          connectionId: live.connectionId,
          noteId: note.id,
          reason: conflict?.reason ?? "remote-edit",
          updatedBy: remote.updatedBy,
          resolutionOpId: pending.opId,
          currentRevision: remote.memory.revision,
          candidate: deleted ? undefined : conflict?.candidate,
        });
        await this.hubConnections.update("active", { hasMore: true });
      }
      await this.invalidateTasks();
      return true;
    });
  }

  private async removeDeletedIntents(noteId: string) {
    await this.outbox
      .where("noteId")
      .equals(noteId)
      .and((entry) => entry.stage !== "frozen")
      .delete();
    await this.syncConflicts
      .where("noteId")
      .equals(noteId)
      .modify((row) => {
        delete row.candidate;
      });
  }

  async rebuild() {
    await this.transaction("rw", [this.notes, this.projections], async () => {
      await this.projections.clear();
      for (const note of await this.notes.toArray()) {
        if (note.deleted) continue;
        const match = note.markdown.match(/```json\n([\s\S]*)\n```/);
        if (!match) throw new Error("INVALID_INPUT");
        const facts = JSON.parse(match[1]!);
        if (!validateMemory({ ...note, facts }))
          throw new Error("INVALID_INPUT");
        await this.notes.update(note.id, { facts });
        for (const fact of facts)
          await this.projections.put({
            id: `${note.id}:${fact.id}`,
            noteId: note.id,
            fact,
          });
      }
    });
  }
  async saveTask(task: Task) {
    if (!validateTask(task)) throw new Error("INVALID_INPUT");
    await this.tasks.put(task);
  }
  async recoverTask() {
    const task = (await this.tasks.toArray())[0];
    if (!task || !validateTask(task)) return;
    const safe: Task = {
      ...task,
      epoch: task.epoch + 1,
      status: task.status === "cancelled" ? "cancelled" : "paused",
      authorized: false,
      proposals: [],
      ...(task.progress
        ? {
            progress: {
              ...task.progress,
              current: {
                ...task.progress.current,
                inspected: false,
                pendingCount: 0,
              },
            },
          }
        : {}),
    };
    await this.tasks.clear();
    await this.tasks.put(safe);
    return safe;
  }
}
