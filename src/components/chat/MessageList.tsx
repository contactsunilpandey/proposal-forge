//src/components/chat/MessageList.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bot,
  User,
  AlertCircle,
  Download,
  Edit3,
  Loader2,
  Copy,
  Check,
  CheckCircle2,
  ListFilter,
  X,
} from "lucide-react";
import type { WorkflowRuntimeState } from "./useProposalWorkflow";
import type {
  GapDecision,
  GapHandling,
  ProposalGap,
} from "@/lib/workflow/gap-analysis";
import type {
  ProposalQualityReport,
  QualityFindingResolution,
  RequirementSectionOverride,
} from "@/lib/proposal/quality-gate";
import {
  managerReviewSections,
  REQUIREMENT_COVERAGE_MATRIX_KEY,
} from "@/lib/proposal/manager-review-sections";
import { managerQualityFindings, pendingSemanticPassageCount, resolveAllEligible, substantiveBlockingCount } from "@/lib/proposal/quality-actions";
import { EditorialFindings } from "./EditorialFindings";
import type {
  EditorialDecision,
  EditorialResolutions,
} from "@/lib/proposal/editorial-resolution";
import type {
  EditorialCycleState,
  EditorialReviewReport,
} from "@/lib/proposal/editorial-review";

export interface ChatMessage {
  id?: string;
  role: "user" | "assistant" | "system" | string;
  content: string;
  timestamp?: string;
}

export interface MessageListProps {
  messages: ChatMessage[];
  workflowStage: number;
  isWorkflowCompleted?: boolean;
  clarificationQuestions?: string[];
  classifiedGaps?: ProposalGap[];
  clarificationGapIds?: string[];
  gapDecisions?: Record<string, GapDecision>;
  setGapDecisions?: React.Dispatch<
    React.SetStateAction<Record<string, GapDecision>>
  >;
  userAnswers?: Record<string, string>;
  setUserAnswers?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onSubmitClarifications?: (e: React.FormEvent) => void;
  proposalDraft?: Record<string, any> | null;
  aiReview?: any | null;
  qualityReport?: ProposalQualityReport | null;
  editorialReview?: EditorialReviewReport | null;
  editorialCycle?: EditorialCycleState;
  editorialResolutions?: EditorialResolutions;
  onResolveEditorialFinding?: (id: string, decision: EditorialDecision) => void;
  requirementSectionOverrides?: Record<string, RequirementSectionOverride>;
  setRequirementSectionOverrides?: React.Dispatch<
    React.SetStateAction<Record<string, RequirementSectionOverride>>
  >;
  qualityFindingResolutions?: Record<string, QualityFindingResolution>;
  setQualityFindingResolutions?: React.Dispatch<
    React.SetStateAction<Record<string, QualityFindingResolution>>
  >;
  onSaveRequirementMappings?: () => void;
  onSaveQualityResolutions?: () => void;
  onApplyQualityResolutions?: () => void;
  exportUrl?: string | null;
  managerFeedback?: Record<string, string> | null;
  setManagerFeedback?: React.Dispatch<
    React.SetStateAction<Record<string, string> | null>
  >;
  onManagerReviewDecision?: (approved: boolean) => void;
  isRunningWorkflow: boolean;
  onDownloadProposal: () => void;
  workflowRuntime?: WorkflowRuntimeState;
  onRetryWorkflow?: () => void;
  onCancelWorkflow?: () => void;
  onReopenManagerReview?: () => void;
}

function sectionPreview(section: any): string {
  if (typeof section === "string") return section;
  if (section?.summary) return section.summary;
  if (section?.content) return section.content;
  const blocks = Array.isArray(section?.blocks) ? section.blocks : [];
  return blocks
    .slice(0, 3)
    .map((block: any) => {
      if (block.type === "paragraph") return block.text;
      if (block.type === "bullets") return (block.items || []).join("\n• ");
      if (block.type === "table")
        return `${block.title || "Table"}: ${(block.headers || []).join(" | ")}`;
      if (Array.isArray(block.items))
        return block.items
          .map(
            (item: any) =>
              item.statement ||
              item.requirement ||
              item.risk ||
              item.phase ||
              "",
          )
          .filter(Boolean)
          .join("\n");
      if (block.type === "commercial")
        return `${block.tables?.length || 0} commercial schedule(s)`;
      return "";
    })
    .filter(Boolean)
    .join("\n\n");
}

