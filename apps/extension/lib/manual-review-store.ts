import { canonicalJson, type Memory } from "@paperbridge/contracts";
import type { MemoryStore } from "./memory";
import {
  proposalsForNote,
  reviewInputsWithinLimit,
  type ReviewProposal,
  type ReviewScan,
  type ReviewSkipReason,
} from "./manual-review";

// Undo snapshots live only in the background worker, never in an extra database/export.
export class ManualReviewSession {
  private undo?: { id: string; before: Memory; after: string; expires: number };
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  constructor(private readonly db: MemoryStore) {}
  clear() {
    this.generation++;
    this.undo = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
  private async exclusion(note: Memory): Promise<ReviewSkipReason | undefined> {
    if (note.deleted) return "deleted";
    if (await this.db.syncConflicts.where("noteId").equals(note.id).count())
      return "conflict";
    if (
      (await this.db.noteSync.where("noteId").equals(note.id).count()) ||
      (await this.db.outbox.where("noteId").equals(note.id).count())
    )
      return "sync-linked";
    return undefined;
  }
  async scan(): Promise<ReviewScan> {
    return this.db.transaction("r", this.db.tables, async () => {
      const notes = await this.db.notes.limit(101).toArray();
      if (!reviewInputsWithinLimit(notes))
        return { proposals: [], skipped: [], limited: true };
      const counts = new Map<ReviewSkipReason, number>();
      const proposals: ReviewProposal[] = [];
      for (const note of notes) {
        const reason = await this.exclusion(note);
        if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
        else {
          const found = proposalsForNote(note);
          proposals.push(...found);
          if (!found.length)
            counts.set("no-duplicates", (counts.get("no-duplicates") ?? 0) + 1);
        }
      }
      return {
        proposals,
        limited: false,
        skipped: [...counts].map(([reason, count]) => ({ reason, count })),
      };
    });
  }
  async apply(input: unknown): Promise<{ undoId?: string }> {
    const generation = this.generation;
    if (
      !input ||
      typeof input !== "object" ||
      typeof (input as ReviewProposal).noteId !== "string"
    )
      throw new Error("INVALID_INPUT");
    const proposal = input as ReviewProposal;
    const result = await this.db.transaction("rw", this.db.tables, async () => {
      const before = await this.db.notes.get(proposal.noteId);
      if (!before || (await this.exclusion(before))) throw new Error("STALE");
      const match = proposalsForNote(before).find(
        (p) => canonicalJson(p) === canonicalJson(proposal),
      );
      if (!match) throw new Error("STALE");
      const remove = new Set(match.removeIds);
      const after = await this.db.save(
        { ...before, facts: before.facts.filter((f) => !remove.has(f.id)) },
        before.revision,
      );
      return { before, after };
    });
    if (generation !== this.generation) return {};
    this.clear();
    const id = crypto.randomUUID();
    this.undo = {
      id,
      before: result.before,
      after: canonicalJson(result.after),
      expires: Date.now() + 600000,
    };
    this.timer = setTimeout(() => this.clear(), 600000);
    return { undoId: id };
  }
  async undoLast(id: unknown) {
    const undo = this.undo;
    if (!undo || id !== undo.id || Date.now() >= undo.expires)
      throw new Error("STALE");
    try {
      await this.db.transaction("rw", this.db.tables, async () => {
        const current = await this.db.notes.get(undo.before.id);
        if (
          !current ||
          (await this.exclusion(current)) ||
          canonicalJson(current) !== undo.after
        )
          throw new Error("STALE");
        await this.db.save(
          { ...undo.before, revision: current.revision },
          current.revision,
        );
      });
      return { ok: true };
    } finally {
      if (this.undo?.id === undo.id) this.clear();
    }
  }
}
