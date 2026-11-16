import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { handle } from "../lib/controller";

export default defineBackground(() => {
  // Serialize writes and authorization checks in one trusted extension context.
  let queue: Promise<unknown> = Promise.resolve();
  browser.runtime.onMessage.addListener((message, sender) => {
    if (
      sender.id !== browser.runtime.id ||
      sender.url !== browser.runtime.getURL("/sidepanel.html") ||
      message?.channel !== "paperbridge-ui"
    )
      return;
    const run = () =>
      handle(message.action, message.payload)
        .then((value) => ({ value }))
        .catch(() => ({
          error: "Operation unavailable or stale. Rescan and try again.",
        }));
    const result = queue.then(run, run);
    queue = result;
    return result;
  });
  browser.runtime.onInstalled.addListener(() => {
    void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  });
});
