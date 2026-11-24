import { validatePublicQuery, type PublicQuery } from "@paperbridge/contracts";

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
    prompts: Object.freeze({
      en: "Explain how universities generally define current student enrollment status on public forms. Cite publicly available sources. Do not make an eligibility decision.",
      zh: "请说明高校在公开表单中通常如何定义当前在读学生身份。请引用公开来源，不判断任何人的申请资格。",
    }),
  }),
  Object.freeze({
    id: "irs-w9:federal-tax-classification",
    label: "Form W-9: Federal tax classification",
    formRef: "irs-w9" as const,
    questionRef: "federal-tax-classification" as const,
    version: 1,
    reviewedAt: "2026-11-23",
    reference: "https://www.irs.gov/forms-pubs/about-form-w-9",
    prompts: Object.freeze({
      en: "Explain in plain English what federal tax classification means on line 3a of IRS Form W-9. Refer to the official IRS instructions at https://www.irs.gov/forms-pubs/about-form-w-9. Keep the explanation general. Do not choose a classification for anyone, request personal information, or give individualized tax advice.",
      zh: "请用通俗中文解释美国 IRS W-9 表第 3a 行的联邦税务分类是什么意思。参考 IRS 官方说明 https://www.irs.gov/forms-pubs/about-form-w-9。仅作一般解释，不替任何人选择分类，不索要个人资料，不提供个性化税务建议。",
    }),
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
    query: Object.freeze(query),
    prompt: entry.prompts[query.language],
  });
}

export function publicPrompt(input: unknown) {
  return preparePublicQuery(input)?.prompt;
}
