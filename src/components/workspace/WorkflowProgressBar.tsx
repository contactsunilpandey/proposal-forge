"use client";

import { useEffect, useState } from "react";
import type { WorkflowProgress } from "@/lib/workflow/workflow-progress";
import type { WorkflowExecutionState, WorkflowRunStatus } from "@/lib/workflow/workflow-status";

function formatElapsed(startedAt: string | null, nowMs: number): string | null {
  if (!startedAt) return null;
  const startedMs = Date.parse(startedAt);
  if (!Number.isFinite(startedMs) || nowMs < startedMs) return null;
  const totalSeconds = Math.floor((nowMs - startedMs) / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatCheckpointTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function executionBadge(
  status: WorkflowRunStatus,
  executionState?: WorkflowExecutionState,
): { label: string; bg: string; color: string } | null {
  const effective = executionState || (status === "running" ? "direct" : status === "not_started" ? "idle" : status);
  switch (effective) {
    case "direct":
      return { label: "Live · Running on server", bg: "rgba(59,130,246,0.16)", color: "#60a5fa" };
    case "background_running":
      return { label: "Live · Worker running", bg: "rgba(59,130,246,0.16)", color: "#60a5fa" };
    case "background_queued":
      return { label: "Queued · Waiting for worker", bg: "rgba(234,179,8,0.16)", color: "#facc15" };
    case "worker_offline":
      return { label: "Stalled · Worker offline", bg: "rgba(245,158,11,0.2)", color: "#fbbf24" };
    case "interrupted":
      return { label: "Interrupted · No active run", bg: "rgba(245,158,11,0.2)", color: "#fbbf24" };
    case "failed":
      return { label: "Paused · Error", bg: "rgba(239,68,68,0.18)", color: "#f87171" };
    case "waiting_for_input":
      return { label: "Action required", bg: "rgba(234,179,8,0.16)", color: "#facc15" };
    case "completed":
      return { label: "Completed", bg: "rgba(34,197,94,0.16)", color: "#4ade80" };
    default:
      return null;
  }
}

export function WorkflowProgressBar({
  progress,
  status,
  executionState,
  statusDetail,
  fallbackMessage,
}: {
  progress?: WorkflowProgress | null;
  status: WorkflowRunStatus;
  executionState?: WorkflowExecutionState;
  statusDetail?: string;
  fallbackMessage?: string;
}) {
  const [tick, setTick] = useState<{ nowMs: number; fallbackStartMs: number | null }>(() => ({
    nowMs: Date.now(),
    fallbackStartMs: null,
  }));

  const isActivelyExecuting = status === "running" && executionState !== "worker_offline";

  useEffect(() => {
    if (!isActivelyExecuting) return;
    const startedMs = Date.now();
    const timer = window.setInterval(() => {
      setTick({ nowMs: Date.now(), fallbackStartMs: startedMs });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActivelyExecuting, progress?.startedAt]);

  const hasPercent = Boolean(progress && progress.percent > 0);
  if (!hasPercent && status !== "running") return null;

  const isIndeterminate = isActivelyExecuting && !hasPercent;
  const headline = isIndeterminate
    ? fallbackMessage || progress?.label || "Starting proposal workflow…"
    : status === "failed"
      ? `Paused at ${progress!.percent}% — ${progress!.label}`
      : `${progress!.percent}% — ${progress!.label}`;
  const effectiveStartedAt =
    progress?.startedAt ??
    (tick.fallbackStartMs ? new Date(tick.fallbackStartMs).toISOString() : null);
  const elapsed = isActivelyExecuting
    ? formatElapsed(effectiveStartedAt, tick.nowMs)
    : null;
  const shortCheckpoint = progress?.lastCheckpointId
    ? progress.lastCheckpointId.slice(0, 8)
    : null;
  const savedAt = !isActivelyExecuting ? formatCheckpointTime(progress?.lastCheckpointAt) : null;
  const badge = executionBadge(status, executionState);
  const showDetail =
    Boolean(statusDetail) &&
    statusDetail !== headline &&
    statusDetail !== progress?.label &&
    (executionState === "interrupted" ||
      executionState === "worker_offline" ||
      executionState === "background_queued" ||
      status === "failed");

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
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <strong className="ui-activity-row">
            {isActivelyExecuting && <span className="ui-spinner" aria-hidden="true" />}
            <span>{headline}</span>
          </strong>
          {badge && (
            <span
              data-testid="workflow-execution-badge"
              style={{
                fontSize: "0.72rem",
                fontWeight: 600,
                padding: "0.12rem 0.5rem",
                borderRadius: "999px",
                background: badge.bg,
                color: badge.color,
              }}
            >
              {badge.label}
            </span>
          )}
        </div>
        <span style={{ display: "flex", gap: "0.75rem", opacity: 0.8, fontSize: "0.78rem", flexWrap: "wrap" }}>
          {progress?.activeModel && <span>Model: {progress.activeModel}</span>}
          {shortCheckpoint && <span>Checkpoint: {shortCheckpoint}</span>}
          {savedAt && <span>Saved: {savedAt}</span>}
          {elapsed && <span>Elapsed: {elapsed}</span>}
        </span>
      </div>
      {showDetail && (
        <div style={{ fontSize: "0.78rem", opacity: 0.88 }} role="status">
          {statusDetail}
        </div>
      )}
      {isActivelyExecuting && progress?.liveActivity && (
        <div
          data-testid="workflow-live-activity"
          style={{ fontSize: "0.76rem", opacity: 0.82, display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
        >
          {progress.liveActivity.completedCalls > 0 || progress.liveActivity.failedCalls > 0 ? (
            <>
              <span>
                Live AI calls: {progress.liveActivity.completedCalls} succeeded
                {progress.liveActivity.failedCalls > 0
                  ? ` · ${progress.liveActivity.failedCalls} failed`
                  : ""}
              </span>
              {progress.liveActivity.lastNode && (
                <span>
                  · Last: {progress.liveActivity.lastNode}
                  {progress.liveActivity.lastSection ? ` (${progress.liveActivity.lastSection})` : ""}
                  {progress.liveActivity.lastModel ? ` via ${progress.liveActivity.lastModel}` : ""}
                  {progress.liveActivity.lastErrorCode ? ` [${progress.liveActivity.lastErrorCode}]` : ""}
                </span>
              )}
            </>
          ) : (
            <span>
              Waiting for model response{progress.activeModel ? ` from ${progress.activeModel}` : ""}…
            </span>
          )}
        </div>
      )}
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
                executionState === "interrupted" || executionState === "worker_offline"
                  ? "#f59e0b"
                  : status === "failed"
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
