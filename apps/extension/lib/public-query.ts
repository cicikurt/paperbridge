import { validatePublicQuery, type PublicQuery } from "@paperbridge/contracts";

const prompts = Object.freeze({
  en: "Explain how universities generally define current student enrollment status on public forms. Cite publicly available sources. Do not make an eligibility decision.",
  zh: "请说明高校在公开表单中通常如何定义当前在读学生身份。请引用公开来源，不判断任何人的申请资格。",
});

// Reviewed outbound intent catalog, not evidence that the answer is verified.
// No entry is inferred from page contents, private memories or arbitrary URLs.
export const publicCatalog = Object.freeze([
  Object.freeze({
    id: "demo-admissions:status-definition",
    label: "General student enrollment status",
    formRef: "demo-admissions" as const,
    questionRef: "status-definition" as const,
    version: 1,
    reviewedAt: "2026-11-16",
  }),
] as const);

export function isDemoAdmissions(url: string) {
  const page = new URL(url);
  return ["localhost", "127.0.0.1", "[::1]"].includes(page.hostname) &&
    ["/", "/index.html", "/step-one.html", "/step-two.html"].includes(page.pathname);
}

export const admissionsQuery = Object.freeze({
  schemaVersion: 1,
  formRef: "demo-admissions",
  questionRef: "status-definition",
  language: "en",
} as const satisfies PublicQuery);

export interface PreparedPublicQuery {
  readonly query: Readonly<PublicQuery>;
  readonly prompt: string;
}

export function preparePublicQuery(
  input: unknown,
): Readonly<PreparedPublicQuery> | undefined {
  // Only plain, own data properties are accepted. Do not invoke caller getters
  // or retain a mutable reference across the asynchronous App Check boundary.
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) return;
  const descriptors = Object.getOwnPropertyDescriptors(input);
  const keys = Reflect.ownKeys(descriptors);
  const allowed = ["schemaVersion", "formRef", "questionRef", "language"];
  if (
    keys.length !== allowed.length ||
    keys.some(
      (key) =>
        typeof key !== "string" ||
        !allowed.includes(key) ||
        !("value" in descriptors[key]!),
    )
  )
    return;
  const candidate = Object.fromEntries(
    allowed.map((key) => [key, descriptors[key]!.value]),
  );
  if (!validatePublicQuery(candidate)) return;
  const query = candidate as unknown as PublicQuery;
  const entry = publicCatalog.find(
    (entry) =>
      entry.formRef === query.formRef &&
      entry.questionRef === query.questionRef,
  );
  if (!entry) return;
  return Object.freeze({
    query: Object.freeze({
      schemaVersion: 1,
      formRef: entry.formRef,
      questionRef: entry.questionRef,
      language: query.language,
    }),
    prompt: prompts[query.language],
  });
}

export function publicPrompt(input: unknown) {
  return preparePublicQuery(input)?.prompt;
}
