import Ajv from "ajv";
import standaloneCode from "ajv/dist/standalone/index.js";
import ucs2length from "ajv/dist/runtime/ucs2length.js";
import { writeFileSync } from "node:fs";
import { URL } from "node:url";
const str = { type: "string", maxLength: 2000 };
const id = { type: "string", minLength: 1, maxLength: 128 };
const integer = {
  type: "integer",
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
};
const bool = { type: "boolean" };
const enumeration = (...values) => ({ type: "string", enum: values });
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const array = (items, maxItems = 100) => ({ type: "array", items, maxItems });
const source = object({ id, label: str, revision: integer, available: bool });
const fact = object({
  id,
  key: enumeration(
    "name",
    "email",
    "school",
    "major",
    "enrollmentDate",
    "status",
  ),
  value: str,
  subject: enumeration("self", "other", "example"),
  confirmed: bool,
  conflict: bool,
  sensitive: bool,
  context: str,
  validUntil: { type: "string", pattern: "^$|^\\d{4}-\\d{2}-\\d{2}$" },
  source,
});
const memory = object({
  schemaVersion: { const: 1 },
  id,
  revision: integer,
  markdown: { type: "string", maxLength: 100000 },
  facts: array(fact),
  deleted: bool,
  updatedAt: str,
});
const field = object({
  id,
  label: str,
  type: enumeration("text", "email", "date", "select", "radio", "textarea"),
  value: str,
  options: array(object({ value: str, label: str })),
  required: bool,
  maxLength: { type: "integer", minimum: -1 },
  pattern: str,
  min: str,
  max: str,
  signature: str,
  touched: bool,
});
const mapping = object({ fieldId: id, factId: id });
const proposal = object({
  ...mapping.properties,
  noteId: id,
  revision: integer,
  sourceRevision: integer,
  value: str,
  expectedValue: str,
  signature: str,
});
const task = object({
  schemaVersion: { const: 1 },
  id,
  epoch: integer,
  pageId: id,
  tabId: integer,
  url: str,
  status: enumeration(
    "preview",
    "authorized",
    "running",
    "paused",
    "cancelled",
    "done",
  ),
  proposals: array(proposal),
  missing: array(str),
  authorized: bool,
});
const fieldCount = { type: "integer", minimum: 0, maximum: 100 };
const pageNumber = { type: "integer", minimum: 1, maximum: 20 };
const pageKey = { type: "string", pattern: "^[a-f0-9]{64}$" };
const readiness = object({ filled: fieldCount, missing: fieldCount, lookup: fieldCount });
task.properties.progress = object({
  pageNumber,
  current: object({
    fieldCount,
    appliedFieldIds: { ...array(id), uniqueItems: true },
    pendingCount: fieldCount,
    missingCount: fieldCount,
    preservedCount: fieldCount,
    inspected: bool,
  }),
  history: array(
    object({
      pageNumber,
      fieldCount,
      filledCount: fieldCount,
      pendingCount: fieldCount,
      missingCount: fieldCount,
      preservedCount: fieldCount,
    }),
    19,
  ),
});
task.properties.progress.properties.pageKey = pageKey;
task.properties.progress.properties.current.properties.readiness = readiness;
Object.assign(task.properties.progress.properties.history.items.properties, { pageKey, readiness });
const sync = object({
  schemaVersion: { const: 1 },
  opId: id,
  deviceId: id,
  vaultEpoch: integer,
  noteId: id,
  baseRevision: integer,
  memory,
});
const cursor = { type: "string", pattern: "^(0|[1-9][0-9]*)$", maxLength: 19 };
const syncFailure = object({
  ok: { const: false },
  code: enumeration(
    "INVALID_INPUT",
    "REJECTED",
    "CONFLICT",
    "STALE",
    "STORAGE_FAILED",
  ),
});
Object.assign(syncFailure.properties, {
  opId: id,
  noteId: id,
  currentRevision: integer,
  vaultEpoch: integer,
});
const publicQuestion = (formRef, questionRef) => object({
  schemaVersion: { const: 1 },
  formRef: { const: formRef },
  questionRef: { const: questionRef },
  language: enumeration("en", "zh"),
});
const publicQuery = {
  oneOf: [
    publicQuestion("demo-admissions", "status-definition"),
    publicQuestion("irs-w9", "federal-tax-classification"),
  ],
};
const schemas = {
  FormKnowledge: object({
    schemaVersion: { const: 1 },
    id,
    version: { type: "integer", minimum: 1 },
    title: id,
    validFrom: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    validUntil: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    source: object({
      kind: { const: "team-authored" },
      title: id,
      author: id,
      revision: { type: "integer", minimum: 1 },
      provenance: { type: "string", minLength: 1, maxLength: 2000 },
    }),
    criteria: {
      ...array(
        {
          anyOf: [
            object({
              id,
              label: id,
              key: fact.properties.key,
              operator: { const: "equals" },
              expected: { type: "string", minLength: 1, maxLength: 2000 },
            }),
            object({
              id,
              label: id,
              key: { const: "enrollmentDate" },
              operator: { const: "dateOnOrBefore" },
              expected: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            }),
          ],
        },
        10,
      ),
      minItems: 1,
    },
  }),
  Memory: memory,
  Source: source,
  Field: field,
  Task: task,
  Sync: sync,
  SyncPushResult: object({
    ok: { const: true },
    opId: id,
    noteId: id,
    vaultEpoch: integer,
    serverRevision: { ...integer, minimum: 1 },
    changeSeq: cursor,
  }),
  SyncFailure: syncFailure,
  SyncNoteQuery: object({ vaultEpoch: integer, noteId: id }),
  SyncNoteResult: object({
    vaultEpoch: integer,
    noteId: id,
    updatedBy: id,
    memory,
  }),
  SyncPullQuery: object({
    vaultEpoch: integer,
    after: cursor,
    limit: { type: "integer", minimum: 1, maximum: 50 },
  }),
  SyncPullResult: object({
    vaultEpoch: integer,
    nextCursor: cursor,
    highWatermark: cursor,
    hasMore: bool,
    changes: array(
      object({ seq: cursor, noteId: id, updatedBy: id, memory }),
      50,
    ),
  }),
  PublicQuery: publicQuery,
  Mappings: array(mapping, 30),
};
const ajv = new Ajv({ code: { source: true, esm: true }, allErrors: false });
const exports = {};
for (const [name, schema] of Object.entries(schemas)) {
  ajv.addSchema(schema, name);
  exports[`validate${name}`] = name;
}
writeFileSync(
  new URL("./src/validators.js", import.meta.url),
  standaloneCode(ajv, exports).replaceAll(
    'require("ajv/dist/runtime/ucs2length").default',
    `(${ucs2length.default.toString()})`,
  ),
);
writeFileSync(
  new URL("./schemas.json", import.meta.url),
  JSON.stringify(schemas, null, 2) + "\n",
);
writeFileSync(
  new URL("./src/validators.d.ts", import.meta.url),
  Object.keys(exports)
    .map((n) => `export function ${n}(value: unknown): boolean;`)
    .join("\n") + "\n",
);
