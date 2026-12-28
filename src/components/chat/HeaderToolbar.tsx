// src/components/HeaderToolbar.tsx
"use client";

import React, { useEffect, useState } from "react";
import {
  Download,
  FileText,
  FileSpreadsheet,
  Loader2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ListTree,
  BarChart3,
} from "lucide-react";
import { WorkflowStagesPanel, StageItem } from "./WorkflowStagesPanel";
import { WorkflowUsagePanel } from "./WorkflowUsagePanel";

interface ManagerReviewData {
  status?: string;
  score?: number;
  comments?: string;
  aiConsistencyNotes?: string;
}

interface AIReviewData {
  summary?: string;
  feedback?: string | string[];
  [key: string]: unknown;
}

function reviewValue(value: unknown): React.ReactNode {
  if (value == null || value === "")
    return <span className="text-slate-500">Not recorded</span>;
  if (Array.isArray(value))
    return (
      <ul className="review-detail-list">
        {value.map((item, index) => (
          <li key={index}>{reviewValue(item)}</li>
        ))}
      </ul>
    );
  if (typeof value === "object")
    return (
      <dl className="review-detail-fields">
        {Object.entries(value as Record<string, unknown>).map(([key, item]) => (
          <div key={key}>
            <dt>{key.replaceAll("_", " ")}</dt>
            <dd>{reviewValue(item)}</dd>
          </div>
        ))}
      </dl>
    );
  const text = String(value);
  const parts = text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  return (
    <div className="review-detail-prose">
      {parts.map((part, index) => (
        <p key={index}>{part}</p>
      ))}
    </div>
  );
}

interface StageHistoryItem {
  label?: string;
  node?: string;
  input?: unknown;
  output?: unknown;
  humanInput?: unknown;
  isHITL?: boolean;
  status?: StageItem["status"];
  error?: unknown;
}

interface HeaderToolbarProps {
  embedded?: boolean;
  workflowStage: number;
  statusMessage: string;
  isWorkflowCompleted: boolean;
  isRunningWorkflow: boolean;
  managerFeedback?: ManagerReviewData | null;
  aiReview?: string | AIReviewData | null;
  threadId?: string;
  onDownloadProposal: () => void;
  onExportChatDocx?: () => void;
  onExportChatPdf?: () => void;
}

