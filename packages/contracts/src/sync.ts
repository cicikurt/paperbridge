import { validateSync, validateSyncPullQuery } from "./validators.js";
import type { SyncOperation, SyncPullQuery } from "./index.js";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value)!;
}

function databaseStrings(value: unknown): boolean {
  if (typeof value === "string")
    return !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
  if (Array.isArray(value)) return value.every(databaseStrings);
  if (value !== null && typeof value === "object")
    return Object.values(value).every(databaseStrings);
  return true;
}

export function validateSyncOperation(value: unknown): value is SyncOperation {
  if (!validateSync(value) || !databaseStrings(value)) return false;
  const { noteId, memory } = value as SyncOperation;
  if (
    noteId !== memory.id ||
    new Set(memory.facts.map((f) => f.id)).size !== memory.facts.length
  )
    return false;
  if (memory.deleted)
    return memory.markdown === "" && memory.facts.length === 0;
  const block = /^# Memory\n\n```json\n([\s\S]*)\n```\n$/.exec(memory.markdown);
  if (!block) return false;
  try {
    return canonicalJson(JSON.parse(block[1]!)) === canonicalJson(memory.facts);
  } catch {
    return false;
  }
}

export function parseSyncPullQuery(search: string): SyncPullQuery | undefined {
  const params = new URLSearchParams(search);
  for (const key of params.keys()) {
    if (
      !["vaultEpoch", "after", "limit"].includes(key) ||
      params.getAll(key).length !== 1
    )
      return;
  }
  const epoch = params.get("vaultEpoch") ?? "";
  const after = params.get("after") ?? "0";
  const limit = params.get("limit") ?? "20";
  if (![epoch, after, limit].every((v) => /^(0|[1-9][0-9]*)$/.test(v))) return;
  const query = { vaultEpoch: Number(epoch), after, limit: Number(limit) };
  if (!validateSyncPullQuery(query) || BigInt(after) > 9223372036854775807n)
    return;
  return query;
}
