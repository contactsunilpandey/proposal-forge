import { NextResponse } from "next/server";
import { getCompiledGraph } from "@/lib/workflow/graph";
import { deriveWorkflowStatus, resolveWorkflowError, workflowStageForNode, workflowStatusMessage } from "@/lib/workflow/workflow-status";
import { deriveWorkflowProgress } from "@/lib/workflow/workflow-progress";
import { configuredModelName } from "@/lib/ai/chat-model";

import { evaluateEditorialQuality } from "@/lib/proposal/editorial-review";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { JobStore } from "@/lib/workflow/job-store";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: threadId } = await params;
    await requireProposalAccess(threadId, "view");
    let jobResult = await pool.query(
      `SELECT id,status,action,attempt,error_code,diagnostic,lease_owner,created_at,updated_at
       FROM workflow_jobs WHERE proposal_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [threadId],
    ).catch((error: { code?: string }) => {
      if (error.code === "42P01") return { rows: [] };
      throw error;
    });
    let job = jobResult.rows[0] || null;
    // A live parent worker writes a heartbeat every ten seconds. If its record
    // has gone quiet, retain the checkpoint and expose a retry state now rather
    // than showing a misleading active-workflow message until the lease ends.
    if (job?.status === "running") {
      const worker = await pool.query(
        "SELECT 1 FROM workflow_workers WHERE id=$1 AND heartbeat_at>now()-interval '30 seconds'",
        [job.lease_owner],
      );
      if (!worker.rowCount) {
        await new JobStore(pool).recoverStalled(threadId);
        jobResult = await pool.query(
          `SELECT id,status,action,attempt,error_code,diagnostic,lease_owner,created_at,updated_at
           FROM workflow_jobs WHERE proposal_id=$1 ORDER BY created_at DESC LIMIT 1`,
          [threadId],
        );
        job = jobResult.rows[0] || null;
      }
    }
    const graph = await getCompiledGraph();
    const snapshot = await graph.getState({ configurable: { thread_id: threadId } });
    const values = snapshot.values || {};
    if (!Object.keys(values).length && !job) return NextResponse.json({ error: "Thread state not found" }, { status: 404 });
    const nextNodes = [...(snapshot.next || [])];
    const currentNode = nextNodes[0] || null;
    const reviewDraft = currentNode === "managerReviewGateNode" ? values.proposalDraft || values.finalProposal : values.finalProposal || values.proposalDraft;
    const workflowError = resolveWorkflowError(values.workflowError, snapshot.tasks, snapshot.createdAt);
    const checkpointStatus = deriveWorkflowStatus({ hasState: Object.keys(values).length > 0, nextNodes, exportUrl: values.exportUrl, error: workflowError });
    const activeJob = job && ["queued", "running"].includes(job.status);
    const failedJob = job?.status === "failed";
    const status = activeJob ? "running" : failedJob ? "failed" : checkpointStatus;
    const failureMessages: Record<string,string> = {
      provider_context_limit: "The selected model context limit was exceeded. Increase the local context size or reduce the request.",
      provider_output_limit: "The model reached its output limit before completing the structured response. Increase the local output allowance, restart the app and worker, then retry from saved progress.",
      provider_timeout: "The model request timed out. Saved workflow progress is available for retry.",
      provider_rate_limit: "The provider rate limit stopped this operation. Retry after the provider limit resets.",
      provider_unavailable: "The configured model server was unavailable. Confirm it is running, then retry.",
      worker_profile_mismatch: "The worker profile does not match the queued job. Restart the matching worker.",
      child_terminated_signal: `The workflow process was terminated${job?.diagnostic?.signal ? ` by ${job.diagnostic.signal}` : ""}. Saved progress is available for retry.`,
      worker_interrupted_review_checkpoint: "The worker stopped after saving progress. Retry from the saved checkpoint.",
      worker_operation_failed: "The workflow executor reported an error. Check the worker log using this job ID.",
    };
    const jobMessage = job?.status === "queued"
      ? "Queued for background execution."
      : job?.status === "running"
        ? "Background execution is in progress."
        : failedJob
          ? failureMessages[job.error_code] || "Background execution stopped safely. Saved workflow progress is available for retry."
          : null;
    const messages = Array.isArray(values.messages) ? values.messages.map((msg: { _getType?: () => string; type?: string; role?: string; content?: unknown }) => ({
      role: msg._getType?.() === "human" || msg.type === "human" || msg.role === "user" ? "user" : "assistant",
      content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content),
    })) : [];
    const progress = deriveWorkflowProgress({
      hasState: Object.keys(values).length > 0,
      nextNodes,
      exportUrl: values.exportUrl,
      proposalDraft: reviewDraft,
      currentSection: values.currentSection,
      sectionsToGenerate: values.sectionsToGenerate,
      semanticReviewStatus: values.qualityReport?.semanticReviewStatus,
      lastCheckpointId: snapshot.config?.configurable?.checkpoint_id ?? null,
      lastCheckpointAt: snapshot.createdAt ?? null,
      activeModel: configuredModelName("primary"),
      startedAt: job?.created_at ? new Date(job.created_at).toISOString() : snapshot.createdAt ?? null,
    });
    return NextResponse.json({
      threadId,
      messages,
      proposalMetadata: values.proposalMetadata || {},
      proposalDraft: reviewDraft || null,
      clarificationQuestions: values.clarificationQuestions || [],
      clarificationGapIds: values.clarificationGapIds || [],
      gapAnalysis: values.gapAnalysis || { gaps: [] },
      gapDecisions: values.gapDecisions || {},
      userAnswers: values.userAnswers || {},
      aiReview: values.aiReview || null,
      editorialReview: currentNode === "managerReviewGateNode" && reviewDraft ? evaluateEditorialQuality(reviewDraft) : values.editorialReview || null,
      editorialResolutions: values.editorialResolutions || {},
      editorialCycle: values.editorialCycle || { completed: 0, maximum: 2, limitReached: false },
      qualityReport: values.qualityReport || null,
      requirementSectionOverrides: values.requirementSectionOverrides || {},
      qualityFindingResolutions: values.qualityFindingResolutions || {},
      managerFeedback: values.managerFeedback || {},
      exportUrl: values.exportUrl || null,
      workflowStage: workflowStageForNode(currentNode),
      workflow: {
        status,
        currentNode,
        nextNodes,
        message: jobMessage || (status === "failed" ? workflowError?.message : workflowStatusMessage(currentNode)),
        waitingFor: status === "waiting_for_input" ? (currentNode === "managerReviewGateNode" ? "manager_review" : "clarifications") : null,
        error: workflowError,
        canRetry: status === "failed" && workflowError?.retryable !== false,
        job: job ? { id: job.id, status: job.status, action: job.action, attempt: job.attempt, errorCode: job.error_code, diagnostic: job.diagnostic } : null,
        progress,
      },
    });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("Error retrieving thread state:", error);
    return NextResponse.json({ error: "Failed to load thread state" }, { status: 500 });
  }
}
