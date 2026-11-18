import type { Memory, SyncOperation } from "@paperbridge/contracts";

export type ConnectionStatus =
  | "disabled"
  | "active"
  | "paused"
  | "permission"
  | "authentication"
  | "forbidden"
  | "epoch"
  | "protocol";

export interface PairIdentity {
  deviceId: string;
  token: string;
  tokenExpiresAt: string;
}

export interface HubConnection extends PairIdentity {
  id: "active";
  connectionId: string;
  origin: string;
  displayName: string;
  status: ConnectionStatus;
  vaultEpoch?: number;
  initialized: boolean;
  cursor: string;
  hasMore: boolean;
  attempts: number;
  retryAt: number;
  retryReason?: "network" | "rate" | "local";
}

export interface SyncLease {
  connection: HubConnection;
  generation: number;
  fence: number;
}

export interface NoteSync {
  connectionId: string;
  noteId: string;
  hubRevision: number;
  localRevision: number;
  updatedBy?: string;
  downloaded?: boolean;
}

interface QueueKey {
  opId: string;
  noteId: string;
}

export interface PendingOperation extends QueueKey {
  stage: "pending";
  connectionId: string;
  memory: Memory;
}

export interface FrozenOperation extends QueueKey {
  stage: "frozen";
  connectionId: string;
  operation: SyncOperation;
}

export type OutboxEntry =
  | (QueueKey & { stage: "unbound"; memory: Memory })
  | PendingOperation
  | FrozenOperation;

export interface SyncConflict {
  connectionId: string;
  noteId: string;
  reason: "collision" | "remote-edit" | "server-conflict" | "stale" | "invalid";
  currentRevision?: number;
  candidate?: Memory;
  updatedBy?: string;
}

export interface SyncStatus {
  connection?: Pick<
    HubConnection,
    | "connectionId"
    | "origin"
    | "deviceId"
    | "displayName"
    | "tokenExpiresAt"
    | "status"
    | "initialized"
    | "hasMore"
    | "retryAt"
    | "retryReason"
  >;
  pending: number;
  previousPending: number;
  running: boolean;
  notes: Record<
    string,
    { approved: boolean; updatedBy?: string; downloaded?: boolean }
  >;
  conflicts: SyncConflict[];
}
