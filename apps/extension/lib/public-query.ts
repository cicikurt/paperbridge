import { validatePublicQuery, type PublicQuery } from "@paperbridge/contracts";

const prompts = {
  en: "Explain how universities generally define current student enrollment status on public forms. Cite publicly available sources. Do not make an eligibility decision.",
  zh: "请说明高校在公开表单中通常如何定义当前在读学生身份。请引用公开来源，不判断任何人的申请资格。",
};

export const admissionsQuery = {
  schemaVersion: 1,
  formRef: "demo-admissions",
  questionRef: "status-definition",
  language: "en",
} as const satisfies PublicQuery;

export function publicPrompt(input: unknown) {
  if (!validatePublicQuery(input)) return;
  const query = input as PublicQuery;
  if (
    query.formRef === admissionsQuery.formRef &&
    query.questionRef === admissionsQuery.questionRef
  ) {
    return prompts[query.language];
  }
}
