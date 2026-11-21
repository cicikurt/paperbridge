import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { clearLiveSession, handle, invalidateLiveTask, memoryStore, protection } from "../lib/controller";
import { reviewBackup, vaultLocked } from "../lib/protected-storage";
import { hubHostPattern } from "../lib/hub-origin";
import { HubTransport, pairInput } from "../lib/hub-transport";
import { SyncClient } from "../lib/sync-client";
import { validateMemory } from "@paperbridge/contracts";
import type { EpochReview, ReviewDecision } from "../lib/sync-types";

const alarm = "paperbridge-hub";
const unavailable = "Operation unavailable or stale. Rescan and try again.";
const identifier = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256;
const version = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function reviewDecision(payload: unknown): ReviewDecision {
  if (!payload || typeof payload !== "object") throw new Error("INVALID_INPUT");
  const { key, choice, approve, facts, replacement } =
    payload as ReviewDecision;
  if (
    !key ||
    typeof key !== "object" ||
    Object.keys(key).length !== 7 ||
    !identifier(key.connectionId) ||
    !identifier(key.noteId) ||
    !version(key.generation) ||
    !version(key.localRevision) ||
    !version(key.vaultEpoch) ||
    !version(key.hubRevision) ||
    key.hubRevision < 1 ||
    typeof key.deleted !== "boolean" ||
    !["adopt", "publish", "merge", "delete", "restore"].includes(choice) ||
    (approve !== undefined && typeof approve !== "boolean") ||
    (replacement !== undefined &&
      (!replacement ||
        typeof replacement !== "object" ||
        Object.keys(replacement).length !== 2 ||
        ![
          "name",
          "email",
          "school",
          "major",
          "enrollmentDate",
          "status",
        ].includes(replacement.key) ||
        typeof replacement.value !== "string" ||
        !replacement.value.trim() ||
        replacement.value.length > 2000 ||
        choice !== "restore" ||
        facts !== undefined)) ||
    (facts !== undefined &&
      !validateMemory({
        schemaVersion: 1,
        id: key.noteId,
        revision: 0,
        markdown: "",
        facts,
        deleted: false,
        updatedAt: "",
      }))
  )
    throw new Error("INVALID_INPUT");
  return { key, choice, approve, facts, replacement };
}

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
  const vaultOpen = () => !protection || protection.unlocked;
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
  const wakeSync = () => {
    if (enabledBuild && vaultOpen()) sync.wake();
  };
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
        if (!vaultOpen() || controller.signal.aborted || !(await allowed(origin))) return;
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
      if (!paired) wakeSync();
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
    if (action === "hub-accept-epoch") {
      const review = value as EpochReview;
      if (
        Object.keys(value).length !== 5 ||
        !version(review.generation) ||
        !version(review.vaultEpoch) ||
        !version(review.observedEpoch) ||
        !Array.isArray(review.scope) ||
        !review.scope.every(
          (entry) =>
            Array.isArray(entry) &&
            entry.length === 2 &&
            identifier(entry[0]) &&
            version(entry[1]),
        )
      )
        throw new Error("INVALID_INPUT");
      await memoryStore.acceptEpoch(review);
      sync.cancel();
      notify(true);
      return true;
    }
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
    if (action.startsWith("vault-")) {
      return enqueue(async () => {
        if (!protection) return { error: unavailable };
        if (action === "vault-status") return { value: await protection.status(memoryStore) };
        if (action === "vault-lock") {
          pairing?.controller.abort();
          sync.cancel();
          clearLiveSession();
          protection.lock();
          void browser.runtime.sendMessage({ channel: "paperbridge-vault-locked" }).catch(() => {});
          return { value: true };
        }
        if (action === "vault-backup" || action === "vault-checkpoint") {
          protection.requireKey();
          return { value: await protection.backup(memoryStore, await memoryStore.notes.toArray(), action === "vault-checkpoint") };
        }
        if (action === "vault-restore") {
          protection.requireKey();
          if (typeof payload?.file !== "string" || typeof payload.code !== "string" ||
              typeof payload.checkpoint !== "string") return { error: "Select a backup and enter its verification details." };
          const notes = await reviewBackup(payload.file, payload.code, payload.checkpoint);
          await memoryStore.restoreProtectedNotes(notes);
          notify(true);
          return { value: notes.filter((note) => !note.deleted).length };
        }
        if (typeof payload?.secret !== "string" || payload.secret.length > 200)
          return { error: "Enter a valid passphrase or recovery code." };
        let code: string | undefined;
        if (action === "vault-setup") code = await protection.setup(memoryStore, payload.secret);
        else if (action === "vault-unlock") await protection.unlock(memoryStore, payload.secret, payload.recovery === true);
        else return { error: unavailable };
        wakeSync();
        return { value: { code } };
      }).catch((error: unknown) => ({ error: error instanceof Error ? error.message : unavailable }));
    }
    if (action === "hub-pair") {
      if (!vaultOpen()) return Promise.resolve({ error: vaultLocked });
      return enabledBuild
        ? pair(payload)
        : Promise.resolve({ error: unavailable });
    }
    if (action === "hub-review" || action === "hub-resolve") {
      if (!vaultOpen()) return Promise.resolve({ error: vaultLocked });
      return (async () => {
        if (!enabledBuild) throw new Error("UNAVAILABLE");
        if (action === "hub-resolve") {
          const decision = reviewDecision(payload);
          return {
            value: await sync.review(
              decision.key.connectionId,
              decision.key.noteId,
              decision,
            ),
          };
        }
        if (
          !payload ||
          typeof payload !== "object" ||
          Object.keys(payload).length !== 2 ||
          !identifier(payload.connectionId) ||
          !identifier(payload.noteId)
        )
          throw new Error("INVALID_INPUT");
        return {
          value: await sync.review(payload.connectionId, payload.noteId),
        };
      })().catch((error: unknown) => {
        const message = error instanceof Error && error.message;
        const detail =
          message === "protocol"
            ? "The Hub response is unsupported. Check that the Hub has been upgraded."
            : message === "stale" || message === "STALE"
              ? "One version changed or the Hub memory is unavailable. Refresh the comparison."
              : message === "authentication"
                ? "The Hub credential is expired or revoked."
                : message === "network" || message === "rate"
                  ? "The Hub is temporarily unavailable. Try again after the retry period."
                  : unavailable;
        return { error: detail };
      });
    }
    return enqueue(async () => {
      if (!vaultOpen()) return { error: vaultLocked };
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
        wakeSync();
      }
      return { value };
    }).catch(() => ({ error: unavailable }));
  });

  if (protection) browser.runtime.onConnect.addListener((port) => {
    if (port.name === "paperbridge-vault-session" && (
      port.sender?.id !== browser.runtime.id ||
      port.sender.url !== browser.runtime.getURL("/sidepanel.html") || !vaultOpen()
    )) port.disconnect();
  });

  const sidePanel = browser.sidePanel;
  if (typeof sidePanel?.open === "function") {
    browser.action.onClicked.addListener((tab) => {
      // Let Chrome grant activeTab on the action before opening the panel.
      void sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    });
    void sidePanel
      .setPanelBehavior({ openPanelOnActionClick: false })
      .catch(() => {});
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
    wakeSync();
  }

  browser.alarms.onAlarm.addListener((event) => {
    if (event.name === alarm) wakeSync();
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
