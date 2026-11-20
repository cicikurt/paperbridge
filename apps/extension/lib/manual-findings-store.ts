import { canonicalJson } from "@paperbridge/contracts";
import type { MemoryStore } from "./memory";
import { reviewInputsWithinLimit } from "./manual-review";
import { findReviewFindings, type FindingsScan } from "./manual-findings";

const today = () => new Date().toISOString().slice(0, 10);

/** Read-only inspection. Hidden findings are UI state, never stored as facts. */
export class ManualFindingsSession {
  private generation = 0;
  private current?: {
    scanId: string;
    scope: string;
    ids: Set<string>;
    expires: number;
  };
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly db: MemoryStore) {}
  clear() {
    this.generation++;
    this.current = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
  private async readScope() {
    return this.db.transaction("r", this.db.tables, async () => {
      const evaluatedOn = today();
      const notes = await this.db.notes.limit(101).toArray();
      if (!reviewInputsWithinLimit(notes))
        return { evaluatedOn, limited: true as const };
      const exclusions: string[] = [];
      const eligible = [];
      const skipped = new Map<string, number>();
      for (const note of notes) {
        let reason = "";
        if (note.deleted) reason = "deleted";
        else if (
          await this.db.syncConflicts.where("noteId").equals(note.id).count()
        )
          reason = "conflict";
        else if (
          (await this.db.noteSync.where("noteId").equals(note.id).count()) ||
          (await this.db.outbox.where("noteId").equals(note.id).count())
        )
          reason = "sync-linked";
        exclusions.push(reason);
        if (reason) skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
        else eligible.push(note);
      }
      return {
        evaluatedOn,
        limited: false as const,
        eligible,
        scope: canonicalJson({ evaluatedOn, notes, exclusions }),
        skipped: [...skipped].map(([reason, count]) => ({ reason, count })),
      };
    });
  }
  async scan(): Promise<FindingsScan> {
    this.clear();
    const generation = this.generation;
    const input = await this.readScope();
    if (generation !== this.generation || input.evaluatedOn !== today())
      throw new Error("STALE");
    const scanId = crypto.randomUUID();
    if (input.limited)
      return {
        scanId,
        evaluatedOn: input.evaluatedOn,
        findings: [],
        skipped: [],
        limited: true,
      };
    let findings;
    try {
      findings = findReviewFindings(input.eligible, input.evaluatedOn);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "REVIEW_LIMIT")
        throw error;
      return {
        scanId,
        evaluatedOn: input.evaluatedOn,
        findings: [],
        skipped: [],
        limited: true,
      };
    }
    this.current = {
      scanId,
      scope: input.scope,
      ids: new Set(findings.map((f) => f.id)),
      expires: Date.now() + 600000,
    };
    this.timer = setTimeout(() => this.clear(), 600000);
    return {
      scanId,
      evaluatedOn: input.evaluatedOn,
      findings,
      skipped: input.skipped,
      limited: false,
    };
  }
  async review(payload: unknown) {
    if (!payload || typeof payload !== "object")
      throw new Error("INVALID_INPUT");
    const { scanId, findingId, hidden } = payload as {
      scanId?: unknown;
      findingId?: unknown;
      hidden?: unknown;
    };
    const current = this.current;
    if (
      !current ||
      typeof scanId !== "string" ||
      scanId !== current.scanId ||
      typeof findingId !== "string" ||
      !current.ids.has(findingId) ||
      typeof hidden !== "boolean" ||
      Date.now() >= current.expires
    )
      throw new Error("STALE");
    const input = await this.readScope();
    if (
      current !== this.current ||
      input.limited ||
      input.scope !== current.scope ||
      input.evaluatedOn !== today()
    )
      throw new Error("STALE");
    // Deliberately no persistence, fact changes, consent changes or network work.
    return { ok: true };
  }
}
