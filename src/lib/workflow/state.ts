import { Annotation } from "@langchain/langgraph";
import type { RetrievedCosting } from "@/lib/costing/commercial-costing.repository";
import type {
  EvidenceReference,
  StructuredProposalSection,
} from "@/lib/proposal/structured-content";
import type { WorkflowErrorState, WorkflowRunStatus } from "./workflow-status";
import type { GapDecision, ProposalGap } from "./gap-analysis";
import type {
  NormalizedRequirement,
  ProposalQualityReport,
  QualityFindingResolution,
  RequirementSectionOverride,
} from "@/lib/proposal/quality-gate";
import type { Document as LangChainDocument } from "@langchain/core/documents";
import type {
  EditorialCycleState,
  EditorialReviewReport,
} from "@/lib/proposal/editorial-review";

/**
 * Proposal sections are intentionally keyed dynamically. Different opportunities
 * (RFP, RFI, SOW, quotation) require different response structures, and persisted
 * checkpoints must retain the selected order without a schema migration whenever
 * a manager adds a template section.
 */
export type ProposalDraft = Record<string, ProposalSection>;

// Type definitions for complex state objects
export interface RequirementAnalysis {
  businessObjectives: string[];
  functionalRequirements: string[];
  nonFunctionalRequirements: string[];
  constraints: string[];
  dependencies: string[];
  assumptions: string[];
}

export interface GapAnalysis {
  gaps: ProposalGap[];
}

export interface ProposalSection extends Partial<StructuredProposalSection> {
  /** Final human wording; automated final preparation must preserve this section. */
  authoritativeText?: boolean;
  title: string;
  /** Legacy Markdown retained while old checkpoints are migrated. */
  content?: string;
  needsRegeneration?: boolean;
}

export interface SimilarProposalSummary {
  title: string;
  summary?: string;
  [key: string]: unknown;
}

export interface AIReviewResult {
  isConsistent: boolean;
  score: number;
  summary: string;
  scoreBreakdown: {
    requirementCoverage: number;
    evidenceGrounding: number;
    internalConsistency: number;
    scopeAndDelivery: number;
    commercialIntegrity: number;
  };
  feedback: string[];
  flaggedSections: string[];
}

export interface ProposalMetadata {
  clientName?: string;
  supplierName?: string;
  proposalTitle?: string;
  proposalVersion?: string;
}

// LangGraph Annotation Definition
export const WorkflowStateAnnotation = Annotation.Root({
  proposalId: Annotation<string>(),
  ownerId: Annotation<string>(),
  aiProfile: Annotation<string>(),

  initialPrompt: Annotation<string>(),
  title: Annotation<string>(),
  proposalMetadata: Annotation<ProposalMetadata>(),

  requestSummary: Annotation<string>(),
  searchQuery: Annotation<string>(),

  // RAG Ingestion Outputs (from Stage 1)
  clientDocIds: Annotation<string[]>(),

  commercialDocumentId: Annotation<string | undefined>(),
  costing: Annotation<RetrievedCosting>(),

  // Workflow Pipeline States
  requirementAnalysis: Annotation<RequirementAnalysis>(),
  normalizedRequirements: Annotation<NormalizedRequirement[]>(),
  requirementEvidence: Annotation<{
    text: string;
    references: EvidenceReference[];
  }>(),
  coverageSectionTitles: Annotation<string[]>(),
  gapAnalysis: Annotation<GapAnalysis>(),
  similarProposals: Annotation<SimilarProposalSummary[]>(),
  clarificationQuestions: Annotation<string[]>(),
  clarificationGapIds: Annotation<string[]>(),
  gapDecisions: Annotation<Record<string, GapDecision>>(),

  // Human Interrupt 1
  userAnswers: Annotation<Record<string, string>>(),
  reviewWorkspace: Annotation<import("./review-draft").ReviewWorkspace>(),

  companyKnowledge: Annotation<LangChainDocument[]>(),

  proposalDraft: Annotation<ProposalDraft>(),

  currentSection: Annotation<string | null>(),
  sectionsToGenerate: Annotation<string[]>(),

  aiReview: Annotation<AIReviewResult>(),
  editorialReview: Annotation<EditorialReviewReport>(),
  editorialResolutions:
    Annotation<
      import("@/lib/proposal/editorial-resolution").EditorialResolutions
    >(),
  editorialCycle: Annotation<EditorialCycleState>(),
  qualityReport: Annotation<ProposalQualityReport>(),
  requirementSectionOverrides:
    Annotation<Record<string, RequirementSectionOverride>>(),
  qualityFindingResolutions:
    Annotation<Record<string, QualityFindingResolution>>(),
  qualityRevalidationAttempts: Annotation<Record<string, number>>(),
  qualityEscalation: Annotation<import("@/lib/proposal/claim-convergence").QualityEscalation | null>(),
  qualityDecisionHistory: Annotation<import("@/lib/proposal/claim-convergence").QualityDecisionEvent[]>(),

  // Human Interrupt 2
  managerApproved: Annotation<boolean>(),
  managerFeedback: Annotation<Record<string, string>>(), // sectionKey -> instruction

  finalProposal: Annotation<ProposalDraft>(),
  exportUrl: Annotation<string>(),
  workflowStatus: Annotation<WorkflowRunStatus>(),
  workflowError: Annotation<WorkflowErrorState | null>(),
});

export type WorkflowState = typeof WorkflowStateAnnotation.State;
