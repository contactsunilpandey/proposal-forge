"use client";

import { useEffect, useState } from "react";
import type { WorkflowProgress } from "@/lib/workflow/workflow-progress";
import type { WorkflowRunStatus } from "@/lib/workflow/workflow-status";

function formatElapsed(startedAt: string | null, nowMs: number): string | null {
  if (!startedAt) return null;
  const startedMs = Date.parse(startedAt);
  if (!Number.isFinite(startedMs) || nowMs < startedMs) return null;
  const totalSeconds = Math.floor((nowMs - startedMs) / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function WorkflowProgressBar({
  progress,
  status,
  fallbackMessage,
}: {
  progress?: WorkflowProgress | null;
  status: WorkflowRunStatus;
  fallbackMessage?: string;
}) {
  const [tick, setTick] = useState<{ nowMs: number; fallbackStartMs: number | null }>(() => ({
    nowMs: Date.now(),
    fallbackStartMs: null,
  }));

  useEffect(() => {
    if (status !== "running") return;
    const startedMs = Date.now();
    const timer = window.setInterval(() => {
      setTick({ nowMs: Date.now(), fallbackStartMs: startedMs });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status, progress?.startedAt]);

  const hasPercent = Boolean(progress && progress.percent > 0);
  if (!hasPercent && status !== "running") return null;

  const isIndeterminate = status === "running" && !hasPercent;
  const headline = isIndeterminate
    ? fallbackMessage || progress?.label || "Starting proposal workflow…"
    : status === "failed"
      ? `Paused at ${progress!.percent}% — ${progress!.label}`
      : `${progress!.percent}% — ${progress!.label}`;
  const effectiveStartedAt =
    progress?.startedAt ??
    (tick.fallbackStartMs ? new Date(tick.fallbackStartMs).toISOString() : null);
  const elapsed =
    status === "running"
      ? formatElapsed(effectiveStartedAt, tick.nowMs)
      : null;
  const shortCheckpoint = progress?.lastCheckpointId
    ? progress.lastCheckpointId.slice(0, 8)
    : null;

  return (
    <div
      className="workflow-progress-bar"
      style={{
        padding: "0.6rem 1rem",
        borderBottom: "1px solid var(--border, rgba(148,163,184,0.2))",
        display: "flex",
        flexDirection: "column",
        gap: "0.35rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", fontSize: "0.85rem" }}>
        <strong className="ui-activity-row">
          {status === "running" && <span className="ui-spinner" aria-hidden="true" />}
          <span>{headline}</span>
        </strong>
        <span style={{ display: "flex", gap: "0.75rem", opacity: 0.8, fontSize: "0.78rem", flexWrap: "wrap" }}>
          {progress?.activeModel && <span>Model: {progress.activeModel}</span>}
          {shortCheckpoint && <span>Checkpoint: {shortCheckpoint}</span>}
          {elapsed && <span>Elapsed: {elapsed}</span>}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Proposal workflow progress"
        aria-valuenow={isIndeterminate ? undefined : progress!.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="ui-progress-track"
        style={{ margin: 0 }}
      >
        {isIndeterminate ? (
          <div className="ui-progress-indeterminate" />
        ) : (
          <div
            style={{
              height: "100%",
              width: `${Math.min(100, Math.max(0, progress!.percent))}%`,
              background:
                status === "failed"
                  ? "#ef4444"
                  : progress!.percent === 100
                    ? "#22c55e"
                    : "#3b82f6",
              transition: "width 250ms ease",
            }}
          />
        )}
      </div>
    </div>
  );
}
