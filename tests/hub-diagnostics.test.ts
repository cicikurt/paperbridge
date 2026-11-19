import { describe, expect, it } from "vitest";
import {
  hubActionDiagnostic,
  hubDiagnostics,
} from "../apps/extension/lib/hub-diagnostics";
import type { SyncStatus } from "../apps/extension/lib/sync-types";

function state(
  overrides: Partial<NonNullable<SyncStatus["connection"]>> = {},
): SyncStatus {
  return {
    connection: {
      connectionId: "id",
      origin: "https://private.invalid",
      deviceId: "device",
      displayName: "private name",
      tokenExpiresAt: "2027-01-01",
      status: "active",
      initialized: true,
      hasMore: false,
      retryAt: 0,
      ...overrides,
    },
    pending: 0,
    previousPending: 0,
    running: false,
    notes: {},
    conflicts: [],
  };
}

describe("Hub connection diagnostics", () => {
  it("safely handles a future or corrupt persisted status", () => {
    const sync = state();
    Object.assign(sync.connection!, { status: "unexpected-private-data" });
    expect(hubDiagnostics(sync)[0].kind).toBe("unknown");
    expect(JSON.stringify(hubDiagnostics(sync))).not.toContain(
      "unexpected-private-data",
    );
  });
  it.each([
    "permission",
    "authentication",
    "forbidden",
    "protocol",
    "epoch",
    "paused",
    "disabled",
  ] as const)("explains %s without connection identifiers", (status) => {
    const result = hubDiagnostics(state({ status }));
    expect(result[0].kind).toBe(status);
    expect(result[0].steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toMatch(/private.invalid|private name/);
  });
  it.each(["network", "rate", "local"] as const)(
    "explains %s retries",
    (retryReason) => {
      expect(hubDiagnostics(state({ retryReason }))[0].kind).toBe(retryReason);
    },
  );
  it("does not claim a network error proves a TLS failure", () => {
    const text = hubDiagnostics(
      state({ retryReason: "network" }),
    )[0].steps.join(" ");
    expect(text).toContain("cannot distinguish");
    expect(text).toContain("Never disable certificate verification");
  });
  it("does not treat paired, online or caught-up as new reachability proof", () => {
    expect(hubDiagnostics(state())).toEqual([]);
    expect(hubDiagnostics(undefined, true)[0].kind).toBe("unpaired");
    expect(hubDiagnostics(state({ status: "disabled" }))[0].steps[0]).toContain(
      "Pairing alone",
    );
    expect(hubDiagnostics(state(), false)[0].steps[0]).toContain(
      "does not prove",
    );
  });
  it("shows conflicts alongside offline and authentication help", () => {
    const sync = state({ status: "authentication" });
    sync.conflicts.push({
      connectionId: "id",
      noteId: "secret-note",
      reason: "collision",
    });
    const result = hubDiagnostics(sync, false);
    expect(result.map((x) => x.kind)).toEqual([
      "offline",
      "authentication",
      "conflict",
    ]);
    expect(JSON.stringify(result)).not.toContain("secret-note");
  });
  it("formats only bounded future retry timestamps without a countdown", () => {
    const now = Date.UTC(2026, 10, 19);
    expect(
      hubDiagnostics(
        state({ retryReason: "rate", retryAt: now + 60000 }),
        true,
        now,
      )[0].retryAt,
    ).toBe("2026-11-19T00:01:00.000Z");
    for (const retryAt of [
      NaN,
      Infinity,
      -1,
      now,
      now - 1,
      now + 8 * 86400000,
      9e15,
    ]) {
      expect(
        hubDiagnostics(state({ retryReason: "rate", retryAt }), true, now)[0]
          .retryAt,
      ).toBeUndefined();
    }
  });
  it("does not offer a retry date for paused connections", () => {
    expect(
      hubDiagnostics(
        state({
          status: "paused",
          retryReason: "network",
          retryAt: Date.now() + 60000,
        }),
      )[0].retryAt,
    ).toBeUndefined();
  });
});

describe("safe action errors", () => {
  it.each([
    ["Access to the selected Hub host was declined.", "permission"],
    ["Authorize the selected Hub host before pairing.", "permission"],
    ["MISSING_PERMISSION", "permission"],
    ["Enter an HTTPS Hub address without credentials.", "input"],
    ["Enter a valid HTTPS Hub origin, device name and one-time code.", "input"],
    ["Pairing is already in progress.", "busy"],
    [
      "Pairing could not be confirmed. Check the network and trusted Hub certificate, then ask the administrator for a new code and to review any device created by this attempt.",
      "pairing",
    ],
  ])("maps an exact known message", (message, kind) => {
    expect(hubActionDiagnostic(new Error(message)).kind).toBe(kind);
  });
  it.each([
    new Error("token=SECRET https://private.invalid/path?code=SECRET"),
    new TypeError("Failed to fetch SECRET"),
    { message: "SECRET" },
    "SECRET",
    new Error("MISSING_PERMISSION SECRET"),
    new Error("network"),
  ])("never renders unknown exception data", (error) => {
    const result = hubActionDiagnostic(error);
    expect(result.kind).toBe("unknown");
    expect(JSON.stringify(result)).not.toMatch(/SECRET|private.invalid/);
  });
});
