// src/lib/workflow/graph.ts
import { StateGraph, START, END } from "@langchain/langgraph";
import { WorkflowStateAnnotation } from "./state";
import { getPostgresCheckpointer } from "./checkpointer";
import {
  generateTitleNode,
  requirementAnalysisNode,
  gapAnalysisNode,
  retrieveSimilarProposalsNode,
  clarificationQuestionsNode,
  retrieveCompanyKnowledgeNode,
  initializeProposalDraftNode,
  getNextProposalSectionNode,
  generateProposalSectionNode,
  aiReviewNode,
  managerReviewGateNode,
  regenerateSectionsNode,
  exportDocumentNode,
  retrieveCostingNode,
} from "./nodes";

// Singleton graph cache to prevent redundant re-compilations
let compiledGraphCache: any = null;

// Edge Router to determine post-review action
function routeAfterManagerReview(state: typeof WorkflowStateAnnotation.State) {
  return state.managerApproved === true
    ? "exportDocumentNode"
    : "regenerateSectionsNode";
}

const workflow = new StateGraph(WorkflowStateAnnotation)
  .addNode("generateTitleNode", generateTitleNode)
  .addNode("requirementAnalysisNode", requirementAnalysisNode)
  .addNode("gapAnalysisNode", gapAnalysisNode)
  .addNode("retrieveSimilarProposalsNode", retrieveSimilarProposalsNode)
  .addNode("clarificationQuestionsNode", clarificationQuestionsNode)
  .addNode("retrieveCompanyKnowledgeNode", retrieveCompanyKnowledgeNode)
  .addNode("initializeProposalDraftNode", initializeProposalDraftNode)
  .addNode("getNextProposalSectionNode", getNextProposalSectionNode)
  .addNode("generateProposalSectionNode", generateProposalSectionNode)
  .addNode("aiReviewNode", aiReviewNode)
  .addNode("managerReviewGateNode", managerReviewGateNode)
  .addNode("regenerateSectionsNode", regenerateSectionsNode)
  .addNode("exportDocumentNode", exportDocumentNode)
  .addNode("retrieveCostingNode", retrieveCostingNode)

  // Sequential start execution (prevents 429 TPM rate-limit spikes from parallel fan-out)
  .addEdge(START, "generateTitleNode")
  .addEdge("generateTitleNode", "requirementAnalysisNode")

  // Core sequential execution pipeline
  .addEdge("requirementAnalysisNode", "gapAnalysisNode")
  .addEdge("gapAnalysisNode", "retrieveSimilarProposalsNode")
  .addEdge("retrieveSimilarProposalsNode", "clarificationQuestionsNode")
  .addEdge("clarificationQuestionsNode", "retrieveCompanyKnowledgeNode")

  // .addEdge("retrieveCompanyKnowledgeNode", "initializeProposalDraftNode")
  .addEdge("retrieveCompanyKnowledgeNode", "retrieveCostingNode")
  .addEdge("retrieveCostingNode", "initializeProposalDraftNode")

  .addEdge("initializeProposalDraftNode", "getNextProposalSectionNode")

  // Section drafting loop
  .addConditionalEdges(
    "getNextProposalSectionNode",
    (state) => {
      if (!state.currentSection) {
        return "aiReviewNode";
      }
      return "generateProposalSectionNode";
    },
    ["generateProposalSectionNode", "aiReviewNode"]
  )
  .addEdge("generateProposalSectionNode", "getNextProposalSectionNode")

  // Review & Approval Routing
  .addEdge("aiReviewNode", "managerReviewGateNode")
  .addConditionalEdges(
    "managerReviewGateNode",
    routeAfterManagerReview,
    ["exportDocumentNode", "regenerateSectionsNode"]
  )

  // Regeneration loop & completion
  .addEdge("regenerateSectionsNode", "aiReviewNode")
  .addConditionalEdges(
    "exportDocumentNode",
    (state) => state.qualityReport?.blocking || state.editorialReview?.blocking ? "managerReviewGateNode" : END,
    ["managerReviewGateNode", END],
  );

/**
 * Retrieves the compiled LangGraph workflow instance safely wrapped with Postgres checkpointer.
 * Caches instance after initial compile to prevent database connection bloat.
 */
export async function getCompiledGraph() {
  if (compiledGraphCache) {
    return compiledGraphCache;
  }

  const checkpointerInstance = await getPostgresCheckpointer();

  compiledGraphCache = workflow.compile({
    checkpointer: checkpointerInstance,
    interruptBefore: ["retrieveCompanyKnowledgeNode", "managerReviewGateNode"],
  });

  return compiledGraphCache;
}
