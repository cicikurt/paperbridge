import {
  validateSyncFailure,
  validateSyncNoteResult,
  validateRestoreOperation,
  validateSyncOperation,
  validateSyncPullResult,
  validateSyncPushResult,
  type SyncFailure,
  type SyncOperation,
  type SyncPullResult,
  type SyncPushResult,
  type SyncWriteKind,
} from "@paperbridge/contracts";
import { hubOrigin } from "./hub-origin";
import type { HubConnection, PairIdentity } from "./sync-types";

const credential = /^[A-Za-z0-9_-]{43}$/;
const deviceId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maxCursor = 9223372036854775807n;

export function pairInput(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("origin" in value) ||
    !("displayName" in value) ||
    !("code" in value) ||
    Object.keys(value).length !== 3 ||
    typeof value.code !== "string" ||
    !credential.test(value.code) ||
    typeof value.displayName !== "string" ||
    !value.displayName.trim() ||
    value.displayName.length > 128 ||
    Array.from(value.displayName).some(
      (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
    )
  )
    throw new Error("Enter a device name and a valid one-time pairing code.");
  return {
    origin: hubOrigin(value.origin),
    displayName: value.displayName.trim(),
    code: value.code,
  };
}

export function validPushBytes(operation: SyncOperation) {
  return (
    validateSyncOperation(operation) &&
    new TextEncoder().encode(JSON.stringify(operation)).length <= 1024 * 1024
  );
}

