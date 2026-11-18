import { HubError, type HubTransport } from "./hub-transport";
import type { MemoryStore } from "./memory";
import type { FrozenOperation, SyncLease } from "./sync-types";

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
    private readonly hub: Pick<HubTransport, "push" | "pull">,
    private readonly runtime: SyncRuntime,
  ) {}

  get running() {
    return !!this.flight && !this.flight.signal.aborted;
  }

  cancel() {
    this.flight?.abort();
    this.wakeAgain = false;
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
        if (
          frozen &&
          (failure.kind === "invalid" ||
            (["stale", "conflict"].includes(failure.kind) &&
              actualEpoch === undefined &&
              failure.failure?.noteId === frozen.noteId &&
              failure.failure?.opId === frozen.opId &&
              failure.failure?.currentRevision !== undefined))
        ) {
          const record = frozen;
          const reason =
            failure.kind === "conflict"
              ? "server-conflict"
              : failure.kind === "stale"
                ? "stale"
                : "invalid";
          try {
            const blocked = await this.runtime.commit(async () => {
              const blocked = await this.db.blockPush(
                lease,
                record,
                reason,
                failure.failure?.currentRevision,
              );
              if (blocked) this.runtime.changed(true);
              return blocked;
            });
            if (!blocked) return;
            pulled = false;
            continue;
          } catch {
            await this.defer(lease, "local");
            return;
          }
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
            : failure.kind === "stale" &&
                actualEpoch !== undefined &&
                actualEpoch !== (connection.vaultEpoch ?? 0)
              ? "epoch"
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
