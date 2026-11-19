import type { SyncStatus } from "./sync-types";

export interface HubDiagnostic {
  kind: string;
  title: string;
  steps: readonly string[];
  retryAt?: string;
}

const help = {
  permission: [
    "Host access required",
    "Use Enable Hub sync to authorize the saved host, or Authorize host and pair for a new connection. Only approve the Hub you trust.",
  ],
  authentication: [
    "Pair this device again",
    "Ask the Hub administrator for a new one-time code. Use Pair again or change Hub; an expired or revoked credential cannot resume sync.",
  ],
  forbidden: [
    "Device access denied",
    "Ask the Hub administrator to check this device’s access. Repeated retries do not grant access.",
  ],
  rate: [
    "Hub request limit reached",
    "A previous request was rate limited. Avoid repeated Sync now clicks; the existing sync scheduler handles retries. If a future retry time is available, it is shown below.",
  ],
  network: [
    "Network or TLS check needed",
    "Check that the Hub is running and reachable on your network. Ask the administrator to verify its HTTPS address and trusted certificate chain. The browser cannot distinguish network, timeout and TLS failures here. Never disable certificate verification.",
  ],
  local: [
    "Local storage needs attention",
    "Check available disk space and browser storage restrictions, then retry with Sync now. Do not clear extension data: queued local edits may not be on the Hub.",
  ],
  protocol: [
    "Hub response not supported",
    "Check that the extension and Hub use compatible versions with the administrator. Sync is stopped; do not keep retrying the same unsupported response.",
  ],
  epoch: [
    "Hub vault changed",
    "Review held operations before pairing again. Do not assume old queued edits belong in the replacement vault.",
  ],
  conflict: [
    "Review memory conflicts",
    "Open the affected memories and their Sync needs review details. Conflicted memories are excluded from automatic filling; do not delete local data just to dismiss the warning.",
  ],
  offline: [
    "Browser reports offline",
    "Reconnect to your network, then use the existing sync controls. Being online does not prove that the Hub is reachable or authenticated.",
  ],
  paused: [
    "Sync is paused",
    "When ready, review the download consent and use Enable Hub sync. Local work can continue while sync is paused.",
  ],
  disabled: [
    "Paired; sync is off",
    "Pairing alone does not download or synchronize memories. Review the download consent before using Enable Hub sync.",
  ],
  unpaired: [
    "No confirmed Hub connection",
    "Enter a trusted HTTPS Hub address, device name and one-time code, then use Authorize host and pair. Local work does not require a Hub.",
  ],
  pairing: [
    "Pairing not confirmed",
    "Check the network and trusted HTTPS certificate with the administrator. Ask for a new one-time code and a review of any device created by this attempt before trying again. The cause cannot be determined from this result.",
  ],
  input: [
    "Check pairing details",
    "Use an HTTPS origin without credentials, path, query or fragment, a device name and the administrator’s one-time code.",
  ],
  busy: [
    "Pairing already in progress",
    "Wait for the current pairing attempt to finish before trying again.",
  ],
  unknown: [
    "Hub action could not be completed",
    "Check the connection status below and reopen Settings if it appears stale. No diagnostic details or credentials are included in this message.",
  ],
} as const;

function diagnostic(kind: keyof typeof help): HubDiagnostic {
  if (!Object.hasOwn(help, kind)) return diagnostic("unknown");
  const [title, ...steps] = help[kind];
  return { kind, title, steps };
}

// Exact allowlist only. Unknown exceptions may contain credentials or private URLs.
export function hubActionDiagnostic(error: unknown): HubDiagnostic {
  const message = error instanceof Error ? error.message : "";
  if (
    [
      "Access to the selected Hub host was declined.",
      "Authorize the selected Hub host before pairing.",
      "MISSING_PERMISSION",
    ].includes(message)
  )
    return diagnostic("permission");
  if (
    [
      "Enter an HTTPS Hub address with no path, query or fragment.",
      "Enter an HTTPS Hub address without credentials.",
      "Enter a valid HTTPS Hub origin, device name and one-time code.",
      "Enter a device name and a valid one-time pairing code.",
      "INVALID_INPUT",
    ].includes(message)
  )
    return diagnostic("input");
  if (message === "Pairing is already in progress.") return diagnostic("busy");
  if (
    message ===
    "Pairing could not be confirmed. Check the network and trusted Hub certificate, then ask the administrator for a new code and to review any device created by this attempt."
  )
    return diagnostic("pairing");
  return diagnostic("unknown");
}

export function hubDiagnostics(
  sync?: SyncStatus,
  online = true,
  now = Date.now(),
): HubDiagnostic[] {
  const result: HubDiagnostic[] = [];
  if (!online) result.push(diagnostic("offline"));
  const connection = sync?.connection;
  if (!connection) return [...result, diagnostic("unpaired")];
  if (connection.status !== "active")
    result.push(diagnostic(connection.status));
  else if (connection.retryReason) {
    const item = diagnostic(connection.retryReason);
    // Invalid, stale or implausibly distant timestamps must not produce misleading dates.
    if (
      Number.isFinite(now) &&
      Number.isFinite(connection.retryAt) &&
      connection.retryAt > now &&
      connection.retryAt - now <= 7 * 24 * 60 * 60 * 1000 &&
      Math.abs(connection.retryAt) <= 8.64e15
    )
      item.retryAt = new Date(connection.retryAt).toISOString();
    result.push(item);
  }
  if (sync.conflicts.length) result.push(diagnostic("conflict"));
  return result;
}