export const HeaderToolbar: React.FC<HeaderToolbarProps> = ({
  embedded = false,
  workflowStage,
  statusMessage,
  isWorkflowCompleted,
  isRunningWorkflow,
  managerFeedback,
  aiReview,
  threadId,
  onDownloadProposal,
  onExportChatDocx = () => {},
  onExportChatPdf = () => {},
}) => {
  const [isReviewPanelOpen, setIsReviewPanelOpen] = useState(false);
  const [isStagesPanelOpen, setIsStagesPanelOpen] = useState(false);
  const [isUsagePanelOpen, setIsUsagePanelOpen] = useState(false);
  const [stages, setStages] = useState<StageItem[]>([]);
  const [profile, setProfile] = useState<{provider:string;model:string;localOnly:boolean}|null>(null);

  const canDownloadProposal = isWorkflowCompleted;
  const isExportEnabled = isWorkflowCompleted && !isRunningWorkflow;
  const hasStage7Data = Boolean(managerFeedback || aiReview);

  useEffect(() => {
    const fetchWorkflowStages = async () => {
      if (!isStagesPanelOpen) return;

      const targetThreadId =
        threadId || new URLSearchParams(window.location.search).get("threadId");

      if (!targetThreadId) {
        console.warn("No threadId available to fetch workflow stages.");
        return;
      }

      try {
        const res = await fetch(
          `/api/workflow/stages?threadId=${targetThreadId}`,
        );
        if (!res.ok) throw new Error("Failed to fetch stages");

        const data = await res.json();
        if (data.history) {
          const mappedStages: StageItem[] = data.history.map(
            (item: StageHistoryItem) => ({
              name: item.label || item.node,
              input: item.input,
              output: item.output,
              humanInput: item.humanInput,
              isHITL: item.isHITL,
              status: item.status || "completed",
              error: item.error,
            }),
          );
          setStages(mappedStages);
        }
      } catch (err) {
        console.error("Error fetching workflow stages:", err);
      }
    };

    fetchWorkflowStages();
    if (!isStagesPanelOpen || !isRunningWorkflow) return;
    const timer = window.setInterval(fetchWorkflowStages, 2000);
    return () => window.clearInterval(timer);
  }, [isStagesPanelOpen, threadId, isRunningWorkflow]);

  useEffect(()=>{fetch("/api/runtime-profile").then(response=>response.ok?response.json():null).then(data=>data&&setProfile(data)).catch(()=>undefined);},[]);

  const lifecycle=["Sources","Requirements","Clarifications","Drafting","Review","Complete"];
  const lifecycleIndex=isWorkflowCompleted?5:Math.min(4,Math.max(0,workflowStage-1));

  return (
    <div
      className={`${embedded ? "header-toolbar-embedded" : "border-b border-slate-800 bg-slate-900/80 shrink-0"}`}
    >
      {/* Top Main Toolbar */}
      <div className="p-3 flex flex-wrap justify-between items-center gap-2">
        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2 text-xs text-slate-400"
            title={statusMessage || `Workflow stage ${workflowStage} of 7`}
          >
            <span className="font-semibold text-slate-200">Pipeline:</span>
            <span
              className={`px-2 py-0.5 rounded font-medium border ${
                isWorkflowCompleted
                  ? "bg-emerald-950/80 text-emerald-300 border-emerald-800"
                  : "bg-indigo-950/80 text-indigo-300 border-indigo-800"
              }`}
            >
              {isWorkflowCompleted
                ? "Completed (Stage 7/7)"
                : `Stage ${workflowStage} / 7`}
            </span>
            {statusMessage && (
              <span className="italic text-slate-400 hidden sm:inline">
                ({statusMessage})
              </span>
            )}
          </div>

          {/* Toggle Button for Stages Panel */}
          <button
            type="button"
            onClick={() => setIsStagesPanelOpen((prev) => !prev)}
            className="flex items-center gap-1 text-xs px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md border border-slate-700 transition-colors"
          >
            <ListTree className="w-3.5 h-3.5 text-sky-400" />
            <span>Workflow Stages</span>
            {isStagesPanelOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Toggle Button for Stage 7 Review Details Panel */}
          {hasStage7Data && (
            <button
              type="button"
              onClick={() => setIsReviewPanelOpen((prev) => !prev)}
              className="flex items-center gap-1 text-xs px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md border border-slate-700 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
              <span>Review Details</span>
              {isReviewPanelOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsUsagePanelOpen((prev) => !prev)}
            className="flex items-center gap-1 text-xs px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md border border-slate-700 transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5 text-violet-400" />
            <span>AI Usage</span>
            {isUsagePanelOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          {profile&&<span className="profile-chip" title={`Active server AI profile: ${profile.model}`}>{profile.provider} · {profile.model}{profile.localOnly?" · local":""}</span>}
          {(!embedded || isExportEnabled) && (
            <>
              <button
                type="button"
                onClick={onExportChatDocx}
                disabled={!isExportEnabled}
                title="Export Chat as DOCX"
                className="p-1.5 text-slate-400 hover:text-indigo-400 bg-slate-900 border border-slate-800 rounded-lg transition-colors disabled:opacity-40 disabled:hover:text-slate-400"
              >
                <FileText className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onExportChatPdf}
                disabled={!isExportEnabled}
                title="Export Chat as PDF"
                className="p-1.5 text-slate-400 hover:text-indigo-400 bg-slate-900 border border-slate-800 rounded-lg transition-colors disabled:opacity-40 disabled:hover:text-slate-400"
              >
                <FileSpreadsheet className="w-4 h-4" />
              </button>
            </>
          )}

          {(!embedded || canDownloadProposal) && (
            <button
              type="button"
              onClick={onDownloadProposal}
              disabled={!canDownloadProposal}
              title={
                canDownloadProposal
                  ? "Download generated proposal"
                  : "Complete initial workflow first"
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                canDownloadProposal
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  : "bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-60"
              }`}
            >
              {isRunningWorkflow ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Download Proposal
            </button>
          )}
        </div>
      </div>
      <ol className="lifecycle-strip" aria-label="Proposal lifecycle">{lifecycle.map((item,index)=><li key={item} data-active={index===lifecycleIndex} data-complete={index<lifecycleIndex}><span>{index+1}</span>{item}</li>)}</ol>

      {/* Workflow Stages Panel */}
      <WorkflowStagesPanel
        isOpen={isStagesPanelOpen}
        onClose={() => setIsStagesPanelOpen(false)}
        stages={stages}
      />

      <WorkflowUsagePanel
        workflowId={threadId}
        active={isRunningWorkflow}
        isOpen={isUsagePanelOpen}
      />

      {/* Stage 7 Review Details Panel */}
      {isReviewPanelOpen && hasStage7Data && (
        <div className="px-4 py-3 bg-slate-950/90 border-t border-slate-800 text-xs space-y-2 animate-in slide-in-from-top-1 duration-150">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
              Stage 7: Manager Review & AI Consistency Evaluation
            </span>
            {managerFeedback?.status && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                  managerFeedback.status === "approved"
                    ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                    : "bg-amber-950 text-amber-300 border border-amber-800"
                }`}
              >
                {managerFeedback.status}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {managerFeedback && (
              <section className="review-detail-card">
                <h4>Manager Remarks:</h4>
                {reviewValue(
                  managerFeedback.comments || "No specific comments recorded.",
                )}
              </section>
            )}

            {aiReview && (
              <section className="review-detail-card">
                <h4>AI Consistency Evaluation:</h4>
                {reviewValue(
                  typeof aiReview === "string"
                    ? aiReview
                    : aiReview.summary || aiReview.feedback || aiReview,
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
