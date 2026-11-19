import { HubError, type HubTransport } from "./hub-transport";
import type { MemoryStore } from "./memory";
import type { FrozenOperation, ReviewDecision, SyncLease } from "./sync-types";

interface SyncRuntime {
  commit<T>(write: () => Promise<T>): Promise<T>;
  allowed(origin: string): Promise<boolean>;
  changed(memoryChanged: boolean): void;
}

export class SyncClient {
  private flight?: AbortController;
  private wakeAgain = false;

  constructor(
    private readonly db: MemoryStore,
    private readonly hub: Pick<HubTransport, "push" | "pull"> &
      Partial<Pick<HubTransport, "note">>,
    private readonly runtime: SyncRuntime,
  ) {}

  get running() {
    return !!this.flight && !this.flight.signal.aborted;
  }

  cancel() {
    this.flight?.abort();
    this.wakeAgain = false;
  }

  async review(
    connectionId: string,
    noteId: string,
    decision?: ReviewDecision,
  ) {
    if (this.flight)
      throw new Error("Sync is running. Try again when it finishes.");
    const flight = new AbortController();
    this.flight = flight;
    const signal = flight.signal;
    let lease: SyncLease | undefined;
    try {
      lease = await this.db.syncLease();
      if (
        !lease ||
        lease.connection.connectionId !== connectionId ||
        !lease.connection.initialized
      )
        throw new Error("Enable sync on this Hub before reviewing.");
      const current = lease;
      const { connection } = current;
      if (!(await this.runtime.allowed(connection.origin)))
        throw new Error("Authorize the Hub host first.");
      if (connection.retryAt > Date.now())
        throw new Error("Wait for the Hub retry period to end.");
      if (Date.parse(connection.tokenExpiresAt) <= Date.now())
        throw new HubError("authentication");
      const frozen = await this.runtime.commit(() =>
        this.db.frozenForReview(current, noteId),
      );
      if (frozen) {
        if (decision)
          throw new Error("Refresh and review again before confirming.");
        let result;
        try {
          result = await this.hub.push(
            connection,
            frozen.operation,
            signal,
            frozen.kind,
          );
        } catch (error) {
          signal.throwIfAborted();
          if (
            !(error instanceof HubError) ||
            !(await this.finishRejected(current, frozen, error))
          )
            throw error;
        }
        signal.throwIfAborted();
        if (
          result &&
          !(await this.runtime.commit(() =>
            this.db.confirmPush(current, frozen, result),
          ))
        )
          throw new Error("STALE");
      }
      if (!this.hub.note) throw new HubError("protocol");
      const remote = await this.hub.note(connection, noteId, signal);
      signal.throwIfAborted();
      return await this.runtime.commit(async () => {
        signal.throwIfAborted();
        if (!decision) return await this.db.openReview(current, remote);
        if (!(await this.db.resolve(current, remote, decision)))
          throw new Error("STALE");
        this.runtime.changed(true);
        if (decision.choice !== "adopt") this.wakeAgain = true;
        return true;
      });
    } catch (error) {
      if (!signal.aborted && lease && error instanceof HubError) {
        const epoch = error.failure?.vaultEpoch;
        if (error.kind === "stale" && epoch !== undefined) {
          await this.recordEpoch(lease, epoch);
        } else if (error.kind === "network" || error.kind === "rate") {
          await this.defer(lease, error.kind, error.retryMs);
        }
      }
      throw error;
    } finally {
      this.flight = undefined;
      this.runtime.changed(false);
      if (this.wakeAgain) {
        this.wakeAgain = false;
        this.wake();
      }
    }
  }

  private async recordEpoch(lease: SyncLease, actualEpoch: number) {
    await this.runtime.commit(async () => {
      if (await this.db.observeEpoch(lease, actualEpoch))
        this.runtime.changed(true);
    });
  }

  private async finishRejected(
    lease: SyncLease,
    frozen: FrozenOperation,
    failure: HubError,
  ) {
    const detail = failure.failure;
    if (
      failure.kind !== "invalid" &&
      (!["stale", "conflict"].includes(failure.kind) ||
        detail?.vaultEpoch !== undefined ||
        detail?.noteId !== frozen.noteId ||
        detail.opId !== frozen.opId ||
        detail.currentRevision === undefined)
    )
      return false;
    const reason =
      failure.kind === "conflict"
        ? "server-conflict"
        : failure.kind === "stale"
          ? "stale"
          : "invalid";
    return await this.runtime.commit(async () => {
      const blocked = await this.db.blockPush(
        lease,
        frozen,
        reason,
        detail?.currentRevision,
      );
      if (blocked) this.runtime.changed(true);
      return blocked;
    });
  }

