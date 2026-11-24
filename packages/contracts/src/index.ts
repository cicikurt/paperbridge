export type FactKey =
  "name" | "email" | "school" | "major" | "enrollmentDate" | "status";
export interface Source {
  id: string;
  label: string;
  revision: number;
  available: boolean;
}
export interface Fact {
  id: string;
  key: FactKey;
  value: string;
  subject: "self" | "other" | "example";
  confirmed: boolean;
  conflict: boolean;
  sensitive: boolean;
  context: string;
  validUntil: string;
  source: Source;
}
export interface Memory {
  schemaVersion: 1;
  id: string;
  revision: number;
  markdown: string;
  facts: Fact[];
  deleted: boolean;
  updatedAt: string;
}
export interface Field {
  id: string;
  label: string;
  type: "text" | "email" | "date" | "select" | "radio" | "textarea";
  value: string;
  options: { value: string; label: string }[];
  required: boolean;
  maxLength: number;
  pattern: string;
  min: string;
  max: string;
  signature: string;
  touched: boolean;
}
export interface Snapshot {
  pageId: string;
  url: string;
  fields: Field[];
  warnings: string[];
}
export interface Mapping {
  fieldId: string;
  factId: string;
}
export interface Proposal extends Mapping {
  noteId: string;
  revision: number;
  sourceRevision: number;
  value: string;
  expectedValue: string;
  signature: string;
}
export interface Task {
  schemaVersion: 1;
  id: string;
  epoch: number;
  pageId: string;
  tabId: number;
  url: string;
  status:
    "preview" | "authorized" | "running" | "paused" | "cancelled" | "done";
  proposals: Proposal[];
  missing: string[];
  authorized: boolean;
  progress?: TaskProgress;
}
/** Historical counts only: never store prior URLs, labels, values or sources. */
export interface PageProgress {
  pageNumber: number;
  pageKey?: string;
  readiness?: PageReadiness;
  fieldCount: number;
  filledCount: number;
  pendingCount: number;
  missingCount: number;
  preservedCount: number;
}
export interface PageReadiness {
  filled: number;
  missing: number;
  lookup: number;
}
export interface CurrentPageProgress {
  fieldCount: number;
  appliedFieldIds: string[];
  pendingCount: number;
  missingCount: number;
  preservedCount: number;
  inspected: boolean;
  readiness?: PageReadiness;
}
export interface TaskProgress {
  pageNumber: number;
  pageKey?: string;
  current: CurrentPageProgress;
  history: PageProgress[];
}
export interface SyncOperation {
  schemaVersion: 1;
  opId: string;
  deviceId: string;
  vaultEpoch: number;
  noteId: string;
  baseRevision: number;
  memory: Memory;
}
export interface SyncPushResult {
  ok: true;
  opId: string;
  noteId: string;
  vaultEpoch: number;
  serverRevision: number;
  changeSeq: string;
}
export interface SyncFailure {
  ok: false;
  code: "INVALID_INPUT" | "REJECTED" | "CONFLICT" | "STALE" | "STORAGE_FAILED";
  opId?: string;
  noteId?: string;
  currentRevision?: number;
  vaultEpoch?: number;
}
export interface SyncPullQuery {
  vaultEpoch: number;
  after: string;
  limit: number;
}
export interface SyncNoteQuery {
  vaultEpoch: number;
  noteId: string;
}
export interface SyncNoteResult extends SyncNoteQuery {
  updatedBy: string;
  memory: Memory;
}
export type SyncWriteKind = "push" | "restore";
export interface SyncPullResult {
  vaultEpoch: number;
  nextCursor: string;
  highWatermark: string;
  hasMore: boolean;
  changes: { seq: string; noteId: string; updatedBy: string; memory: Memory }[];
}
export {
  canonicalJson,
  validateSyncOperation,
  parseSyncPullQuery,
  parseSyncNoteQuery,
  validateSyncNoteResult,
  validateRestoreOperation,
} from "./sync.js";
export type PublicQuery = {
  schemaVersion: 1;
  language: "en" | "zh";
} & (
  | { formRef: "demo-admissions"; questionRef: "status-definition" }
  | { formRef: "irs-w9"; questionRef: "federal-tax-classification" }
);
export interface FormCriterion {
  id: string;
  label: string;
  key: FactKey;
  operator: "equals" | "dateOnOrBefore";
  expected: string;
}
/** Independently authored, display-only demo knowledge; never search output. */
export interface FormKnowledge {
  schemaVersion: 1;
  id: string;
  version: number;
  title: string;
  validFrom: string;
  validUntil: string;
  source: {
    kind: "team-authored";
    title: string;
    author: string;
    revision: number;
    provenance: string;
  };
  criteria: FormCriterion[];
}
export const ERROR_CODES = [
  "INVALID_INPUT",
  "STALE",
  "UNAVAILABLE",
  "REJECTED",
  "CONFLICT",
  "STORAGE_FAILED",
] as const;
// Generated at build time with Ajv standalone; no eval or new Function in MV3.
export {
  validateMemory,
  validateSource,
  validateField,
  validateTask,
  validateSync,
  validateSyncPushResult,
  validateSyncFailure,
  validateSyncPullQuery,
  validateSyncPullResult,
  validatePublicQuery,
  validateMappings,
  validateFormKnowledge,
} from "./validators.js";
