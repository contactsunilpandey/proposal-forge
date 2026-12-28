"use client";
import { useState } from "react";
import { Dialog } from "./Dialog";

export function AiReviewAutofill({ proposalId, kind, onApply }: { proposalId?: string; kind: "clarification" | "manager"; onApply: (data: Record<string, unknown>) => void }) {
  const [confirm, setConfirm] = useState(false), [loading, setLoading] = useState(false), [status, setStatus] = useState("");
  if (process.env.NODE_ENV === "production") return null;
  const run = async () => {
    setLoading(true); setStatus("");
    try {
      const response = await fetch("/api/proposal/review/ai-autofill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ proposalId, kind, confirmPaidCall: true }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI auto-fill failed");
      onApply(data);
      setStatus(data.local ? `Local AI draft filled with ${data.model}. Review before applying.` : `AI draft filled with ${data.model}. Estimated API cost: ₹${data.usage?.estimatedCostInr ?? "—"}. Review before applying.`);
    } catch (error) { setStatus(error instanceof Error ? error.message : "AI auto-fill failed"); }
    finally { setLoading(false); setConfirm(false); }
  };
  return <>
    <button type="button" disabled={!proposalId || loading} onClick={() => setConfirm(true)}>{loading ? "Running AI review…" : "AI fill with corrected text"}</button>
    {status && <p className="ui-muted" role="status">{status}</p>}
    {confirm && <Dialog title="Run configured AI review" onClose={() => setConfirm(false)}>
      <p>This development action sends the current {kind === "manager" ? "proposal and review findings" : "questions, analysis, and supporting evidence"} to the server-configured model. Local-only mode prevents OpenAI routing.</p>
      <p>The response fills drafts only; it does not submit or approve them. Paid profiles still require explicit confirmation on the server.</p>
      <div className="ui-row"><button type="button" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="primary" onClick={run}>Run AI review</button></div>
    </Dialog>}
  </>;
}
