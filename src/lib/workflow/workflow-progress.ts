import { WORKFLOW_NODE_LABELS } from "./workflow-status";
import type { ProposalDraft } from "./state";

export interface WorkflowSectionProgress {
  completed: number;
  total: number;
  currentKey: string | null;
  currentTitle: string | null;
}

export interface WorkflowReviewProgress {
  reviewed: number;
  total: number;
}

export interface WorkflowLiveActivity {
  completedCalls: number;
  failedCalls: number;
  lastNode: string | null;
  lastSection: string | null;
  lastModel: string | null;
  lastStatus: string | null;
  lastErrorCode: string | null;
  lastEventAt: string | null;
}

export interface WorkflowProgress {
  /** Integer 0..100, derived strictly from persisted LangGraph checkpoint state. */
  percent: number;
  label: string;
  currentNode: string | null;
  sectionProgress: WorkflowSectionProgress | null;
  reviewProgress: WorkflowReviewProgress | null;
  liveActivity?: WorkflowLiveActivity | null;
  lastCheckpointId: string | null;
  lastCheckpointAt: string | null;
  activeModel: string | null;
  /** Informational only for client/terminal elapsed timer; never drives percent. */
  startedAt: string | null;
}

export interface DeriveWorkflowProgressInput {
  hasState: boolean;
  nextNodes?: readonly string[] | null;
  exportUrl?: string | null;
  proposalDraft?: ProposalDraft | null;
  currentSection?: string | null;
  sectionsToGenerate?: readonly string[] | null;
  semanticReviewStatus?: {
    total?: number;
    reviewed?: number;
    pending?: number;
  } | null;
  lastCheckpointId?: string | null;
  lastCheckpointAt?: string | null;
  activeModel?: string | null;
  startedAt?: string | null;
  liveActivity?: WorkflowLiveActivity | null;
}

function sectionHasContent(section: ProposalDraft[string] | undefined): boolean {
  if (!section) return false;
  if (Array.isArray(section.blocks) && section.blocks.length > 0) return true;
  if (typeof section.content === "string" && section.content.trim().length > 0) return true;
  return false;
}

function computeSectionProgress(input: DeriveWorkflowProgressInput): WorkflowSectionProgress | null {
  const draft = input.proposalDraft;
  const draftKeys = draft ? Object.keys(draft) : [];
  const remaining = Array.isArray(input.sectionsToGenerate) ? input.sectionsToGenerate : [];
  if (!draftKeys.length && !remaining.length) return null;

  const completed = draftKeys.filter((key) => sectionHasContent(draft?.[key])).length;
  const total = Math.max(draftKeys.length, completed + remaining.length);
  if (total <= 0) return null;

  const currentKey =
    (typeof input.currentSection === "string" && input.currentSection.trim()) ||
    remaining[0] ||
    null;
  const currentTitle = currentKey ? draft?.[currentKey]?.title || currentKey : null;

  return { completed, total, currentKey, currentTitle };
}

function computeReviewProgress(input: DeriveWorkflowProgressInput): WorkflowReviewProgress | null {
  const status = input.semanticReviewStatus;
  if (!status || typeof status.total !== "number" || status.total <= 0) return null;
  const total = Math.max(0, Math.floor(status.total));
  const reviewed = Math.min(total, Math.max(0, Math.floor(status.reviewed ?? 0)));
  return { reviewed, total };
}

/**
 * Derives deterministic workflow progress (0..100%) strictly from persisted
 * LangGraph checkpoint state. Never uses elapsed time to compute percentage.
 * Manager Review is always 95%; 100% is reported only after manager approval
 * and completed export.
 */
