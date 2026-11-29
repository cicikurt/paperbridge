/** v1 aliases remain stable. v2 adds bounded, readable, context-specific labels. */
export const legacyFactKeys = ["name", "email", "school", "major", "enrollmentDate", "status"] as const;
export type LegacyFactKey = (typeof legacyFactKeys)[number];
export type ExtensibleFactKey = LegacyFactKey | `custom:${string}`;
// No control characters, markup, paths, invisible/bidi characters or empty labels.
export const customFactKeyPattern = "^custom:[A-Za-z0-9\\u00c0-\\u024f\\u3400-\\u9fff][A-Za-z0-9\\u00c0-\\u024f\\u3400-\\u9fff _().-]{0,56}[A-Za-z0-9\\u00c0-\\u024f\\u3400-\\u9fff)]$";
export function isFactKey(value: unknown): value is ExtensibleFactKey {
  return typeof value === "string" && ((legacyFactKeys as readonly string[]).includes(value) || new RegExp(customFactKeyPattern).test(value));
}
export function factKeyLabel(key: ExtensibleFactKey): string {
  return key.startsWith("custom:") ? key.slice(7) : key;
}
export function factKeyFromLabel(label: string): ExtensibleFactKey | undefined {
  const normalized = label.trim().replace(/\s+/g, " ");
  const legacy = legacyFactKeys.find(key => key.toLowerCase() === normalized.toLowerCase());
  const key = legacy ?? `custom:${normalized.toLowerCase()}`;
  return isFactKey(key) ? key : undefined;
}
