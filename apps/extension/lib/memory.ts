import Dexie, { type Table } from "dexie";
import {
  validateMemory,
  validateTask,
  type Fact,
  type Memory,
  type Task,
  type SyncOperation,
} from "@paperbridge/contracts";
const markdownFor = (facts: Fact[]) =>
  `# Memory\n\n\`\`\`json\n${JSON.stringify(facts, null, 2)}\n\`\`\`\n`;

export class MemoryStore extends Dexie {
  notes!: Table<Memory, string>;
  projections!: Table<{ id: string; noteId: string; fact: Fact }, string>;
  tasks!: Table<Task, string>;
  outbox!: Table<SyncOperation, string>;
  meta!: Table<{ id: string; value: number }, string>;
  constructor(name = "paperbridge") {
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
  }
  async list() {
    return (await this.notes.toArray()).filter((n) => !n.deleted);
  }
  async save(
    input: Memory,
    expectedRevision: number,
    sync = false,
  ): Promise<Memory> {
    if (
      !validateMemory(input) ||
      new Set(input.facts.map((f) => f.id)).size !== input.facts.length
    )
      throw new Error("INVALID_INPUT");
    return this.transaction(
      "rw",
      [this.notes, this.projections, this.outbox, this.tasks, this.meta],
      async () => {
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
        await this.notes.put(note);
        // This queue contains unsent operations only. Remove obsolete private values.
        const hadPending =
          (await this.outbox.where("noteId").equals(note.id).count()) > 0;
        await this.outbox.where("noteId").equals(note.id).delete();
        await this.projections.where("noteId").equals(note.id).delete();
        if (!note.deleted)
          for (const fact of facts)
            await this.projections.put({
              id: `${note.id}:${fact.id}`,
              noteId: note.id,
              fact,
            });
        if (sync || hadPending)
          await this.outbox.put({
            schemaVersion: 1,
            opId: crypto.randomUUID(),
            deviceId: "local",
            vaultEpoch: (await this.meta.get("vaultEpoch"))?.value ?? 0,
            noteId: note.id,
            baseRevision: expectedRevision,
            memory: note,
          });
        // No stale values survive in persisted proposals after a source edit/delete.
        await this.tasks.toCollection().modify((t) => {
          t.epoch++;
          t.status = "paused";
          t.authorized = false;
          t.proposals = [];
          if (t.progress) {
            t.progress.current.inspected = false;
            t.progress.current.pendingCount = 0;
          }
        });
        return note;
      },
    );
  }
  async forget(id: string, revision: number) {
    const note = await this.notes.get(id);
    if (!note) throw new Error("STALE");
    return this.save({ ...note, deleted: true }, revision);
  }
  async erase() {
    await this.transaction(
      "rw",
      [this.notes, this.projections, this.tasks, this.outbox, this.meta],
      async () => {
        const epoch = (await this.meta.get("vaultEpoch"))?.value ?? 0;
        await Promise.all([
          this.notes.clear(),
          this.projections.clear(),
          this.tasks.clear(),
          this.outbox.clear(),
        ]);
        await this.meta.put({ id: "vaultEpoch", value: epoch + 1 });
      },
    );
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
