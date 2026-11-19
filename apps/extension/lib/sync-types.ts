import type {
  Fact,
  Memory,
  SyncNoteResult,
  SyncOperation,
  SyncWriteKind,
} from "@paperbridge/contracts";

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
  observedEpoch?: number;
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
  kind: SyncWriteKind;
}

export interface PendingOperation extends QueueKey {
  stage: "pending";
  connectionId: string;
  memory: Memory;
  baseRevision?: number;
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
  resolutionOpId?: string;
}

export interface ReviewKey {
  connectionId: string;
  generation: number;
  noteId: string;
  localRevision: number;
  vaultEpoch: number;
  hubRevision: number;
  deleted: boolean;
}

export interface SyncReview {
  key: ReviewKey;
  local?: Memory;
  remote: SyncNoteResult;
  approved: boolean;
}

export interface ReviewDecision {
  key: ReviewKey;
  choice: "adopt" | "publish" | "merge" | "delete" | "restore";
  facts?: Fact[];
  approve?: boolean;
  replacement?: Pick<Fact, "key" | "value">;
}

export interface EpochReview {
  connectionId: string;
  generation: number;
  vaultEpoch: number;
  observedEpoch: number;
  scope: [string, number][];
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
  epochReview?: EpochReview;
  tombstones?: Pick<
    SyncConflict,
    "connectionId" | "noteId" | "currentRevision"
  >[];
}