// Sub-component for individual chat message items
export const ChatMessageItem: React.FC<{
  msg: ChatMessage;
  idx: number;
  isLastMessage: boolean;
  isRunningWorkflow: boolean;
}> = ({ msg, idx, isLastMessage, isRunningWorkflow }) => {
  const isUser = msg.role === "user";
  const msgKey = msg.id || `msg-${idx}`;
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!msg.content) return;
    navigator.clipboard.writeText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      key={msgKey}
      className={`group relative flex items-start gap-3 max-w-3xl ${
        isUser ? "ml-auto flex-row-reverse" : "mr-auto"
      }`}
    >
      {/* Avatar */}
      <div
        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-semibold shadow-sm transition-transform group-hover:scale-105 ${
          isUser
            ? "bg-indigo-600 text-white"
            : "bg-slate-800 text-indigo-400 border border-slate-700/80"
        }`}
      >
        {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
      </div>

      {/* Message Content Bubble */}
      <div className="flex flex-col gap-1 max-w-[85%]">
        <div
          className={`relative p-4 rounded-2xl text-sm leading-relaxed border transition-all ${
            isUser
              ? "bg-indigo-600 border-indigo-500 text-white rounded-tr-none shadow-md"
              : "bg-slate-900 border-slate-800/80 text-slate-200 rounded-tl-none shadow-sm"
          }`}
        >
          {msg.content ? (
            <div className="prose prose-invert prose-sm max-w-none prose-p:leading-relaxed prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code({ node, inline, className, children, ...props }: any) {
                    return inline ? (
                      <code
                        className="bg-slate-800/80 px-1.5 py-0.5 rounded text-indigo-300 font-mono text-xs border border-slate-700/50"
                        {...props}
                      >
                        {children}
                      </code>
                    ) : (
                      <code
                        className="block bg-slate-950 p-3 rounded-lg overflow-x-auto text-xs font-mono border border-slate-800 my-2 text-slate-200"
                        {...props}
                      >
                        {children}
                      </code>
                    );
                  },
                  ul: ({ children }) => (
                    <ul className="list-disc pl-4 space-y-1 my-2">
                      {children}
                    </ul>
                  ),
                  ol: ({ children }) => (
                    <ol className="list-decimal pl-4 space-y-1 my-2">
                      {children}
                    </ol>
                  ),
                  p: ({ children }) => (
                    <p className="mb-2 last:mb-0">{children}</p>
                  ),
                }}
              >
                {msg.content}
              </ReactMarkdown>
            </div>
          ) : (
            <span className="flex items-center gap-2 text-slate-400 italic text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
              Generating response...
            </span>
          )}

          {/* Active Streaming Cursor */}
          {!isUser && isLastMessage && isRunningWorkflow && msg.content && (
            <span className="inline-block w-1.5 h-3.5 ml-1 bg-indigo-400 animate-pulse align-middle rounded-full" />
          )}

          {/* Copy Button */}
          {msg.content && !isUser && (
            <button
              type="button"
              onClick={handleCopy}
              className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity border border-slate-700/50"
              title="Copy message"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Timestamp */}
        {msg.timestamp && (
          <span
            className={`text-[10px] text-slate-500 ${
              isUser ? "text-right" : "text-left"
            }`}
          >
            {msg.timestamp}
          </span>
        )}
      </div>
    </div>
  );
};

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  workflowStage,
  isWorkflowCompleted,
  clarificationQuestions = [],
  classifiedGaps = [],
  clarificationGapIds = [],
  gapDecisions = {},
  setGapDecisions,
  userAnswers = {},
  setUserAnswers,
  onSubmitClarifications,
  proposalDraft,
  aiReview,
  qualityReport,
  editorialReview,
  editorialCycle,
  editorialResolutions,
  onResolveEditorialFinding,
  requirementSectionOverrides = {},
  setRequirementSectionOverrides,
  qualityFindingResolutions = {},
  setQualityFindingResolutions,
  onSaveRequirementMappings,
  onApplyQualityResolutions,
  onSaveQualityResolutions,
  exportUrl,
  managerFeedback = {},
  setManagerFeedback,
  onManagerReviewDecision,
  isRunningWorkflow,
  onDownloadProposal,
  workflowRuntime,
  onRetryWorkflow,
  onCancelWorkflow,
  onReopenManagerReview,
}) => {
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const [showAllGaps, setShowAllGaps] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [gapFilter, setGapFilter] = useState<"all" | ProposalGap["priority"]>(
    "all",
  );
  const reviewSections = managerReviewSections(
    proposalDraft || {},
    Boolean(qualityReport?.coverage.length),
  );
  const navigateToReviewSection = (key: string) => {
    if (key === REQUIREMENT_COVERAGE_MATRIX_KEY) setShowCoverage(true);
    window.setTimeout(
      () =>
        document
          .getElementById(`manager-review-${key}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      0,
    );
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isRunningWorkflow]);

  // Robust check: Render Stage 7 if we are at Stage 7 AND have draft data available
  const isStage7Active = workflowStage === 7 && Boolean(proposalDraft);
  // Stage 7 HITL card will hide automatically when workflow is completed/approved
  // const isStage7Active = workflowStage === 7 && Boolean(proposalDraft) && !isWorkflowCompleted;
  // Interactive mode active as long as document export/approval isn't finalized
  const isPendingReview = !exportUrl;

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-6 min-h-0 scrollbar-thin scrollbar-thumb-slate-800">
      {/* Empty State */}
      {messages.length === 0 && (
        <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
          <Bot className="w-10 h-10 text-indigo-500/50" />
          <p className="text-sm font-medium">No messages yet.</p>
          <p className="text-xs max-w-sm">
            Attach RFP files and submit a prompt to begin generating your
            proposal draft.
          </p>
        </div>
      )}

      {/* Render Chat Messages */}
      {messages.map((msg, idx) => (
        <ChatMessageItem
          key={msg.id || `msg-${idx}`}
          msg={msg}
          idx={idx}
          isLastMessage={idx === messages.length - 1}
          isRunningWorkflow={isRunningWorkflow}
        />
      ))}

      {workflowRuntime?.status === "waiting_for_input" && (
        <div className="max-w-3xl mx-auto rounded-lg border border-amber-700/70 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
          <strong>Workflow paused for your input.</strong>{" "}
          {workflowRuntime.waitingFor === "manager_review"
            ? "Review the generated sections below, then approve or request regeneration."
            : "Answer the clarification questions below to continue from this checkpoint."}
        </div>
      )}

      {workflowRuntime?.status === "running" && workflowRuntime.job && onCancelWorkflow && (
        <div className="max-w-3xl mx-auto rounded-lg border border-indigo-800/70 bg-indigo-950/30 px-4 py-3 text-xs text-indigo-100 flex items-center justify-between gap-3">
          <span>{workflowRuntime.message || "Background execution is in progress."}</span>
          <button type="button" onClick={onCancelWorkflow} className="shrink-0 rounded border border-indigo-600 px-3 py-1.5 font-medium hover:bg-indigo-900">Cancel safely</button>
        </div>
      )}

      {workflowRuntime?.status === "failed" && (
        <div className="max-w-3xl mx-auto rounded-lg border border-red-800 bg-red-950/30 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-3">
          <div>
            <strong>
              Workflow stopped at{" "}
              {workflowRuntime.currentNode || "the current stage"}.
            </strong>{" "}
            {workflowRuntime.message}
          </div>
          {workflowRuntime.canRetry && onRetryWorkflow && (
            <button
              type="button"
              disabled={isRunningWorkflow}
              onClick={onRetryWorkflow}
              className="shrink-0 rounded bg-red-700 px-3 py-1.5 font-medium text-white hover:bg-red-600 disabled:opacity-50"
            >
              Retry from checkpoint
            </button>
          )}
        </div>
      )}

      {/* HITL Card 1: Stage 5 User Clarifications */}
      {workflowStage === 5 && (
        <div className="bg-slate-900 border border-indigo-800/80 rounded-xl p-5 space-y-4 max-w-3xl mx-auto shadow-lg">
          <div className="flex items-center gap-2 text-indigo-400 font-semibold text-sm">
            <AlertCircle className="w-5 h-5 text-indigo-400" />
            Stage 5: User Clarifications Required
          </div>
          <p className="text-xs text-slate-300">
            {clarificationQuestions.length} priority question(s) shown.{" "}
            {Math.max(0, classifiedGaps.length - clarificationQuestions.length)}{" "}
            additional gap(s) are retained in the complete register.
          </p>

          <button
            type="button"
            onClick={() => setShowAllGaps(true)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <ListFilter className="h-3.5 w-3.5" /> View all{" "}
            {classifiedGaps.length} gaps
          </button>

          <form onSubmit={onSubmitClarifications} className="space-y-4">
            {clarificationQuestions.map((q, idx) => (
              <div key={idx} className="space-y-1.5">
                <label className="text-xs font-medium text-slate-200">
                  {q}
                </label>
                <input
                  type="text"
                  required
                  value={userAnswers[q] || ""}
                  onChange={(e) =>
                    setUserAnswers?.({ ...userAnswers, [q]: e.target.value })
                  }
                  placeholder="Enter answer..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            ))}

            <button
              type="submit"
              disabled={isRunningWorkflow}
              className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {isRunningWorkflow && (
                <Loader2 className="w-4 h-4 animate-spin" />
              )}
              Continue with answers and documented decisions
            </button>
          </form>
        </div>
      )}

      {showAllGaps && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 p-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Complete Proposal Gap Register
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Only the five highest-ranked client questions are shown in the
                  main form. Every other gap remains visible and auditable here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllGaps(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-2 border-b border-slate-800 p-3">
              {(["all", "blocking", "material", "editorial"] as const).map(
                (filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setGapFilter(filter)}
                    className={`rounded px-3 py-1 text-xs capitalize ${gapFilter === filter ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"}`}
                  >
                    {filter} (
                    {filter === "all"
                      ? classifiedGaps.length
                      : classifiedGaps.filter((gap) => gap.priority === filter)
                          .length}
                    )
                  </button>
                ),
              )}
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {classifiedGaps
                .filter(
                  (gap) => gapFilter === "all" || gap.priority === gapFilter,
                )
                .map((gap) => {
                  const isSelectedQuestion = clarificationGapIds.includes(
                    gap.id,
                  );
                  const decision = gapDecisions[gap.id];
                  return (
                    <div
                      key={gap.id}
                      className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-indigo-300">
                          {gap.id}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-semibold uppercase ${gap.priority === "blocking" ? "bg-red-950 text-red-300" : gap.priority === "material" ? "bg-amber-950 text-amber-300" : "bg-slate-800 text-slate-300"}`}
                        >
                          {gap.priority}
                        </span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                          {gap.topic}
                        </span>
                        <span className="text-slate-500">
                          {gap.category.replace(/_/g, " ")}
                        </span>
                        {isSelectedQuestion && (
                          <span className="rounded bg-indigo-950 px-2 py-0.5 text-indigo-300">
                            Priority question
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-slate-200">{gap.statement}</p>
                      {gap.question && (
                        <p className="mt-1 text-slate-400">
                          <strong>Question:</strong> {gap.question}
                        </p>
                      )}
                      {gap.requirementIds.length > 0 && (
                        <p className="mt-1 text-slate-500">
                          Requirements: {gap.requirementIds.join(", ")}
                        </p>
                      )}
                      {!isSelectedQuestion && gap.priority !== "editorial" && (
                        <div className="mt-3 grid gap-2 md:grid-cols-2">
                          <select
                            value={decision?.handling || ""}
                            onChange={(event) =>
                              setGapDecisions?.((current) => ({
                                ...current,
                                [gap.id]: {
                                  handling: event.target.value as GapHandling,
                                  resolution:
                                    current[gap.id]?.resolution || null,
                                },
                              }))
                            }
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200"
                          >
                            <option value="">
                              {gap.priority === "material"
                                ? "Default: unresolved until discovery"
                                : "Choose required handling…"}
                            </option>
                            <option value="provide_answer">
                              Provide answer now
                            </option>
                            <option value="proceed_with_assumption">
                              Proceed with documented assumption
                            </option>
                            <option value="include_as_risk">
                              Include in proposal risk register
                            </option>
                            <option value="resolve_during_discovery">
                              Resolve during discovery
                            </option>
                            {gap.priority === "material" && (
                              <option value="no_action">
                                No action required
                              </option>
                            )}
                          </select>
                          <input
                            value={decision?.resolution || ""}
                            onChange={(event) =>
                              setGapDecisions?.((current) => ({
                                ...current,
                                [gap.id]: {
                                  handling:
                                    current[gap.id]?.handling ||
                                    (gap.priority === "blocking"
                                      ? "proceed_with_assumption"
                                      : "resolve_during_discovery"),
                                  resolution: event.target.value,
                                },
                              }))
                            }
                            placeholder={
                              decision?.handling === "provide_answer"
                                ? "Enter confirmed response"
                                : decision?.handling === "include_as_risk"
                                  ? "Describe risk treatment"
                                  : "Enter assumption, rationale or planned resolution"
                            }
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200"
                          />
                        </div>
                      )}
                      {isSelectedQuestion && (
                        <p className="mt-2 text-[11px] text-indigo-300">
                          Respond to this gap in the priority-question form
                          behind this dialog.
                        </p>
                      )}
                    </div>
                  );
                })}
            </div>
            <div className="border-t border-slate-800 p-3 text-right">
              <button
                type="button"
                onClick={() => setShowAllGaps(false)}
                className="rounded bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Save decisions and close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HITL Card 2: Stage 7 Manager Review */}
      {isStage7Active && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-6 max-w-4xl mx-auto shadow-xl">
          <div className="flex justify-between items-center border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Stage 7: Manager Review & AI Consistency Evaluation
                </h3>
                {!isPendingReview && (
                  <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium">
                    <CheckCircle2 className="w-3 h-3" /> Approved
                  </span>
                )}
                {(isPendingReview || process.env.NODE_ENV !== "production") &&
                  onReopenManagerReview && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isPendingReview && !window.confirm("Revalidate will call the configured paid model API. Token charges depend on the remaining passages and bounded retries. Continue?")) return;
                        onReopenManagerReview();
                      }}
                      title={isPendingReview ? "Reviews the current text and evidence using the configured model; does not rewrite the proposal." : undefined}
                      disabled={isRunningWorkflow}
                      aria-busy={isRunningWorkflow}
                      className="rounded border border-amber-700 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-950/40 disabled:opacity-50"
                    >
                      {isPendingReview
                        ? isRunningWorkflow ? "Revalidating…" : "Revalidate saved proposal"
                        : "Reopen Manager Review (Dev)"}
                    </button>
                  )}
              </div>
              <span className="text-xs text-slate-400">
                AI Consistency Score: {aiReview?.score ?? "Pending"}/100
              </span>
              <p className="mt-1 max-w-2xl text-[11px] text-slate-500">
                This score is the AI reviewer’s readiness assessment of
                requirement coverage, grounding, cross-section consistency,
                scope, delivery, risks, acceptance and commercial integrity. It
                is advisory, not an approval.
              </p>
              {isPendingReview && (
                <p className="mt-1 max-w-2xl text-[11px] text-amber-300">
                  Revalidate calls the configured paid model API. Token charges depend on the remaining passages and bounded retries.
                </p>
              )}
              {aiReview?.summary && (
                <p className="mt-1 text-xs text-slate-300">
                  {aiReview.summary}
                </p>
              )}
              {aiReview?.scoreBreakdown && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Coverage {aiReview.scoreBreakdown.requirementCoverage}/20 ·
                  Grounding {aiReview.scoreBreakdown.evidenceGrounding}/20 ·
                  Consistency {aiReview.scoreBreakdown.internalConsistency}/20 ·
                  Scope & delivery {aiReview.scoreBreakdown.scopeAndDelivery}/20
                  · Commercials {aiReview.scoreBreakdown.commercialIntegrity}/20
                </p>
              )}
              {editorialReview && (
                <EditorialFindings
                  draft={proposalDraft || {}}
                  report={editorialReview}
                  resolutions={editorialResolutions}
                  cycle={editorialCycle}
                  disabled={Boolean(isRunningWorkflow || isWorkflowCompleted)}
                  onResolve={onResolveEditorialFinding}
                />
              )}
              {qualityReport && (
                <div
                  className={`mt-3 rounded-lg border p-3 ${qualityReport.blocking ? "border-red-800 bg-red-950/30" : "border-emerald-800 bg-emerald-950/20"}`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span
                      className={
                        qualityReport.blocking
                          ? "text-red-300"
                          : "text-emerald-300"
                      }
                    >
                      Submission quality
                    </span>
                    <span className="rounded bg-red-950 px-2 py-0.5 text-red-300">
                      {substantiveBlockingCount(qualityReport)} substantive blocking
                    </span>
                    <span className="rounded bg-blue-950 px-2 py-0.5 text-blue-300">
                      {pendingSemanticPassageCount(qualityReport)} passages pending review
                    </span>
                    <span className="rounded bg-amber-950 px-2 py-0.5 text-amber-300">
                      {qualityReport.summary.warning} warnings
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {qualityReport.summary.addressed}/
                      {qualityReport.summary.requirements} addressed
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <select
                      aria-label="Navigate proposal review sections"
                      defaultValue=""
                      onChange={(event) => {
                        navigateToReviewSection(event.target.value);
                        event.currentTarget.value = "";
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="" disabled>
                        Go to section…
                      </option>
                      {reviewSections.map((section) => (
                        <option key={section.key} value={section.key}>
                          {section.title}
                        </option>
                      ))}
                    </select>
                    {qualityReport.findings.some(
                      (finding) => finding.severity !== "blocking",
                    ) && (
                      <button
                        type="button"
                        onClick={() =>
                          setQualityFindingResolutions?.((current) => ({
                            ...current,
                            ...resolveAllEligible(qualityReport),
                          }))
                        }
                        className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                      >
                        Resolve all eligible
                      </button>
                    )}
                  </div>
                  <div className="mt-3 max-h-96 space-y-2 overflow-y-auto text-[11px] text-slate-300">
                    {managerQualityFindings(qualityReport).map((finding) => {
                      const resolution = qualityFindingResolutions[
                        finding.id
                      ] || { action: "unresolved", note: "" };
                      return (
                        <div
                          key={finding.id}
                          className={`rounded border p-3 ${finding.severity === "blocking" ? "border-red-900/80 bg-red-950/20" : "border-amber-900/70 bg-amber-950/10"}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <strong
                              className={
                                finding.severity === "blocking"
                                  ? "text-red-300"
                                  : "text-amber-300"
                              }
                            >
                              {finding.severity.toUpperCase()}
                            </strong>
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 text-slate-400">
                              {finding.code.replace(/_/g, " ")}
                            </span>
                            <span className="text-slate-500">{finding.id}</span>
                          </div>
                          <p className="mt-1 text-slate-200">
                            {finding.message}
                          </p>
                          {finding.offendingExcerpt && (
                            <p className="mt-1 rounded bg-slate-950 p-2 text-slate-300">
                              <span className="text-slate-500">
                                Offending excerpt:
                              </span>{" "}
                              “{finding.offendingExcerpt}”
                            </p>
                          )}
                          {finding.blockLocation && (
                            <p className="mt-1 text-slate-400">
                              Location: <code>{finding.blockLocation}</code>
                            </p>
                          )}
                          {finding.evidenceRejectionReason && (
                            <p className="mt-1 text-rose-300">
                              Evidence rejected:{" "}
                              {finding.evidenceRejectionReason}
                            </p>
                          )}
                          {finding.previousResolutionAttempt && (
                            <p className="mt-1 font-medium text-amber-300">
                              {finding.previousResolutionAttempt}
                            </p>
                          )}
                          {finding.sectionKeys.length > 0 && (
                            <p className="mt-1">
                              Sections:{" "}
                              {finding.sectionKeys.map((key) => (
                                <button
                                  type="button"
                                  key={key}
                                  onClick={() => navigateToReviewSection(key)}
                                  className="mr-1 text-indigo-300 underline"
                                >
                                  {proposalDraft?.[key]?.title || key}
                                </button>
                              ))}
                            </p>
                          )}
                          {finding.requirementIds.length > 0 && (
                            <p className="mt-1 text-slate-400">
                              Requirements: {finding.requirementIds.join(", ")}
                            </p>
                          )}
                          {finding.evidenceIds.length > 0 && (
                            <p className="mt-1 text-slate-400">
                              Evidence: {finding.evidenceIds.join(", ")}
                            </p>
                          )}
                          {isPendingReview && finding.code !== "semantic_review_required" && (qualityReport?.semanticReviewStatus?.status !== "needs_human_review" || finding.code === "semantic_classification_required") && (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <select
                                value={resolution.action}
                                onChange={(event) =>
                                  setQualityFindingResolutions?.((current) => ({
                                    ...current,
                                    [finding.id]: {
                                      action: event.target
                                        .value as QualityFindingResolution["action"],
                                      note: current[finding.id]?.note || "",
                                    },
                                  }))
                                }
                                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200"
                              >
                                <option value="unresolved">Unresolved</option>
                                {finding.sectionKeys.length > 0 && (
                                  <option value="revise">
                                    Replace with final client-facing text
                                  </option>
                                )}
                                {["unsupported_claim", "semantic_classification_required"].includes(finding.code) && (
                                  <option value="remove_claim">
                                    Remove passage
                                  </option>
                                )}
                                {finding.code === "unsupported_claim" && qualityReport.policyVersion !== "roadmap-v1.1" && (
                                  <option value="convert_to_assumption">
                                    Convert to assumption
                                  </option>
                                )}
                                {finding.code === "unsupported_claim" && qualityReport.policyVersion !== "roadmap-v1.1" && (
                                  <option value="manager_authorize">
                                    Manager authorize commitment
                                  </option>
                                )}
                                {finding.severity !== "blocking" && (
                                  <option value="acknowledge_warning">
                                    Acknowledge warning
                                  </option>
                                )}
                              </select>
                              <input
                                value={resolution.note}
                                onChange={(event) =>
                                  setQualityFindingResolutions?.((current) => ({
                                    ...current,
                                    [finding.id]: {
                                      action:
                                        current[finding.id]?.action ||
                                        "unresolved",
                                      note: event.target.value,
                                    },
                                  }))
                                }
                                placeholder={
                                  resolution.action === "manager_authorize"
                                    ? "Required authorization rationale…"
                                    : "Reviewer note (optional)…"
                                }
                                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCoverage((current) => !current)}
                    className="mt-3 inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                  >
                    <ListFilter className="h-3 w-3" />{" "}
                    {showCoverage
                      ? "Hide coverage matrix"
                      : "Review requirement mappings"}
                  </button>
                  {showCoverage && (
                    <div
                      id={`manager-review-${REQUIREMENT_COVERAGE_MATRIX_KEY}`}
                      className="mt-3 max-h-80 scroll-mt-4 space-y-2 overflow-y-auto border-t border-slate-800 pt-3"
                    >
                      {qualityReport.coverage.map((row) => {
                        const override =
                          requirementSectionOverrides[row.requirementId];
                        const resolution =
                          override?.resolution ?? row.resolution;
                        const sectionKey =
                          override?.sectionKey ??
                          row.proposalSectionKeys[0] ??
                          "";
                        const relatedFindings = qualityReport.findings.filter(
                          (finding) =>
                            finding.requirementIds.includes(row.requirementId),
                        );
                        return (
                          <div
                            key={row.requirementId}
                            className="rounded border border-slate-800 bg-slate-950/60 p-2 text-[11px]"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <strong className="text-slate-200">
                                  {row.requirementId}
                                </strong>
                                <p className="mt-0.5 text-slate-400">
                                  {row.statement}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 ${resolution === "addressed" ? "bg-emerald-950 text-emerald-300" : resolution === "excluded" ? "bg-amber-950 text-amber-300" : "bg-red-950 text-red-300"}`}
                              >
                                {resolution}
                              </span>
                            </div>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <select
                                value={sectionKey}
                                onChange={(event) =>
                                  setRequirementSectionOverrides?.(
                                    (current) => ({
                                      ...current,
                                      [row.requirementId]: {
                                        sectionKey: event.target.value || null,
                                        resolution: event.target.value
                                          ? "addressed"
                                          : "unresolved",
                                      },
                                    }),
                                  )
                                }
                                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                              >
                                <option value="">
                                  Select proposal section
                                </option>
                                {Object.entries(proposalDraft || {}).map(
                                  ([key, section]) => (
                                    <option key={key} value={key}>
                                      {(section as { title?: string })?.title ||
                                        key}
                                    </option>
                                  ),
                                )}
                              </select>
                              <select
                                value={resolution}
                                onChange={(event) => {
                                  const nextResolution = event.target
                                    .value as RequirementSectionOverride["resolution"];
                                  setRequirementSectionOverrides?.(
                                    (current) => ({
                                      ...current,
                                      [row.requirementId]: {
                                        sectionKey:
                                          nextResolution === "addressed"
                                            ? sectionKey || null
                                            : null,
                                        resolution: nextResolution,
                                      },
                                    }),
                                  );
                                }}
                                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                              >
                                <option value="unresolved">
                                  Needs response
                                </option>
                                <option value="addressed">Addressed</option>
                                <option value="excluded">
                                  Explicitly excluded
                                </option>
                              </select>
                            </div>
                            <p className="mt-1 text-slate-500">
                              Evidence:{" "}
                              {row.evidenceIds.length
                                ? row.evidenceIds.join(", ")
                                : "No authoritative evidence linked"}
                            </p>
                            <p
                              className={`mt-1 ${row.evidenceStatus === "supplier_evidence" ? "text-emerald-400" : row.evidenceStatus === "client_requirement_only" ? "text-amber-300" : "text-slate-500"}`}
                            >
                              Support:{" "}
                              {row.evidenceStatus === "supplier_evidence"
                                ? "Supplier evidence linked"
                                : row.evidenceStatus ===
                                    "client_requirement_only"
                                  ? "Client requirement only — supplier capability not evidenced"
                                  : "No evidence linked"}
                            </p>
                            {relatedFindings.map((finding) => (
                              <p key={finding.id} className="mt-1 text-red-300">
                                {finding.message}
                              </p>
                            ))}
                          </div>
                        );
                      })}
                      {isPendingReview && onSaveRequirementMappings && (
                        <button
                          type="button"
                          onClick={onSaveRequirementMappings}
                          disabled={isRunningWorkflow}
                          className="w-full rounded bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Save mappings and recalculate quality gate
                        </button>
                      )}
                    </div>
                  )}
                  {isPendingReview &&
                    onApplyQualityResolutions &&
                    qualityReport.findings.length > 0 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {onSaveQualityResolutions && (
                          <button
                            type="button"
                            onClick={onSaveQualityResolutions}
                            disabled={isRunningWorkflow}
                            className="rounded border border-indigo-500 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-950 disabled:opacity-50"
                          >
                            Save review decisions
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onApplyQualityResolutions}
                          disabled={isRunningWorkflow}
                          className="rounded bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          Apply resolutions and revalidate all affected checks
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onDownloadProposal}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />{" "}
              {exportUrl ? "Download Final DOCX" : "Download Draft DOCX"}
            </button>
          </div>

          <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2">
            {Object.entries(proposalDraft || {}).map(
              ([key, section]: [string, any]) => {
                const sectionTitle = section?.title || key;
                const sectionContent = sectionPreview(section);

                return (
                  <div
                    key={key}
                    id={`manager-review-${key}`}
                    className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2"
                  >
                    <div className="flex justify-between items-center text-xs font-semibold text-indigo-300">
                      <span>{sectionTitle}</span>
                      <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                    </div>
                    <div className="text-xs text-slate-300 whitespace-pre-wrap">
                      {sectionContent ||
                        "Structured section generated. Open the workflow stage details or download the DOCX to inspect all blocks."}
                    </div>

                    {/* Section feedback input active during pending review */}
                    {isPendingReview && (
                      <input
                        type="text"
                        placeholder="Optional feedback to regenerate this section..."
                        value={managerFeedback?.[key] || ""}
                        onChange={(e) =>
                          setManagerFeedback?.({
                            ...(managerFeedback || {}),
                            [key]: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    )}
                  </div>
                );
              },
            )}
          </div>

          {/* Action buttons active during pending review */}
          {isPendingReview && onManagerReviewDecision && (
            <div className="flex justify-end gap-3 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => onManagerReviewDecision(false)}
                disabled={isRunningWorkflow}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {isRunningWorkflow && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Regenerate Changed Sections
              </button>

              <button
                type="button"
                onClick={() => onManagerReviewDecision(true)}
                disabled={isRunningWorkflow || Boolean(qualityReport?.blocking)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {isRunningWorkflow && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Approve & Generate Final Document
              </button>
            </div>
          )}
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
};

export default MessageList;