export function deriveWorkflowProgress(input: DeriveWorkflowProgressInput): WorkflowProgress {
  const base = {
    lastCheckpointId: input.lastCheckpointId ?? null,
    lastCheckpointAt: input.lastCheckpointAt ?? null,
    activeModel: input.activeModel ?? null,
    startedAt: input.startedAt ?? null,
    ...(input.liveActivity ? { liveActivity: input.liveActivity } : {}),
  };

  if (!input.hasState) {
    return {
      ...base,
      percent: 0,
      label: "Not started",
      currentNode: null,
      sectionProgress: null,
      reviewProgress: null,
    };
  }

  const nextNodes = input.nextNodes ?? [];
  const currentNode = nextNodes[0] ?? null;
  const sectionProgress = computeSectionProgress(input);
  const reviewProgress = computeReviewProgress(input);

  // Completed ONLY when no next nodes remain AND exportUrl is present (or graph reached END after export)
  if (!nextNodes.length && Boolean(input.exportUrl)) {
    return {
      ...base,
      percent: 100,
      label: "Completed",
      currentNode: null,
      sectionProgress,
      reviewProgress,
    };
  }

  // Manager Review gate is explicitly 95%, never 100%
  if (currentNode === "managerReviewGateNode") {
    return {
      ...base,
      percent: 95,
      label: "Waiting for manager review",
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  if (currentNode === "exportDocumentNode") {
    return {
      ...base,
      percent: 98,
      label: WORKFLOW_NODE_LABELS.exportDocumentNode,
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  if (currentNode === "regenerateSectionsNode") {
    return {
      ...base,
      percent: 85,
      label: WORKFLOW_NODE_LABELS.regenerateSectionsNode,
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  if (currentNode === "aiReviewNode") {
    const percent = reviewProgress
      ? Math.min(94, 80 + Math.round((reviewProgress.reviewed / reviewProgress.total) * 14))
      : 82;
    const label = reviewProgress
      ? `Evaluating proposal quality (${reviewProgress.reviewed} of ${reviewProgress.total} passages)`
      : WORKFLOW_NODE_LABELS.aiReviewNode;
    return {
      ...base,
      percent,
      label,
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  if (currentNode === "getNextProposalSectionNode" || currentNode === "generateProposalSectionNode") {
    if (sectionProgress && sectionProgress.total > 0) {
      const ratio = Math.min(1, sectionProgress.completed / sectionProgress.total);
      const percent = Math.min(80, 40 + Math.round(ratio * 40));
      const activeIndex = Math.min(sectionProgress.completed + 1, sectionProgress.total);
      const suffix = sectionProgress.currentTitle ? `: ${sectionProgress.currentTitle}` : "";
      return {
        ...base,
        percent,
        label: `Generating section ${activeIndex} of ${sectionProgress.total}${suffix}`,
        currentNode,
        sectionProgress,
        reviewProgress,
      };
    }
    return {
      ...base,
      percent: 40,
      label: WORKFLOW_NODE_LABELS[currentNode],
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  const fixedNodePercent: Record<string, number> = {
    generateTitleNode: 5,
    requirementAnalysisNode: 10,
    gapAnalysisNode: 15,
    retrieveSimilarProposalsNode: 20,
    clarificationQuestionsNode: 25,
    retrieveCompanyKnowledgeNode: 30,
    retrieveCostingNode: 35,
    initializeProposalDraftNode: 40,
  };

  if (currentNode && currentNode in fixedNodePercent) {
    return {
      ...base,
      percent: fixedNodePercent[currentNode],
      label: WORKFLOW_NODE_LABELS[currentNode] || currentNode,
      currentNode,
      sectionProgress,
      reviewProgress,
    };
  }

  // Fallback when graph finished without exportUrl (still waiting / not exported)
  if (!nextNodes.length) {
    return {
      ...base,
      percent: 95,
      label: "Waiting for manager review",
      currentNode: null,
      sectionProgress,
      reviewProgress,
    };
  }

  return {
    ...base,
    percent: 10,
    label: WORKFLOW_NODE_LABELS[currentNode || ""] || currentNode || "Running workflow",
    currentNode,
    sectionProgress,
    reviewProgress,
  };
}