  wake() {
    if (this.flight) {
      this.wakeAgain = true;
      return;
    }
    const flight = new AbortController();
    this.flight = flight;
    let announced = false;
    void this.run(flight.signal, () => {
      announced = true;
      this.runtime.changed(false);
    })
      .catch(() => {
        // Leave the durable work untouched. The next alarm retries opening the store.
      })
      .finally(() => {
        this.flight = undefined;
        if (announced) this.runtime.changed(false);
        if (this.wakeAgain) {
          this.wakeAgain = false;
          this.wake();
        }
      });
  }

  private async run(signal: AbortSignal, announce: () => void) {
    const deadline = Date.now() + 20000;
    let pulled = false;
    let probes = 0;
    for (
      let requests = 0;
      requests < 6 && !signal.aborted && Date.now() <= deadline - 10000;
      requests++
    ) {
      const lease = await this.db.syncLease();
      if (!lease || signal.aborted) return;
      const { connection } = lease;
      if (connection.retryAt > Date.now()) return;
      if (requests === 0) announce();
      if (Date.parse(connection.tokenExpiresAt) <= Date.now()) {
        await this.runtime.commit(() =>
          this.db.storeSyncStatus(lease, { status: "authentication" }),
        );
        return;
      }
      if (!(await this.runtime.allowed(connection.origin))) {
        await this.runtime.commit(() =>
          this.db.storeSyncStatus(lease, { status: "permission" }),
        );
        return;
      }
      if (signal.aborted) return;
      let frozen: FrozenOperation | undefined;
      try {
        const next = await this.runtime.commit(async () => {
          const entry = await this.db.nextPush(
            lease,
            !pulled || connection.hasMore,
          );
          if (entry && "blocked" in entry) this.runtime.changed(true);
          return entry;
        });
        if (next === undefined || signal.aborted) return;
        if (next && "blocked" in next) continue;
        frozen = next ?? undefined;
        if (frozen) {
          const record = frozen;
          const result = await this.hub.push(
            connection,
            record.operation,
            signal,
            record.kind,
          );
          if (
            !(await this.runtime.commit(() =>
              this.db.confirmPush(lease, record, result),
            ))
          )
            return;
          pulled = false;
        } else if (!pulled || connection.hasMore) {
          const result = await this.hub.pull(connection, signal);
          const applied = await this.runtime.commit(async () => {
            const applied = await this.db.applyPull(lease, result);
            if (applied?.changed) this.runtime.changed(true);
            return applied;
          });
          if (!applied) return;
          pulled = true;
        } else return;
      } catch (error) {
        if (signal.aborted) return;
        const failure =
          error instanceof HubError ? error : new HubError("network");
        const actualEpoch = failure.failure?.vaultEpoch;
        if (
          failure.kind === "stale" &&
          actualEpoch !== undefined &&
          actualEpoch !== (connection.vaultEpoch ?? 0) &&
          !frozen &&
          connection.vaultEpoch === undefined &&
          connection.cursor === "0" &&
          probes++ === 0
        ) {
          if (
            !(await this.runtime.commit(() =>
              this.db.storeSyncStatus(lease, { vaultEpoch: actualEpoch }),
            ))
          )
            return;
          continue;
        }
        if (frozen) {
          try {
            if (await this.finishRejected(lease, frozen, failure)) {
              pulled = false;
              continue;
            }
          } catch {
            await this.defer(lease, "local");
            return;
          }
        }
        if (
          failure.kind === "stale" &&
          actualEpoch !== undefined &&
          actualEpoch !== (connection.vaultEpoch ?? 0)
        ) {
          await this.recordEpoch(lease, actualEpoch);
          return;
        }
        if (
          !(error instanceof HubError) ||
          ["network", "rate"].includes(failure.kind)
        ) {
          await this.defer(
            lease,
            error instanceof HubError
              ? failure.kind === "rate"
                ? "rate"
                : "network"
              : "local",
            failure.retryMs,
          );
          return;
        }
        const status =
          failure.kind === "authentication" || failure.kind === "forbidden"
            ? failure.kind
            : "protocol";
        await this.runtime.commit(() =>
          this.db.storeSyncStatus(lease, { status }),
        );
        return;
      }
    }
  }

  private async defer(
    lease: SyncLease,
    retryReason: "network" | "rate" | "local",
    retryMs = 0,
  ) {
    const attempts = Math.min(lease.connection.attempts + 1, 10);
    const delay = Math.min(
      300000,
      30000 * 2 ** (attempts - 1) + Math.floor(Math.random() * 4000),
    );
    await this.runtime.commit(() =>
      this.db.storeSyncStatus(lease, {
        attempts,
        retryAt: Date.now() + Math.max(delay, retryMs),
        retryReason,
      }),
    );
  }
}
