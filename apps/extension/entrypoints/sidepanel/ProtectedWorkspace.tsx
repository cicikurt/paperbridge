import { useEffect, useState, type FormEvent } from "react";
import { browser } from "wxt/browser";
import { request } from "../../lib/api";
import { App } from "./App";
import { ProtectedBackups } from "./ProtectedBackups";

type VaultStatus = { configured: boolean; unlocked: boolean };

export function ProtectedWorkspace() {
  const [status, setStatus] = useState<VaultStatus>();
  const [secret, setSecret] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setStatus(await request<VaultStatus>("vault-status"));
    } catch {
      setMessage(
        "Protected storage is unavailable. Reload this panel and try again.",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (!status?.unlocked) return;
    const port = browser.runtime.connect({ name: "paperbridge-vault-session" });
    const closed = () => {
      setCode(undefined);
      setStatus({ configured: true, unlocked: false });
    };
    const lockMessage: Parameters<
      typeof browser.runtime.onMessage.addListener
    >[0] = (event, sender) => {
      if (
        sender.id === browser.runtime.id &&
        !sender.tab &&
        event?.channel === "paperbridge-vault-locked"
      )
        closed();
    };
    port.onDisconnect.addListener(closed);
    browser.runtime.onMessage.addListener(lockMessage);
    return () => {
      port.onDisconnect.removeListener(closed);
      browser.runtime.onMessage.removeListener(lockMessage);
      port.disconnect();
    };
  }, [status?.unlocked]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!status) return;
    if (!status.configured && secret !== confirmation) {
      setMessage("The passphrases differ.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await request<{ code?: string }>(
        status.configured ? "vault-unlock" : "vault-setup",
        { secret, recovery },
      );
      setCode(result.code);
      setStatus({ configured: true, unlocked: true });
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not unlock protected storage.",
      );
    } finally {
      setSecret("");
      setConfirmation("");
      setBusy(false);
    }
  }

  if (code)
    return (
      <main>
        <h1>Save your recovery code</h1>
        <p>
          Store this code separately from the browser profile. It unlocks this
          profile if you lose the passphrase.
        </p>
        <output style={{ overflowWrap: "anywhere" }}>{code}</output>
        <p>
          <button onClick={() => setCode(undefined)}>I saved the code</button>
        </p>
      </main>
    );

  if (status?.unlocked)
    return (
      <>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await request("vault-lock");
              setStatus({ configured: true, unlocked: false });
            } catch {
              setMessage(
                "Could not confirm the lock. Close this panel and quit Chrome.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Lock protected storage
        </button>
        {message && <p role="status">{message}</p>}
        <ProtectedBackups />
        <App />
      </>
    );

  return (
    <main>
      <h1>
        {status?.configured ? "Unlock protected storage" : "Protected storage"}
      </h1>
      {status && (
        <form onSubmit={submit}>
          {!status.configured && (
            <p>
              Set a passphrase to protect this profile. Existing PaperBridge
              data will be migrated when you set it up.
            </p>
          )}
          <label>
            {recovery ? "Recovery code" : "Passphrase"}
            <input
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
              required
              minLength={status.configured ? 1 : 16}
              maxLength={200}
            />
          </label>
          {!status.configured && (
            <label>
              Repeat passphrase
              <input
                type="password"
                autoComplete="off"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                required
              />
            </label>
          )}
          <button disabled={busy} type="submit">
            {status.configured ? "Unlock" : "Set up protection"}
          </button>
          {status.configured && (
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                setSecret("");
                setMessage("");
                setRecovery(!recovery);
              }}
            >
              {recovery ? "Use passphrase" : "Use recovery code"}
            </button>
          )}
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </main>
  );
}
