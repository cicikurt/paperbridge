import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { handle, invalidateLiveTask, memoryStore } from "../lib/controller";
import { hubHostPattern } from "../lib/hub-origin";
import { HubTransport, pairInput } from "../lib/hub-transport";
import { SyncClient } from "../lib/sync-client";

const alarm = "paperbridge-hub";
const unavailable = "Operation unavailable or stale. Rescan and try again.";
const identifier = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256;

export default defineBackground(() => {
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>) {
    const result = queue.then(work, work);
    queue = result;
    return result;
  }

  const enabledBuild = browser.runtime
    .getManifest()
    .optional_host_permissions?.includes("https://*/*");
  const hub = new HubTransport();
  const allowed = (origin: string) =>
    browser.permissions.contains({ origins: [hubHostPattern(origin)] });
  const notify = (memoryChanged: boolean) => {
    if (memoryChanged) invalidateLiveTask();
    void browser.runtime
      .sendMessage({
        channel: "paperbridge-sync-update",
        memoryChanged,
      })
      .catch(() => {});
  };
  const sync = new SyncClient(memoryStore, hub, {
    commit: enqueue,
    allowed,
    changed: notify,
  });
  let pairing: { origin: string; controller: AbortController } | undefined;

  async function removeUnusedGrants(origin?: string) {
    const live = await memoryStore.hubConnections.get("active");
    const activeHost = live && hubHostPattern(live.origin);
    const required = browser.runtime.getManifest().host_permissions ?? [];
    const candidates = origin
      ? [hubHostPattern(origin)]
      : ((await browser.permissions.getAll()).origins ?? []);
    const origins = candidates.filter(
      (pattern) =>
        pattern.startsWith("https://") &&
        pattern !== activeHost &&
        !required.includes(pattern),
    );
    if (origins.length) await browser.permissions.remove({ origins });
  }

  async function pair(payload: unknown) {
    let input: ReturnType<typeof pairInput>;
    try {
      input = pairInput(payload);
    } catch {
      return {
        error: "Enter a valid HTTPS Hub origin, device name and one-time code.",
      };
    }
    if (pairing) return { error: "Pairing is already in progress." };
    const { origin, displayName } = input;
    const controller = new AbortController();
    pairing = { origin, controller };
    let paired = false;
    try {
      const fence = await enqueue(async () => {
        if (controller.signal.aborted || !(await allowed(origin))) return;
        sync.cancel();
        return memoryStore.beginPair();
      });
      if (fence === undefined || controller.signal.aborted)
        return { error: "Authorize the selected Hub host before pairing." };
      const identity = await hub.pair(input, controller.signal);
      paired = await enqueue(
        async () =>
          !controller.signal.aborted &&
          (await allowed(origin)) &&
          (await memoryStore.finishPair(
            fence,
            { origin, displayName },
            identity,
          )),
      );
      if (!paired) throw new Error("STALE");
      return { value: true };
    } catch {
      return {
        error:
          "Pairing could not be confirmed. Check the network and trusted Hub certificate, then ask the administrator for a new code and to review any device created by this attempt.",
      };
    } finally {
      try {
        await enqueue(() => removeUnusedGrants(paired ? undefined : origin));
      } catch {
        // Any remaining grant stays excluded from the form tools.
      }
      pairing = undefined;
      if (!paired) sync.wake();
    }
  }

  const manageSync = async (action: string, value: unknown) => {
    if (
      !value ||
      typeof value !== "object" ||
      !("connectionId" in value) ||
      !identifier(value.connectionId)
    )
      throw new Error("INVALID_INPUT");
    const { connectionId } = value;
    if (action === "hub-approve") {
      if (
        Object.keys(value).length !== 3 ||
        !("noteId" in value) ||
        !identifier(value.noteId) ||
        !("revision" in value) ||
        typeof value.revision !== "number" ||
        !Number.isSafeInteger(value.revision) ||
        value.revision < 1
      )
        throw new Error("INVALID_INPUT");
      await memoryStore.approve(connectionId, value.noteId, value.revision);
      return true;
    }
    if (Object.keys(value).length !== 1) throw new Error("INVALID_INPUT");
    const live = await memoryStore.hubConnections.get("active");
    if (live?.connectionId !== connectionId) throw new Error("STALE");
    if (action === "hub-pause") {
      await memoryStore.setConnection(connectionId, "pause");
      pairing?.controller.abort();
      sync.cancel();
    } else if (action === "hub-enable" || action === "hub-retry") {
      if (!(await allowed(live.origin))) {
        await memoryStore.setConnection(connectionId, "permission");
        throw new Error("MISSING_PERMISSION");
      }
      await memoryStore.setConnection(
        connectionId,
        action === "hub-enable" ? "enable" : "retry",
      );
      sync.cancel();
    } else throw new Error("INVALID_INPUT");
    return true;
  };

  browser.runtime.onMessage.addListener((message, sender) => {
    if (
      sender.id !== browser.runtime.id ||
      sender.url !== browser.runtime.getURL("/sidepanel.html") ||
      message?.channel !== "paperbridge-ui" ||
      typeof message.action !== "string"
    )
      return;
    const { action, payload } = message;
    if (action === "hub-pair") {
      return enabledBuild
        ? pair(payload)
        : Promise.resolve({ error: unavailable });
    }
    return enqueue(async () => {
      const hubAction = action.startsWith("hub-");
      if (hubAction && !enabledBuild) throw new Error("UNAVAILABLE");
      const value = hubAction
        ? await manageSync(action, payload)
        : await handle(action, payload, sync.running);
      if (action === "erase") {
        pairing?.controller.abort();
        sync.cancel();
        if (enabledBuild) notify(true);
      } else if (
        enabledBuild &&
        ["save", "forget", "hub-approve", "hub-enable", "hub-retry"].includes(
          action,
        )
      ) {
        sync.wake();
      }
      return { value };
    }).catch(() => ({ error: unavailable }));
  });

  const sidePanel = browser.sidePanel;
  if (typeof sidePanel?.open === "function") {
    browser.action.onClicked.addListener((tab) => {
      // Let Chrome grant activeTab on the action before opening the panel.
      void sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    });
    void sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  } else {
    browser.runtime.onInstalled.addListener(() => {
      void sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    });
  }
  if (!enabledBuild) return;

  function schedule() {
    void browser.alarms
      .get(alarm)
      .then(async (existing) => {
        if (!existing)
          await browser.alarms.create(alarm, { periodInMinutes: 1 });
      })
      .catch(() => {});
    sync.wake();
  }

  browser.alarms.onAlarm.addListener((event) => {
    if (event.name === alarm) sync.wake();
  });
  browser.runtime.onStartup.addListener(schedule);
  browser.permissions.onRemoved.addListener(() => {
    void enqueue(async () => {
      if (pairing && !(await allowed(pairing.origin)))
        pairing.controller.abort();
      const live = await memoryStore.hubConnections.get("active");
      if (!live || (await allowed(live.origin))) return;
      await memoryStore.setConnection(live.connectionId, "permission");
      sync.cancel();
      notify(false);
    }).catch(() => {});
  });
  schedule();
});
