"use client";

import { useCallback, useEffect, useState } from "react";

type Policy = "automatic" | "direct" | "background";
type ExecutionStatus = {
  policy: Policy;
  effectiveMode: "direct" | "background";
  worker: { online: boolean; count: number; lastSeen: string | null };
  jobs: { queued: number; running: number };
};

export function ExecutionPolicyPanel({ onError }: { onError: (message: string) => void }) {
  const [status, setStatus] = useState<ExecutionStatus>();
  const [selected, setSelected] = useState<Policy>("automatic");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const response = await fetch("/api/admin/execution");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not read execution settings.");
    setStatus(data);
    setSelected(data.policy);
  }, []);
  useEffect(() => { void load().catch((error) => onError(error.message)); }, [load, onError]);
  if (!status) return <section className="dashboard-detail"><h3>Workflow execution</h3><p>Checking worker status…</p></section>;
  const descriptions: Record<Policy, string> = {
    automatic: "Local providers use background jobs; paid providers run directly.",
    direct: "Run the substantial workflow inside the web request.",
    background: "Queue substantial workflow operations for a durable worker.",
  };
  return <section className="dashboard-detail">
    <h3>Workflow execution</h3>
    <p className="ui-muted">Live chat and lightweight lookups always remain direct.</p>
    <div className="ai-profile-options">{(["automatic", "direct", "background"] as Policy[]).map((policy) =>
      <label key={policy} data-selected={selected === policy}>
        <input type="radio" name="execution-policy" checked={selected === policy} onChange={() => setSelected(policy)}/>
        <span><strong>{policy[0].toUpperCase() + policy.slice(1)}</strong><small>{descriptions[policy]}</small></span>
      </label>)}</div>
    <dl>
      <div><dt>Effective mode</dt><dd>{status.effectiveMode}</dd></div>
      <div><dt>Matching worker</dt><dd>{status.worker.online ? `Online (${status.worker.count})` : "Offline"}</dd></div>
      <div><dt>Jobs</dt><dd>{status.jobs.running} running · {status.jobs.queued} queued</dd></div>
    </dl>
    {notice && <p role="status">{notice}</p>}
    <button disabled={busy || selected === status.policy} onClick={async () => {
      setBusy(true); setNotice("");
      try {
        const response = await fetch("/api/admin/execution", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ policy: selected }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not update execution settings.");
        setStatus(data); setNotice("Execution policy updated for new operations.");
      } catch (error) { onError(error instanceof Error ? error.message : "Could not update execution settings."); }
      finally { setBusy(false); }
    }}>{busy ? "Updating…" : "Update execution policy"}</button>
  </section>;
}
