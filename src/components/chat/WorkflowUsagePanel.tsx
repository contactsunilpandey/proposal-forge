"use client";
import { useEffect, useState } from "react";
import type { WorkflowUsageSummary } from "@/lib/observability/types";

export function WorkflowUsagePanel({ workflowId, active, isOpen }: { workflowId?: string | null; active: boolean; isOpen: boolean }) {
  const [result, setResult] = useState<{ workflowId: string; usage: WorkflowUsageSummary } | null>(null);
  useEffect(() => {
    if (!workflowId || !isOpen) return;
    let cancelled = false;
    const load = async () => {
      const response = await fetch(`/api/observability/usage?workflowId=${encodeURIComponent(workflowId)}`, { cache: "no-store" });
      if (response.ok && !cancelled) setResult({ workflowId, usage: await response.json() });
    };
    void load();
    const timer = active ? window.setInterval(load, 3000) : undefined;
    return () => { cancelled = true; if (timer) window.clearInterval(timer); };
  }, [workflowId, active, isOpen]);
  const usage = result && result.workflowId === workflowId ? result.usage : null;
  if (!isOpen) return null;
  return <div className="border-t border-slate-800 bg-slate-950/90 px-4 py-3 text-xs text-slate-300">
    <div className="font-semibold text-indigo-300">AI Usage</div>
    {!workflowId && <p className="mt-2 text-slate-500">Usage becomes available after the proposal workflow starts.</p>}
    {workflowId && !usage && <p className="mt-2 text-slate-500">Loading usage information...</p>}
    {usage && <>
    <p className="mt-1 text-slate-300">{usage.totalTokens.toLocaleString()} tokens · ${usage.estimatedCostUsd.toFixed(6)} estimated</p>
    <div className="mt-2 grid gap-2 md:grid-cols-3">
      <UsageGroup title="By node" rows={usage.byNode.map(x => [x.node, x])} />
      <UsageGroup title="By section" rows={usage.bySection.map(x => [x.section, x])} />
      <UsageGroup title="By model" rows={usage.byModel.map(x => [x.model, x])} />
    </div>
    <p className="mt-2 text-slate-500">Input {usage.inputTokens.toLocaleString()} · cached {usage.cachedInputTokens.toLocaleString()} · output {usage.outputTokens.toLocaleString()} · reasoning {usage.reasoningTokens.toLocaleString()}{usage.missingUsageEvents ? ` · ${usage.missingUsageEvents} call(s) missing provider usage` : ""}</p>
    </>}
  </div>;
}

function UsageGroup({ title, rows }: { title: string; rows: Array<[string, { totalTokens: number; estimatedCostUsd: number }]> }) {
  return <div><div className="mb-1 font-medium text-slate-400">{title}</div>{rows.map(([name, row]) => <div key={name} className="flex justify-between gap-2"><span className="truncate" title={name}>{name}</span><span>{row.totalTokens.toLocaleString()} · ${row.estimatedCostUsd.toFixed(6)}</span></div>)}</div>;
}
