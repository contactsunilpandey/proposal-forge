"use client";

import React, { useState, type ReactNode } from "react";
import {
  Eye,
  X,
  LayoutList,
  FileText,
  Code2,
  UserCheck,
  Loader2,
  AlertCircle,
} from "lucide-react";

export interface StageItem {
  name: string;
  input: unknown;
  output: unknown;
  humanInput?: unknown;
  isHITL?: boolean;
  status?:
    "completed" | "in_progress" | "waiting_for_input" | "failed" | "pending";
  error?: unknown;
}

interface WorkflowStagesPanelProps {
  stages: StageItem[];
  isOpen: boolean;
  onClose: () => void;
}
type ViewMode = "cards" | "markdown" | "json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
function readableValue(
  value: unknown,
  mode: Exclude<ViewMode, "json">,
): ReactNode {
  if (value == null || value === "")
    return <span className="text-slate-500">Not recorded</span>;
  if (Array.isArray(value))
    return (
      <ul className="payload-list">
        {value.map((item, index) => (
          <li key={index}>{readableValue(item, mode)}</li>
        ))}
      </ul>
    );
  if (isRecord(value))
    return (
      <dl
        className={mode === "cards" ? "payload-fields" : "payload-definition"}
      >
        {Object.entries(value).map(([key, item]) => (
          <div key={key}>
            <dt>{label(key)}</dt>
            <dd>{readableValue(item, mode)}</dd>
          </div>
        ))}
      </dl>
    );
  return <span className="whitespace-pre-wrap">{String(value)}</span>;
}
function PayloadContent({ data, mode }: { data: unknown; mode: ViewMode }) {
  if (data == null || (isRecord(data) && !Object.keys(data).length))
    return (
      <p className="payload-empty">
        No payload data was recorded for this step.
      </p>
    );
  if (mode === "json")
    return <pre className="payload-json">{JSON.stringify(data, null, 2)}</pre>;
  if (!isRecord(data))
    return <div className="payload-prose">{readableValue(data, mode)}</div>;
  return (
    <div className={mode === "cards" ? "payload-groups" : "payload-document"}>
      {Object.entries(data).map(([group, value]) => (
        <section key={group} className="payload-group">
          <h5>{label(group)}</h5>
          {isRecord(value) ? (
            Object.entries(value).map(([itemLabel, item], index) => (
              <article className="payload-item" key={itemLabel}>
                <div className="payload-item-title">
                  <span>{index + 1}</span>
                  <strong>{itemLabel}</strong>
                </div>
                <div className="payload-answer">
                  {readableValue(item, mode)}
                </div>
              </article>
            ))
          ) : (
            <div className="payload-answer">{readableValue(value, mode)}</div>
          )}
        </section>
      ))}
    </div>
  );
}

export const WorkflowStagesPanel: React.FC<WorkflowStagesPanelProps> = ({
  stages,
  isOpen,
  onClose,
}) => {
  const [selectedPayload, setSelectedPayload] = useState<{
    title: string;
    data: unknown;
  } | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  if (!isOpen) return null;
  const completed = stages.filter(
    (stage) => stage.status === "completed",
  ).length;
  const active = stages.find((stage) =>
    ["in_progress", "waiting_for_input", "failed"].includes(stage.status || ""),
  );
  const progress = stages.length
    ? Math.round((completed / stages.length) * 100)
    : 0;
  const openPayload = (title: string, data: unknown) => {
    setViewMode("cards");
    setSelectedPayload({ title, data });
  };

  return (
    <div className="workflow-stage-panel bg-slate-950 border-b border-slate-800 p-3">
      <div className="flex justify-between items-center mb-2.5 px-1">
        <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
          Workflow progress
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close workflow stages"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="workflow-progress-summary" aria-live="polite">
        <div>
          <strong>
            {stages.length ? `${progress}% complete` : "Waiting for stage data"}
          </strong>
          <span>
            {active
              ? active.name
              : stages.length
                ? `${completed} of ${stages.length} executions completed`
                : "Execution history will appear when the workflow starts."}
          </span>
        </div>
        <progress max="100" value={progress} aria-label="Workflow completion" />
      </div>
      {stages.length === 0 ? (
        <div className="stage-empty-state">
          <Loader2 className="w-4 h-4 animate-spin" />
          <div>
            <strong>Loading workflow activity</strong>
            <span>No stage executions have been returned yet.</span>
          </div>
        </div>
      ) : (
        <div className="stage-grid">
          {stages.map((stage, idx) => (
            <div
              key={`${stage.name}-${idx}`}
              className="stage-row"
              data-status={stage.status || "pending"}
            >
              <div className="stage-name">
                {stage.status === "in_progress" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                ) : stage.status === "failed" ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                ) : (
                  <span className="stage-status-dot" />
                )}
                <span title={stage.name}>{stage.name}</span>
              </div>
              <div className="stage-actions">
                {stage.error != null && (
                  <button
                    onClick={() =>
                      openPayload(`${stage.name} — Error`, stage.error)
                    }
                  >
                    Error
                  </button>
                )}
                {stage.humanInput != null && (
                  <button
                    className="human"
                    onClick={() =>
                      openPayload(
                        `${stage.name} — Human Input`,
                        stage.humanInput,
                      )
                    }
                  >
                    <UserCheck className="w-3 h-3" /> Human Input
                  </button>
                )}
                <button
                  onClick={() =>
                    openPayload(`${stage.name} — Input`, stage.input)
                  }
                >
                  <Eye className="w-3 h-3" /> Input
                </button>
                <button
                  onClick={() =>
                    openPayload(`${stage.name} — Output`, stage.output)
                  }
                >
                  <Eye className="w-3 h-3" /> Output
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {selectedPayload && (
        <div className="payload-overlay" role="presentation">
          <section
            className="payload-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payload-title"
          >
            <header>
              <h4 id="payload-title">{selectedPayload.title}</h4>
              <div className="payload-view-switch" aria-label="Payload view">
                {(["cards", "markdown", "json"] as ViewMode[]).map((mode) => (
                  <button
                    key={mode}
                    aria-pressed={viewMode === mode}
                    onClick={() => setViewMode(mode)}
                  >
                    {mode === "cards" ? (
                      <LayoutList />
                    ) : mode === "markdown" ? (
                      <FileText />
                    ) : (
                      <Code2 />
                    )}
                    {mode === "cards"
                      ? "Cards"
                      : mode === "markdown"
                        ? "Text/MD"
                        : "JSON"}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setSelectedPayload(null)}
                aria-label="Close payload"
              >
                <X />
              </button>
            </header>
            <div className="payload-content">
              <PayloadContent data={selectedPayload.data} mode={viewMode} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
