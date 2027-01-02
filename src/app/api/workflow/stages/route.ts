// src/app/api/workflow/stages/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getCompiledGraph } from "@/lib/workflow/graph";
import {
  deriveWorkflowStatus,
  interruptedRunError,
  isHumanInputNode,
  resolveWorkflowError,
  workflowStatusMessage,
} from "@/lib/workflow/workflow-status";
import type { WorkflowErrorState } from "@/lib/workflow/workflow-status";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { isProposalExecutionLocked } from "@/lib/workflow/action-lock";

type StageState = Record<string, unknown> & {
  exportUrl?: string;
  workflowError?: WorkflowErrorState;
  userAnswers?: Record<string, unknown>;
  managerFeedback?: Record<string, unknown>;
  gapDecisions?: Record<string, unknown>;
  qualityFindingResolutions?: Record<string, unknown>;
  requirementSectionOverrides?: Record<string, unknown>;
  editorialResolutions?: Record<string, unknown>;
};

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const threadId = searchParams.get("threadId");

  if (!threadId) {
    return NextResponse.json(
      { error: "threadId is required" },
      { status: 400 },
    );
  }

  try {
    await requireProposalAccess(threadId, "view");
    const graph = await getCompiledGraph();
    const config = { configurable: { thread_id: threadId } };

    const history = [];
    const [current, isDirectActive, activeJobResult] = await Promise.all([
      graph.getState(config),
      isProposalExecutionLocked(pool, threadId),
      pool
        .query("SELECT 1 FROM workflow_jobs WHERE proposal_id=$1 AND status IN ('queued','running') LIMIT 1", [threadId])
        .catch((error: { code?: string }) => (error.code === "42P01" ? { rowCount: 0 } : Promise.reject(error))),
    ]);
    const currentValues = (current.values || {}) as StageState;
    const currentNode = current.next?.[0] || "END";
    const savedError = resolveWorkflowError(currentValues.workflowError, current.tasks, current.createdAt);
    const hasActiveExecution = isDirectActive || Boolean(activeJobResult.rowCount);
    const runStatus = deriveWorkflowStatus({
      hasState: Object.keys(currentValues).length > 0,
      nextNodes: current.next,
      exportUrl: currentValues.exportUrl,
      error: savedError,
      hasActiveExecution,
    });
    const workflowError =
      savedError || (runStatus === "failed" && !hasActiveExecution ? interruptedRunError(currentNode, current.createdAt) : null);

    history.push({
      checkpointId: current.config.configurable?.checkpoint_id,
      node: currentNode,
      label: workflowStatusMessage(currentNode),
      isHITL: runStatus === "waiting_for_input",
      status:
        runStatus === "failed"
          ? "failed"
          : runStatus === "waiting_for_input"
            ? "waiting_for_input"
            : runStatus === "completed"
              ? "completed"
              : "in_progress",
      error: workflowError,
      input: current.metadata?.writes || null,
      output: currentValues,
    });

    for await (const stateSnapshot of graph.getStateHistory(config)) {
      const nodeName =
        stateSnapshot.next.length > 0 ? stateSnapshot.next[0] : "END";
      const stateValues = (stateSnapshot.values || {}) as StageState;

      let combinedHumanInput: Record<string, unknown> | null = null;

      // Attach submitted human decisions to the checkpoints around each HITL boundary.
      if (
        [
          "retrieveCompanyKnowledgeNode",
          "managerReviewGateNode",
          "aiReviewNode",
        ].includes(nodeName)
      ) {
        combinedHumanInput = {};

        // 1. Clarification Question Answers (submitted before retrieveCompanyKnowledgeNode)
        if (
          stateValues.userAnswers &&
          Object.keys(stateValues.userAnswers).length > 0
        ) {
          combinedHumanInput["Clarification Answers (User)"] =
            stateValues.userAnswers;
        }

        // 2. Section Modifications & Instructions (submitted by Manager)
        if (
          stateValues.managerFeedback &&
          Object.keys(stateValues.managerFeedback).length > 0
        ) {
          combinedHumanInput["Section Modifications (Manager)"] =
            stateValues.managerFeedback;
        }
        if (
          stateValues.gapDecisions &&
          Object.keys(stateValues.gapDecisions).length > 0
        ) {
          combinedHumanInput["Gap Decisions (User)"] = stateValues.gapDecisions;
        }
        if (
          stateValues.qualityFindingResolutions &&
          Object.keys(stateValues.qualityFindingResolutions).length > 0
        ) {
          combinedHumanInput["Quality Decisions (Manager)"] =
            stateValues.qualityFindingResolutions;
        }
        if (
          stateValues.requirementSectionOverrides &&
          Object.keys(stateValues.requirementSectionOverrides).length > 0
        ) {
          combinedHumanInput["Requirement Mappings (Manager)"] =
            stateValues.requirementSectionOverrides;
        }
        if (
          stateValues.editorialResolutions &&
          Object.keys(stateValues.editorialResolutions).length > 0
        ) {
          combinedHumanInput["Editorial Decisions (Manager)"] =
            stateValues.editorialResolutions;
        }

        // Clean up if neither human input field exists
        if (Object.keys(combinedHumanInput).length === 0) {
          combinedHumanInput = null;
        }
      }

      history.push({
        checkpointId: stateSnapshot.config.configurable?.checkpoint_id,
        node: nodeName,
        isHITL: isHumanInputNode(nodeName),
        status: "completed",
        label: workflowStatusMessage(nodeName),
        humanInput: combinedHumanInput,
        input: stateSnapshot.metadata?.writes || stateSnapshot.values,
        output: stateSnapshot.values,
      });
    }

    return NextResponse.json({ status: runStatus, currentNode, history });
  } catch (error: unknown) {
    const auth = authErrorResponse(error); if (auth) return auth;
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not load workflow stage history.",
      },
      { status: 500 },
    );
  }
}
