import { useState, type FormEvent } from "react";
import { request } from "../../lib/api";
import { maxBackupBytes } from "../../lib/protected-storage";

export function ProtectedBackups() {
  const [checkpoint, setCheckpoint] = useState("");
  const [sourceCheckpoint, setSourceCheckpoint] = useState("");
  const [code, setCode] = useState("");
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Backup operation failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    const archive = await request<string>("vault-backup");
    const url = URL.createObjectURL(
      new Blob([archive], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "paperbridge-encrypted-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function restore(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    void run(async () => {
      if (file.size > maxBackupBytes)
        throw new Error("This backup exceeds the supported size.");
      const count = await request<number>("vault-restore", {
        file: await file.text(),
        code,
        checkpoint: sourceCheckpoint.trim(),
      });
      setMessage(
        `Restored ${count} active memories. Pair again before syncing.`,
      );
    }).finally(() => setCode(""));
  }

  return (
    <details>
      <summary>Encrypted backup</summary>
      <p>
        Backups contain saved memories and deletions. The recovery code belongs
        with your private keys, away from the archive.
      </p>
      <button disabled={busy} onClick={() => void run(download)}>
        Download encrypted backup
      </button>
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setCheckpoint(await request<string>("vault-checkpoint"));
          })
        }
      >
        Show current restore checkpoint
      </button>
      {checkpoint && (
        <p>
          <output
            aria-label="Current restore checkpoint"
            style={{ overflowWrap: "anywhere" }}
          >
            {checkpoint}
          </output>
        </p>
      )}
      <form onSubmit={restore}>
        <p>
          Restore into a fresh profile. Get the checkpoint from the current
          source profile while changes are paused. Without it, keep the archive
          isolated.
        </p>
        <label>
          Encrypted backup file
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => setFile(event.target.files?.[0])}
            required
          />
        </label>
        <label>
          Source recovery code
          <input
            type="password"
            autoComplete="off"
            value={code}
            maxLength={64}
            onChange={(event) => setCode(event.target.value)}
            required
          />
        </label>
        <label>
          Current source checkpoint
          <input
            value={sourceCheckpoint}
            maxLength={64}
            onChange={(event) => setSourceCheckpoint(event.target.value)}
            required
          />
        </label>
        <button disabled={busy} type="submit">
          Verify and restore backup
        </button>
      </form>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
