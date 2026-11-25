import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { browser } from "wxt/browser";
import { FormAdapter } from "../lib/dom";

export default defineUnlistedScript(() => {
  const state = globalThis as typeof globalThis & { __paperbridge?: boolean };
  if (state.__paperbridge) return;
  state.__paperbridge = true;
  const adapter = new FormAdapter(document);
  browser.runtime.onMessage.addListener((message, sender) => {
    if (
      sender.id !== browser.runtime.id ||
      sender.tab ||
      !message ||
      message.channel !== "paperbridge-dom" ||
      message.url !== location.href
    )
      return;
    if (message.action === "scan") return Promise.resolve(adapter.scan());
    if (message.action === "begin") {
      adapter.begin();
      return Promise.resolve({ ok: true });
    }
    if (message.pageId !== adapter.pageId || message.url !== location.href)
      return Promise.resolve({ error: "STALE" });
    if (
      message.action === "apply" &&
      typeof message.fieldId === "string" &&
      typeof message.expected === "string" &&
      typeof message.value === "string" &&
      typeof message.signature === "string"
    ) {
      return adapter
        .apply(
          message.fieldId,
          message.expected,
          message.value,
          message.signature,
        )
        .then(() => ({ ok: true }))
        .catch(() => ({ error: "REJECTED" }));
    }
    if (message.action === "undo-status") return Promise.resolve({ available: adapter.canUndo });
    if (message.action === "undo") return Promise.resolve(adapter.undo());
  });
});
