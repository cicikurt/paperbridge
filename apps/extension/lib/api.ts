import { browser } from "wxt/browser";
export async function request<T = unknown>(
  action: string,
  payload: unknown = {},
): Promise<T> {
  const result = await browser.runtime.sendMessage({
    channel: "paperbridge-ui",
    action,
    payload,
  });
  if (!result || result.error)
    throw new Error(result?.error ?? "Extension connection unavailable.");
  return result.value;
}
