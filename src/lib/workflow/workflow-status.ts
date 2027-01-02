export type WorkflowRunStatus =
  | "not_started"
  | "running"
  | "waiting_for_input"
  | "failed"
  | "completed";

export type WorkflowExecutionState =
  | "idle"
  | "direct"
  | "background_running"
  | "background_queued"
  | "worker_offline"
  | "interrupted"
  | "waiting_for_input"
  | "failed"
  | "completed";

export interface WorkflowErrorState {
  message: string;
  node: string | null;
  requestId: string;
  occurredAt: string;
  retryable: boolean;
}

export function interruptedRunError(
  node: string | null | undefined,
  lastCheckpointAt?: string | null,
): WorkflowErrorState {
  const stageLabel = workflowStatusMessage(node);
  return {
    message: `Previous run was interrupted during "${stageLabel}" (no active server or worker process is running). Saved progress is intact — click Retry from checkpoint to resume.`,
    node: node ?? null,
    requestId: "interrupted",
    occurredAt: lastCheckpointAt || "",
    retryable: true,
  };
}

/** LangGraph can persist a task error even when the route never saves workflowError. */
export function resolveWorkflowError(
  saved: WorkflowErrorState | null | undefined,
  tasks: readonly { name: string; error?: unknown }[] | null | undefined,
  createdAt?: string,
): WorkflowErrorState | null {
  if (saved) return saved;
  const failed = tasks?.find((task) => task.error != null);
  if (!failed) return null;
  const error = failed.error;
  const message = typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "The saved workflow task failed. Retry from the last checkpoint.";
  return { message, node: failed.name, requestId: "checkpoint", occurredAt: createdAt || "", retryable: true };
}

export const WORKFLOW_NODE_LABELS: Record<string, string> = {
  generateTitleNode: "Preparing proposal request",
  requirementAnalysisNode: "Discovering and analysing RFP coverage",
  gapAnalysisNode: "Identifying gaps and clarifications",
  retrieveSimilarProposalsNode: "Retrieving relevant historical proposals",
  clarificationQuestionsNode: "Preparing clarification questions",
  retrieveCompanyKnowledgeNode: "Waiting for clarification answers",
  retrieveCostingNode: "Retrieving commercial workbook tables",
  initializeProposalDraftNode: "Preparing proposal structure",
  getNextProposalSectionNode: "Selecting the next proposal section",
  generateProposalSectionNode: "Generating proposal section",
  aiReviewNode: "Evaluating proposal quality",
  managerReviewGateNode: "Waiting for manager review",
  regenerateSectionsNode: "Regenerating selected sections",
  exportDocumentNode: "Finalising proposal export",
  END: "Completed",
};

export function isHumanInputNode(node: string | null | undefined): boolean {
  return node === "retrieveCompanyKnowledgeNode" || node === "managerReviewGateNode";
}

export function deriveWorkflowStatus(input: {
  hasState: boolean;
  nextNodes?: readonly string[];
  exportUrl?: string | null;
  error?: WorkflowErrorState | null;
  /**
   * When explicitly `false`, a checkpoint paused on an automated node with no
   * live direct execution lock and no active background job is treated as
   * interrupted (`failed`, retryable) rather than misleadingly `"running"`.
   */
  hasActiveExecution?: boolean;
}): WorkflowRunStatus {
  if (!input.hasState) return "not_started";
  if (input.error) return "failed";
  if (input.exportUrl || !input.nextNodes?.length) return "completed";
  if (isHumanInputNode(input.nextNodes[0])) return "waiting_for_input";
  if (input.hasActiveExecution === false) return "failed";
  return "running";
}

export function workflowStageForNode(node: string | null | undefined): number {
  if (!node) return 7;
  if (node === "retrieveCompanyKnowledgeNode") return 5;
  if (node === "aiReviewNode" || node === "managerReviewGateNode" || node === "regenerateSectionsNode" || node === "exportDocumentNode") return 7;
  if (node === "retrieveCostingNode" || node === "initializeProposalDraftNode" || node === "getNextProposalSectionNode" || node === "generateProposalSectionNode") return 6;
  if (node === "clarificationQuestionsNode") return 4;
  if (node === "gapAnalysisNode" || node === "retrieveSimilarProposalsNode") return 3;
  return 2;
}

export function workflowStatusMessage(node: string | null | undefined): string {
  return WORKFLOW_NODE_LABELS[node || "END"] || node || "Workflow status unavailable";
}
