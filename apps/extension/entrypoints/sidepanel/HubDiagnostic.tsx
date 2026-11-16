import { useEffect, useRef, useState, type FormEvent } from "react";

export function HubDiagnostic({ origin }: { origin: string }) {
  const [status, setStatus] = useState("尚未检查");
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => {
    const pending = current.current;
    current.current = null;
    pending?.abort();
  }, []);

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (current.current) return;
    const token = String(new FormData(event.currentTarget).get("token") ?? "").trim();
    const request = new AbortController();
    current.current = request;
    setBusy(true);
    setStatus("连接中…");
    const start = performance.now();
    const timeout = setTimeout(() => request.abort(), 5_000);
    let result: string;
    try {
      const response = await fetch(`${origin}/v1/connection-check`, {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: request.signal,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.status === 401) result = "未认证（HTTP 401）";
      else if (response.status === 200 && (await response.json())?.ok === true) {
        result = "已连接（HTTP 200）";
      } else result = `响应异常（HTTP ${response.status}）`;
    } catch {
      result = request.signal.aborted ? "连接超时" : "无法连接，请检查证书、网络或局域网权限。";
    } finally {
      clearTimeout(timeout);
    }
    if (current.current !== request) return;
    current.current = null;
    setStatus(`${result} · ${Math.round(performance.now() - start)} ms`);
    setBusy(false);
  }

  return (
    <form onSubmit={check}>
      <h2>Hub 连接诊断</h2>
      <p>{origin}</p>
      <label>
        临时凭证
        <input name="token" type="password" autoComplete="off" disabled={busy} />
      </label>
      <button type="submit" disabled={busy}>检查 Hub 连接</button>
      <p role="status">{status}</p>
    </form>
  );
}