function retryAfter(value: string | null) {
  if (!value) return 0;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

export class HubError extends Error {
  constructor(
    readonly kind:
      | "network"
      | "rate"
      | "authentication"
      | "forbidden"
      | "protocol"
      | "invalid"
      | "conflict"
      | "stale",
    readonly retryMs = 0,
    readonly failure?: SyncFailure,
  ) {
    super(kind);
  }
}

export class HubTransport {
  constructor(
    private readonly fetchRequest: typeof fetch = (input, init) =>
      globalThis.fetch(input, init),
  ) {}

  private async request(
    origin: string,
    path:
      | "/v1/pair"
      | "/v1/device"
      | "/v1/sync/push"
      | "/v1/sync/pull"
      | "/v1/sync/note"
      | "/v1/sync/restore",
    options: { token?: string; body?: string; query?: URLSearchParams } = {},
    signal?: AbortSignal,
  ): Promise<unknown> {
    const url = new URL(path, hubOrigin(origin));
    if (options.query) url.search = options.query.toString();
    const timeout = AbortSignal.timeout(10000);
    const headers = new Headers();
    if (options.token !== undefined) {
      if (!credential.test(options.token)) throw new HubError("authentication");
      headers.set("Authorization", `Bearer ${options.token}`);
    }
    if (options.body !== undefined)
      headers.set("Content-Type", "application/json");
    let response: Response;
    try {
      response = await this.fetchRequest(url, {
        method: options.body === undefined ? "GET" : "POST",
        headers,
        body: options.body,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      throw new HubError("network");
    }
    if (response.status === 401) throw new HubError("authentication");
    if (response.status === 403) throw new HubError("forbidden");
    if (response.status === 429)
      throw new HubError(
        "rate",
        retryAfter(response.headers.get("Retry-After")),
      );
    if (response.status >= 500) throw new HubError("network");
    if ([400, 413, 415].includes(response.status))
      throw new HubError("invalid");
    if (response.status === 404 && path === "/v1/sync/restore")
      throw new HubError("protocol");
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new HubError(timeout.aborted ? "network" : "protocol");
    }
    if (response.status === 409 && validateSyncFailure(body)) {
      const failure = body as SyncFailure;
      if (failure.code === "CONFLICT")
        throw new HubError("conflict", 0, failure);
      if (failure.code === "STALE") throw new HubError("stale", 0, failure);
    }
    if (
      response.status === 404 &&
      path === "/v1/sync/note" &&
      validateSyncFailure(body)
    ) {
      const failure = body as SyncFailure;
      if (
        failure.code === "STALE" &&
        failure.currentRevision === 0 &&
        failure.opId === undefined &&
        failure.vaultEpoch === undefined &&
        failure.noteId === options.query?.get("noteId")
      )
        throw new HubError("stale", 0, failure);
    }
    if (response.status !== (path === "/v1/pair" ? 201 : 200))
      throw new HubError("protocol");
    return body;
  }

  async pair(
    input: ReturnType<typeof pairInput>,
    signal?: AbortSignal,
  ): Promise<PairIdentity> {
    const { origin, displayName, code } = pairInput(input);
    const value = await this.request(
      origin,
      "/v1/pair",
      { body: JSON.stringify({ code, displayName }) },
      signal,
    );
    if (
      !value ||
      typeof value !== "object" ||
      Object.keys(value).length !== 3 ||
      !("deviceId" in value) ||
      typeof value.deviceId !== "string" ||
      !deviceId.test(value.deviceId) ||
      !("token" in value) ||
      typeof value.token !== "string" ||
      !credential.test(value.token) ||
      !("tokenExpiresAt" in value) ||
      typeof value.tokenExpiresAt !== "string"
    )
      throw new HubError("protocol");
    const expires = new Date(value.tokenExpiresAt);
    if (
      !(expires.getTime() > Date.now()) ||
      expires.toISOString() !== value.tokenExpiresAt
    )
      throw new HubError("protocol");
    return {
      deviceId: value.deviceId,
      token: value.token,
      tokenExpiresAt: value.tokenExpiresAt,
    };
  }

  async device(connection: HubConnection, signal?: AbortSignal) {
    const value = await this.request(
      connection.origin,
      "/v1/device",
      { token: connection.token },
      signal,
    );
    if (
      !value ||
      typeof value !== "object" ||
      Object.keys(value).length !== 1 ||
      !("deviceId" in value) ||
      value.deviceId !== connection.deviceId
    )
      throw new HubError("protocol");
  }

  async push(
    connection: HubConnection,
    operation: SyncOperation,
    signal?: AbortSignal,
    kind: SyncWriteKind = "push",
  ) {
    if (
      !validPushBytes(operation) ||
      (kind === "restore" && !validateRestoreOperation(operation))
    )
      throw new HubError("invalid");
    const body = await this.request(
      connection.origin,
      `/v1/sync/${kind}`,
      {
        token: connection.token,
        body: JSON.stringify(operation),
      },
      signal,
    );
    if (!validateSyncPushResult(body)) throw new HubError("protocol");
    const result = body as SyncPushResult;
    if (
      result.opId !== operation.opId ||
      result.noteId !== operation.noteId ||
      result.vaultEpoch !== operation.vaultEpoch ||
      result.serverRevision !== operation.baseRevision + 1 ||
      BigInt(result.changeSeq) <= 0n ||
      BigInt(result.changeSeq) > maxCursor
    )
      throw new HubError("protocol");
    return result;
  }

  async note(connection: HubConnection, noteId: string, signal?: AbortSignal) {
    const query = new URLSearchParams({
      vaultEpoch: String(connection.vaultEpoch ?? 0),
      noteId,
    });
    const body = await this.request(
      connection.origin,
      "/v1/sync/note",
      { query, token: connection.token },
      signal,
    );
    if (
      !validateSyncNoteResult(body) ||
      body.noteId !== noteId ||
      body.vaultEpoch !== (connection.vaultEpoch ?? 0)
    )
      throw new HubError("protocol");
    return body;
  }

  async pull(connection: HubConnection, signal?: AbortSignal) {
    const epoch = connection.vaultEpoch ?? 0;
    const query = new URLSearchParams({
      vaultEpoch: String(epoch),
      after: connection.cursor,
      limit: "20",
    });
    const body = await this.request(
      connection.origin,
      "/v1/sync/pull",
      { query, token: connection.token },
      signal,
    );
    if (!validateSyncPullResult(body)) throw new HubError("protocol");
    const page = body as SyncPullResult;
    const next = BigInt(page.nextCursor);
    const high = BigInt(page.highWatermark);
    let previous = BigInt(connection.cursor);
    if (
      page.vaultEpoch !== epoch ||
      next < previous ||
      next > high ||
      high > maxCursor ||
      page.hasMore !== next < high ||
      page.changes.length > 20
    )
      throw new HubError("protocol");
    const notes = new Set<string>();
    for (const change of page.changes) {
      const seq = BigInt(change.seq);
      if (
        seq <= previous ||
        seq > next ||
        notes.has(change.noteId) ||
        change.memory.revision < 1 ||
        !validateSyncOperation({
          schemaVersion: 1,
          noteId: change.noteId,
          memory: change.memory,
          deviceId: change.updatedBy,
          opId: "pull",
          vaultEpoch: epoch,
          baseRevision: 0,
        })
      )
        throw new HubError("protocol");
      notes.add(change.noteId);
      previous = seq;
    }
    if (page.hasMore && (page.changes.length === 0 || previous !== next))
      throw new HubError("protocol");
    return page;
  }
}
