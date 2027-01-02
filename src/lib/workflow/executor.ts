import { withLogContext, logEvent } from "@/lib/observability/logger";
import { pool as actionPool } from "@/lib/db";
import { alreadyLocked } from "@/lib/workflow/action-lock";
import { completeClaimReview, signature } from "@/lib/proposal/claim-review";
import { createClaimReviewer } from "@/lib/proposal/claim-review-model";
import { recoverEvaluationEvidence } from "@/lib/proposal/evidence";
import { introducesRisk, reviewEscalation } from "@/lib/proposal/claim-convergence";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getCompiledGraph } from "@/lib/workflow/graph";
import { deriveWorkflowStatus, resolveWorkflowError, workflowStatusMessage, type WorkflowErrorState } from "@/lib/workflow/workflow-status";
import { validateGapContinuation } from "@/lib/workflow/gap-analysis";
import { applyRequirementMappingDecisions, evaluateProposalQuality, normalizeRequirements } from "@/lib/proposal/quality-gate";
import type { QualityFinding, QualityFindingResolution, QualityFindingResolutionAction, RequirementResolution, RequirementSectionOverride } from "@/lib/proposal/quality-gate";
import { advanceQualityRevalidationAttempts, applyDeterministicQualityResolutions, QUALITY_RESOLUTION_ACTIONS } from "@/lib/proposal/quality-resolution";
import { persistQualityReport, persistQualityDecision } from "@/lib/proposal/quality-repository";
import { finalizeProposalDraft } from "@/lib/proposal/proposal-quality";
import type { ProposalDraft } from "@/lib/workflow/state";
import type { ProposalMetadata } from "@/lib/workflow/state";
import { buildReopenManagerReviewUpdate, isPreResolutionManagerReview, managerReviewCoverageScore, REOPEN_MANAGER_REVIEW_AS_NODE } from "@/lib/workflow/reopen-manager-review";
import { evaluateEditorialQuality } from "@/lib/proposal/editorial-review";

import { applyEditorialDecision, assertClientFacingReplacement } from "@/lib/proposal/editorial-resolution";
import { authErrorResponse, requireProposalAccess, requireUser } from "@/lib/auth/session";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { configuredModelName } from "@/lib/ai/chat-model";

const WORKFLOW_RECURSION_LIMIT = 100;

function proposalMetadata(value: unknown): ProposalMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const input = value as Record<string, unknown>;
  const clean = (key: keyof ProposalMetadata, max: number) => typeof input[key] === "string" ? input[key].trim().slice(0, max) : "";
  return {
    clientName: clean("clientName", 160) || undefined,
    supplierName: clean("supplierName", 160) || undefined,
    proposalTitle: clean("proposalTitle", 200) || undefined,
    proposalVersion: clean("proposalVersion", 40) || undefined,
  };
}

type WorkflowSnapshot = {
  values?: Record<string, unknown> & {
    title?: string;
    exportUrl?: string;
    workflowError?: WorkflowErrorState;
  };
  next?: string[];
  tasks?: { name: string; error?: unknown }[];
  createdAt?: string;
};

function responseFromSnapshot(snapshot: WorkflowSnapshot) {
  const values = snapshot.values || {};
  const nextNodes = [...(snapshot.next || [])];
  const workflowError = resolveWorkflowError(values.workflowError, snapshot.tasks, snapshot.createdAt);
  const status = deriveWorkflowStatus({ hasState: Object.keys(values).length > 0, nextNodes, exportUrl: values.exportUrl, error: workflowError });
  return {
    success: status !== "failed",
    title: values.title || "New Proposal",
    state: values,
    nextNodes,
    workflow: {
      status,
      currentNode: nextNodes[0] || null,
      message: status === "failed" ? workflowError?.message : workflowStatusMessage(nextNodes[0]),
      waitingFor: status === "waiting_for_input" ? (nextNodes[0] === "managerReviewGateNode" ? "manager_review" : "clarifications") : null,
      canRetry: status === "failed" && workflowError?.retryable !== false,
    },
  };
}

async function handleWorkflowAction(req: Request) {
  const requestId = randomUUID();
  let graph: Awaited<ReturnType<typeof getCompiledGraph>> | null = null;
  let config: { configurable: { thread_id: string }; recursionLimit: number } | null = null;
  try {
    const body = await req.json();
    const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim() : "";
    if (!proposalId) return NextResponse.json({ error: "Invalid or missing proposalId format.", requestId }, { status: 400 });

    const user = await requireUser();
    if (body.action === "START") {
      const profile = runtimeProfile();
      await actionPool.query(`INSERT INTO threads(id,title,metadata,owner_id,ai_profile) VALUES($1,'New Proposal Thread',$2,$3,$4) ON CONFLICT(id) DO NOTHING`, [proposalId, JSON.stringify({ createdAt: new Date().toISOString() }), user.id, profile.name]);
    }
    await requireProposalAccess(proposalId);

    graph = await getCompiledGraph();
    // A full proposal traverses two graph nodes per generated section, in
    // addition to analysis, retrieval, review, and checkpoint-resume nodes.
    config = { configurable: { thread_id: proposalId }, recursionLimit: WORKFLOW_RECURSION_LIMIT };
    const existingState = await graph.getState(config);
    const hasExistingState = Boolean(existingState.values && Object.keys(existingState.values).length);
    const activeProfile = runtimeProfile();
    if (hasExistingState && existingState.values.aiProfile && existingState.values.aiProfile !== activeProfile.name) {
      return NextResponse.json({ error: `This proposal was created with AI profile '${existingState.values.aiProfile}'. Restart the server with that profile before resuming it.`, requestId }, { status: 409 });
    }

    if (body.action === "STATUS") {
      if (!hasExistingState) return NextResponse.json({ error: "Workflow state not found.", requestId }, { status: 404 });
      return NextResponse.json(responseFromSnapshot(existingState));
    }

    if (body.action === "REVALIDATE_QUALITY") {
      if (!existingState.next?.includes("managerReviewGateNode")) return NextResponse.json({ error: "Revalidation requires active Manager Review." }, { status: 409 });
      let draft = (existingState.values.proposalDraft || existingState.values.finalProposal || {}) as ProposalDraft;
      const originalBasis = signature(draft);
      const { fastModel } = await import("@/lib/workflow/nodes");
      const evidence = recoverEvaluationEvidence(Object.values(draft).flatMap(s => s.evidence ?? []), existingState.values.requirementEvidence, existingState.values.userAnswers);
      const recoveredById = new Map(evidence.map(item => [item.sourceId, item]));
      const recoveredDraft = Object.fromEntries(Object.entries(draft).map(([key, section]) => [key, section.evidence ? { ...section, evidence: section.evidence.map(item => recoveredById.get(item.sourceId) ?? item) } : section])) as ProposalDraft;
      if (signature(recoveredDraft) !== originalBasis) draft = recoveredDraft;
      const basis = signature(draft);
      const requirementEvidence = existingState.values.requirementEvidence?.references || evidence;
      const normalizedRequirements = existingState.values.requirementAnalysis
        ? normalizeRequirements(existingState.values.requirementAnalysis, requirementEvidence)
        : existingState.values.normalizedRequirements || [];
      const reviewer = createClaimReviewer(fastModel, proposalId, configuredModelName("fast"));
      if (basis !== originalBasis) {
        const current = await graph.getState(config);
        if (!current.next?.includes("managerReviewGateNode") || signature(current.values.proposalDraft || current.values.finalProposal || {}) !== originalBasis) return NextResponse.json({ error: "Proposal changed during evidence recovery." }, { status: 409 });
        const pendingReport = evaluateProposalQuality({ requirements: normalizedRequirements, proposal: draft, evidence, semanticReview: current.values.qualityReport?.claimReview, requirementSectionOverrides: current.values.requirementSectionOverrides || {}, qualityFindingResolutions: current.values.qualityFindingResolutions || {} });
        await graph.updateState(config, { proposalDraft: draft, qualityReport: pendingReport, managerApproved: false, exportUrl: "" }, "aiReviewNode");
      }
      let run: Awaited<ReturnType<typeof completeClaimReview>>;
      const saveReviewProgress = async (semanticReview: NonNullable<typeof existingState.values.qualityReport>['claimReview'], round: number) => {
        const current = await graph!.getState(config!);
        if (!current.next?.includes("managerReviewGateNode") || signature(current.values.proposalDraft || current.values.finalProposal || {}) !== basis) throw new Error("Proposal changed during revalidation. No proposal text or manager decision was changed.");
        const progressReport = evaluateProposalQuality({ requirements: normalizedRequirements, proposal: draft, evidence, semanticReview, requirementSectionOverrides: current.values.requirementSectionOverrides || {}, qualityFindingResolutions: current.values.qualityFindingResolutions || {} });
        if (progressReport.semanticReviewStatus) progressReport.semanticReviewStatus.rounds = round;
        await graph!.updateState(config!, { normalizedRequirements, qualityReport: progressReport, qualityEscalation: null, managerApproved: false, exportUrl: "" }, "aiReviewNode");
      };
      try {
        run = await completeClaimReview(draft, evidence, reviewer, existingState.values.qualityReport?.claimReview, {
          callsPerRound: 32,
          maximumRounds: 8,
          onRound: saveReviewProgress,
          onProgress: saveReviewProgress,
        });
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Proposal changed during revalidation.")) return NextResponse.json({ error: error.message, requestId }, { status: 409 });
        throw error;
      }
      const latest = await graph.getState(config);
      if (!latest.next?.includes("managerReviewGateNode") || signature(latest.values.proposalDraft || latest.values.finalProposal || {}) !== basis) return NextResponse.json({ error: "Proposal changed during revalidation. No proposal text or manager decision was changed." }, { status: 409 });
      const qualityReport = evaluateProposalQuality({ requirements: normalizedRequirements, proposal: draft, evidence, semanticReview: run.review, requirementSectionOverrides: latest.values.requirementSectionOverrides || {}, qualityFindingResolutions: latest.values.qualityFindingResolutions || {} });
      const spending = reviewer.diagnostics?.();
      if (qualityReport.semanticReviewStatus) {
        qualityReport.semanticReviewStatus.status = run.status;
        qualityReport.semanticReviewStatus.rounds = run.rounds;
        const failed = run.review.exhaustedLocations?.length ?? 0;
        const pending = run.review.pendingPassages ?? 0;
        const classifierIssues = qualityReport.findings.filter(finding => finding.code === "semantic_classification_required").length;
        qualityReport.semanticReviewStatus.message = run.status === "complete"
          ? "Semantic review is complete and manager findings are stable."
          : run.status === "needs_human_review"
            ? `${classifierIssues} passages did not converge automatically. They are now explicit classifier issues for human replacement or removal; all other findings are stable.`
            : `Semantic review stopped after ${run.rounds} bounded rounds: ${failed} passages reached the validation retry limit and ${pending} passages remain unpublished. Evaluator recovery is required.`;
      }
      if (spending?.stopped && qualityReport.semanticReviewStatus) qualityReport.semanticReviewStatus.message = `Semantic review stopped at its $${spending.limitUsd} application spending limit. Progress is saved. Do not retry without reviewing the budget. Reserved estimate: $${spending.reservedUsd.toFixed(4)} across ${spending.requests} requests.`;
      await persistQualityReport(proposalId, qualityReport);
      await graph.updateState(config, { normalizedRequirements, qualityReport, qualityEscalation: run.status === "complete" ? reviewEscalation(qualityReport, latest.values.qualityRevalidationAttempts || {}) ?? null : null, managerApproved: false, exportUrl: "" }, "aiReviewNode");
      return NextResponse.json({ ...responseFromSnapshot(await graph.getState(config)), revalidation: { status: run.status, rounds: run.rounds, reviewed: run.review.reviewedPassages, pending: run.review.pendingPassages, failed: run.review.exhaustedLocations?.length ?? 0, spending } });
    }

    if (body.action === "REOPEN_MANAGER_REVIEW") {
      if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "This development-only action is disabled in production.", requestId }, { status: 403 });
      if (!hasExistingState) return NextResponse.json({ error: "Workflow state not found.", requestId }, { status: 404 });
      const completedProposal = !existingState.next?.length && Boolean(existingState.values.exportUrl) && existingState.values.managerApproved === true;
      const pendingManagerReview = existingState.next?.includes("managerReviewGateNode");
      if (!completedProposal && !pendingManagerReview) {
        return NextResponse.json({ error: "Only a completed proposal or an active Manager Review can be restored.", requestId }, { status: 409 });
      }
      if (!existingState.values.proposalDraft && !existingState.values.finalProposal) {
        return NextResponse.json({ error: "The saved proposal is not available.", requestId }, { status: 409 });
      }
      if (!existingState.values.qualityReport) {
        return NextResponse.json({ error: "The saved quality findings are not available.", requestId }, { status: 409 });
      }

      let reopenValues = existingState.values;
      let bestScore = -1;
      for await (const snapshot of (pendingManagerReview ? (async function* () {})() : graph.getStateHistory(config))) {
        const score = managerReviewCoverageScore(snapshot);
        if (isPreResolutionManagerReview(snapshot) && score > bestScore) {
          reopenValues = snapshot.values;
          bestScore = score;
        }
      }
      const proposal = (reopenValues.proposalDraft || reopenValues.finalProposal) as ProposalDraft;
      const qualityReport = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview,
        requirements: reopenValues.normalizedRequirements || [],
        proposal,
        evidence: Object.values(proposal).flatMap((section) => section.evidence || []),
        requirementSectionOverrides: reopenValues.requirementSectionOverrides || {},
        qualityFindingResolutions: {},
      });
      await persistQualityReport(proposalId, qualityReport);
      await graph.updateState(config, {
        ...buildReopenManagerReviewUpdate(qualityReport),
        qualityFindingResolutions: pendingManagerReview ? existingState.values.qualityFindingResolutions || {} : {},
        proposalDraft: proposal,
        finalProposal: proposal,
        normalizedRequirements: reopenValues.normalizedRequirements || [],
        requirementSectionOverrides: reopenValues.requirementSectionOverrides || {},
        aiReview: reopenValues.aiReview || existingState.values.aiReview,
      }, REOPEN_MANAGER_REVIEW_AS_NODE);
      return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
    }

    if (body.action === "RESOLVE_EDITORIAL_FINDING") {
      if (!existingState.next?.includes("managerReviewGateNode")) return NextResponse.json({ error: "Editorial decisions require active Manager Review.", requestId }, { status: 409 });
      const draft = (existingState.values.proposalDraft || existingState.values.finalProposal || {}) as ProposalDraft;
      const report = evaluateEditorialQuality(draft);
      let update: ReturnType<typeof applyEditorialDecision>;
      try {
        if (!body.decision || typeof body.findingId !== "string") throw new Error("Missing editorial decision.");
        if (body.decision.action !== "manual" && report.findings.find(f => f.id === body.findingId)?.sectionKeys.some(k => draft[k]?.authoritativeText)) throw new Error("Use an explicit human edit for authoritative manager text.");
        const configured = Number(process.env.EDITORIAL_MAX_CORRECTION_CYCLES);
        update = applyEditorialDecision({ draft, report, resolutions: existingState.values.editorialResolutions,
          cycle: existingState.values.editorialCycle, maximum: Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 2,
          findingId: body.findingId, decision: body.decision });
        if (body.decision.action === "manual") {
          const authorizedText = [
            ...(existingState.values.normalizedRequirements || []).map((r: { statement: string }) => r.statement),
            ...Object.values(draft).flatMap(section => (section.evidence || []).map(e => e.excerpt || "")),
          ].join(" ");
          const authorizedNumbers = new Set(authorizedText.match(/\b\d+(?:[.,]\d+)*\b/g) || []);
          const patches = update.editorialResolutions[body.findingId]?.patches || [];
          if (patches.some(patch => (patch.after.match(/\b\d+(?:[.,]\d+)*\b/g) || []).some(n => !new Set(patch.before.match(/\b\d+(?:[.,]\d+)*\b/g) || []).has(n) && !authorizedNumbers.has(n)))) throw new Error("New numerical commitments require supporting requirement or evidence text. Preserve the supported values.");
        }
        // Existing manager-authorized Release 2 passages are protected from editorial rewriting.
        const protectedFindings = (existingState.values.qualityReport?.findings || []).filter((f: QualityFinding) => existingState.values.qualityFindingResolutions?.[f.id]?.action === "manager_authorize");
        if (protectedFindings.some((f: QualityFinding) => f.sectionKeys.some(key => draft[key] !== update.proposalDraft[key]))) throw new Error("This section contains manager-authorized content. Preserve that decision and review its quality resolution separately.");
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid editorial decision", editorialReview: report, state: { ...existingState.values, editorialReview: report }, requestId }, { status: 409 });
      }
      const qualityInput = { requirements: existingState.values.normalizedRequirements || [],
        evidence: Object.values(draft).flatMap(section => section.evidence || []),
        requirementSectionOverrides: existingState.values.requirementSectionOverrides || {},
        qualityFindingResolutions: existingState.values.qualityFindingResolutions || {} };
      const before = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview, ...qualityInput, proposal: draft });
      const qualityReport = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview, ...qualityInput, proposal: update.proposalDraft });
      if (body.decision.action === "apply" && introducesRisk(before, qualityReport)) {
        return NextResponse.json({ error: "The edit would introduce a quality blocker or lose requirement coverage. Revise the passage.", requestId }, { status: 422 });
      }
      // One checkpoint update; keep the existing HITL interrupt and never invoke the graph.
      await graph.updateState(config, { ...update, qualityReport, managerApproved: false, exportUrl: "" }, "aiReviewNode");
      return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
    }

    if (body.action === "UPDATE_REQUIREMENT_MAPPINGS") {
      if (!hasExistingState) return NextResponse.json({ error: "Workflow state not found.", requestId }, { status: 404 });
      if (!existingState.next?.includes('managerReviewGateNode')) return NextResponse.json({error:'Requirement mappings require active Manager Review.',requestId},{status:409});
      const requirements = existingState.values.normalizedRequirements || [];
      const proposal = finalizeProposalDraft(existingState.values.proposalDraft || existingState.values.finalProposal || {}, existingState.values.qualityFindingResolutions);
      const validRequirementIds = new Set<string>(requirements.map((item: { id: string }) => item.id));
      const validSectionKeys = new Set(Object.keys(proposal));
      const allowedResolutions = new Set<RequirementResolution>(["addressed", "excluded", "unresolved"]);
      const supplied = body.requirementSectionOverrides;
      if (!supplied || typeof supplied !== "object" || Array.isArray(supplied)) {
        return NextResponse.json({ error: "Requirement mappings are missing or invalid.", requestId }, { status: 400 });
      }
      const overrides: Record<string, RequirementSectionOverride> = { ...(existingState.values.requirementSectionOverrides || {}) };
      for (const [requirementId, raw] of Object.entries(supplied as Record<string, unknown>)) {
        if (!validRequirementIds.has(requirementId) || !raw || typeof raw !== "object") continue;
        const candidate = raw as { sectionKey?: unknown; resolution?: unknown };
        const resolution = candidate.resolution as RequirementResolution;
        const sectionKey = typeof candidate.sectionKey === "string" && candidate.sectionKey ? candidate.sectionKey : null;
        if (!allowedResolutions.has(resolution)) continue;
        if (resolution === "addressed" && (!sectionKey || !validSectionKeys.has(sectionKey))) continue;
        overrides[requirementId] = { sectionKey: sectionKey && validSectionKeys.has(sectionKey) ? sectionKey : null, resolution };
      }
      const reconciledProposal = applyRequirementMappingDecisions(proposal, requirements, overrides);
      const qualityReport = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview,
        requirements,
        proposal: reconciledProposal,
        evidence: Object.values(reconciledProposal as ProposalDraft).flatMap((section) => section.evidence || []),
        requirementSectionOverrides: overrides,
        qualityFindingResolutions: existingState.values.qualityFindingResolutions || {},
      });
      await persistQualityReport(proposalId, qualityReport);
      await graph.updateState(config, {
        requirementSectionOverrides: overrides,
        proposalDraft: reconciledProposal,
        finalProposal: reconciledProposal,
        qualityReport,
        managerApproved: false,
        exportUrl: "",
      });
      return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
    }

    if (body.action === "APPLY_QUALITY_RESOLUTIONS") {
      if (!existingState.next?.includes("managerReviewGateNode")) return NextResponse.json({ error: "Quality edits require active Manager Review." }, { status: 409 });
      if (body.managerFeedback && Object.keys(body.managerFeedback).length) return NextResponse.json({ error: "Apply final replacements separately from generation instructions." }, { status: 422 });
      if (!hasExistingState) return NextResponse.json({ error: "Workflow state not found.", requestId }, { status: 404 });
      const currentReport = existingState.values.qualityReport;
      if (!currentReport) return NextResponse.json({ error: "Quality report is not available.", requestId }, { status: 409 });
      if (currentReport.policyVersion !== "roadmap-v1.1") return NextResponse.json({ error: "Revalidate the saved proposal under Roadmap v1.1 before resolving these historical findings." }, { status: 409 });
      const knownFindings = new Map<string, QualityFinding>(currentReport.findings.map((finding: QualityFinding) => [finding.id, finding]));
      const supplied = body.qualityFindingResolutions;
      if (!supplied || typeof supplied !== "object" || Array.isArray(supplied)) {
        return NextResponse.json({ error: "Quality finding resolutions are missing or invalid.", requestId }, { status: 400 });
      }
      const operationId = signature([proposalId, supplied]);
      const completedDecision = (existingState.values.qualityDecisionHistory || []).find((e: { id: string }) => e.id === operationId);
      if (completedDecision) {
        // A retry can repair an audit write that failed after the checkpoint was
        // updated. Both inserts are idempotent and proposal text is not reapplied.
        await persistQualityDecision(proposalId, completedDecision);
        await persistQualityDecision(proposalId, completedDecision, true);
        return NextResponse.json(responseFromSnapshot(existingState));
      }
      const semanticStatus = currentReport.semanticReviewStatus?.status;
      if (!["complete", "needs_human_review"].includes(semanticStatus ?? "") || currentReport.claimReview?.incomplete) return NextResponse.json({ error: "Manager decisions remain locked until semantic review reaches a complete or explicit human-review state." }, { status: 409 });
      const resolutions: Record<string, QualityFindingResolution> = {};
      const allowedActions = new Set<QualityFindingResolutionAction>(QUALITY_RESOLUTION_ACTIONS);
      for (const [findingId, raw] of Object.entries(supplied as Record<string, unknown>)) {
        const finding = knownFindings.get(findingId);
        if (!finding || !raw || typeof raw !== "object") continue;
        if (semanticStatus === "needs_human_review" && finding.code !== "semantic_classification_required") return NextResponse.json({ error: "Resolve the classifier issues first, then revalidate before addressing other findings." }, { status: 409 });
        const candidate = raw as { action?: unknown; note?: unknown; replacementText?: unknown; findingFingerprint?: unknown };
        const action = candidate.action as QualityFindingResolutionAction;
        if (currentReport.policyVersion === "roadmap-v1.1" && candidate.findingFingerprint !== finding.fingerprint) return NextResponse.json({ error: "This finding changed. Reload the current review before applying a decision." }, { status: 409 });
        const note = typeof candidate.replacementText === "string" ? candidate.replacementText : typeof candidate.note === "string" ? candidate.note : "";
        if (note.length > 20000) return NextResponse.json({ error: "Replacement exceeds 20000 characters; no text was changed." }, { status: 422 });
        if (!allowedActions.has(action)) continue;
        if (action === "manager_authorize" && currentReport.policyVersion === "roadmap-v1.1") return NextResponse.json({ error: "A note cannot authorize a material claim. Supply applicable approved evidence or an explicit corrected replacement." }, { status: 422 });
        if (action === "manager_authorize" && (finding.code !== "unsupported_claim" || !note)) continue;
        if (action === "acknowledge_warning" && finding.severity === "blocking") continue;
        if (finding.code === "semantic_review_required" && action !== "unresolved") return NextResponse.json({ error: "Incomplete evaluator progress cannot be resolved as a proposal edit." }, { status: 409 });
        if (finding.code === "semantic_classification_required" && !["unresolved", "revise", "remove_claim"].includes(action)) return NextResponse.json({ error: "A classifier issue must be replaced with final text or removed." }, { status: 409 });
        if (action === "revise") {
          try { assertClientFacingReplacement(note); }
          catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Enter final client-facing replacement text.", requestId }, { status: 422 }); }
        }
        resolutions[findingId] = { action, note, ...(action === "revise" ? { replacementText: note } : {}), findingFingerprint: finding.fingerprint, semanticKey: finding.semanticKey };
      }
      if (!Object.keys(resolutions).length) return NextResponse.json(responseFromSnapshot(existingState));
      const configuredQualityLimit = Number(process.env.QUALITY_MAX_REVALIDATION_CYCLES);
      const qualityLimit = Number.isFinite(configuredQualityLimit) && configuredQualityLimit > 0 ? Math.floor(configuredQualityLimit) : 2;
      let qualityAttempts: Record<string, number>;
      try { const priorAttempts = existingState.values.qualityRevalidationAttempts || {}; const inherited = { ...priorAttempts, __review_cycle__: priorAttempts.__review_cycle__ ?? Math.max(0, ...Object.values(priorAttempts) as number[]) }; qualityAttempts = advanceQualityRevalidationAttempts(inherited, [...(Object.values(resolutions).some(r => ["revise", "remove_claim"].includes(r.action)) ? ["__review_cycle__"] : []), ...Object.entries(resolutions).filter(([, resolution]) => ["revise", "remove_claim"].includes(resolution.action)).map(([findingId, resolution]) => resolution.semanticKey || knownFindings.get(findingId)?.semanticKey || findingId)], qualityLimit); }
      catch (error) { const qualityEscalation = { owner: "proposal_manager" as const, reason: "Correction budget reached. Retained human text requires explicit review and escalation.", issueIds: Object.keys(resolutions), createdAt: new Date().toISOString() }; await graph.updateState(config, { qualityEscalation, managerApproved: false, exportUrl: "" }); return NextResponse.json({ error: error instanceof Error ? error.message : qualityEscalation.reason, qualityEscalation, requestId }, { status: 409 }); }
      const allResolutions = { ...(existingState.values.qualityFindingResolutions || {}), ...resolutions };
      // Persist the human decisions before any regeneration call so an interrupted
      // or failed model invocation always resumes with the same checkpointed intent.
      const sourceProposal = (existingState.values.proposalDraft || existingState.values.finalProposal || {}) as ProposalDraft;
      let proposalDraft: ProposalDraft;
      try { proposalDraft = applyDeterministicQualityResolutions(sourceProposal, currentReport, resolutions); }
      catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid replacement." }, { status: 409 }); }
      const decisionEvent = { id: operationId, before: signature(sourceProposal), after: signature(proposalDraft), decisions: resolutions, createdAt: new Date().toISOString() };
      const history = existingState.values.qualityDecisionHistory || [];
      const qualityReportBeforeRegeneration = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview,
        requirements: existingState.values.normalizedRequirements || [],
        proposal: proposalDraft,
        evidence: Object.values(proposalDraft).flatMap((section) => section.evidence || []),
        requirementSectionOverrides: existingState.values.requirementSectionOverrides || {},
        qualityFindingResolutions: allResolutions,
      });
      await persistQualityReport(proposalId, qualityReportBeforeRegeneration);
      await persistQualityDecision(proposalId, decisionEvent);
      await graph.updateState(config, { proposalDraft, finalProposal: proposalDraft, qualityReport: qualityReportBeforeRegeneration, qualityFindingResolutions: allResolutions, qualityRevalidationAttempts: qualityAttempts, qualityDecisionHistory: [...history, decisionEvent], managerApproved: false, exportUrl: "" });
      await persistQualityDecision(proposalId, decisionEvent, true);
      // Quality revisions are exact client-facing replacements and have already
      // been applied. Only separate section instructions may invoke regeneration.
      const generatedFeedback: Record<string, string> = {};
      const managerFeedback = { ...(body.managerFeedback || {}) } as Record<string, string>;
      for (const [sectionKey, instruction] of Object.entries(generatedFeedback)) {
        managerFeedback[sectionKey] = [managerFeedback[sectionKey], instruction].filter(Boolean).join("\n");
      }
      if (Object.keys(managerFeedback).length) {
        await graph.updateState(config, { managerApproved: false, managerFeedback, workflowStatus: "running", workflowError: null, exportUrl: "" });
        await graph.invoke(null, config);
      } else {
        await graph.updateState(config, { managerApproved: false, exportUrl: "" });
      }
      return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
    }

    if (body.action === "SAVE_QUALITY_RESOLUTIONS") {
      if (!hasExistingState) return NextResponse.json({ error: "Workflow state not found.", requestId }, { status: 404 });
      const currentReport = existingState.values.qualityReport;
      if (!currentReport) return NextResponse.json({ error: "Quality report is not available.", requestId }, { status: 409 });
      const semanticStatus = currentReport.semanticReviewStatus?.status;
      if (currentReport.policyVersion === "roadmap-v1.1" && (!["complete", "needs_human_review"].includes(semanticStatus ?? "") || currentReport.claimReview?.incomplete)) return NextResponse.json({ error: "Manager decisions remain locked until semantic review reaches a complete or explicit human-review state." }, { status: 409 });
      const knownFindings = new Map<string, QualityFinding>(currentReport.findings.map((finding: QualityFinding) => [finding.id, finding]));
      const supplied = body.qualityFindingResolutions;
      if (!supplied || typeof supplied !== "object" || Array.isArray(supplied)) {
        return NextResponse.json({ error: "Quality finding resolutions are missing or invalid.", requestId }, { status: 400 });
      }
      const resolutions: Record<string, QualityFindingResolution> = {};
      const allowedActions = new Set<QualityFindingResolutionAction>(QUALITY_RESOLUTION_ACTIONS);
      for (const [findingId, raw] of Object.entries(supplied as Record<string, unknown>)) {
        const finding = knownFindings.get(findingId);
        if (!finding || !raw || typeof raw !== "object") continue;
        if (semanticStatus === "needs_human_review" && finding.code !== "semantic_classification_required") return NextResponse.json({ error: "Resolve the classifier issues first, then revalidate before addressing other findings." }, { status: 409 });
        const candidate = raw as { action?: unknown; note?: unknown; replacementText?: unknown; findingFingerprint?: unknown };
        const action = candidate.action as QualityFindingResolutionAction;
        if (currentReport.policyVersion === "roadmap-v1.1" && candidate.findingFingerprint !== finding.fingerprint) return NextResponse.json({ error: "This finding changed. Reload the current review before applying a decision." }, { status: 409 });
        const note = typeof candidate.replacementText === "string" ? candidate.replacementText : typeof candidate.note === "string" ? candidate.note : "";
        if (note.length > 20000) return NextResponse.json({ error: "Replacement exceeds 20000 characters; no text was changed." }, { status: 422 });
        if (!allowedActions.has(action)) continue;
        if (finding.code === "semantic_review_required" && action !== "unresolved") return NextResponse.json({ error: "Incomplete evaluator progress cannot be saved as a manager decision." }, { status: 409 });
        if (finding.code === "semantic_classification_required" && !["unresolved", "revise", "remove_claim"].includes(action)) return NextResponse.json({ error: "A classifier issue must be replaced with final text or removed." }, { status: 409 });
        if (action === "manager_authorize" && currentReport.policyVersion === "roadmap-v1.1") return NextResponse.json({ error: "A note cannot authorize a material claim. Supply applicable approved evidence or an explicit corrected replacement." }, { status: 422 });
        if (action === "manager_authorize" && (finding.code !== "unsupported_claim" || !note)) continue;
        if (action === "acknowledge_warning" && finding.severity === "blocking") continue;
        resolutions[findingId] = { action, note, ...(action === "revise" ? { replacementText: note } : {}), findingFingerprint: finding.fingerprint, semanticKey: finding.semanticKey };
      }
      await graph.updateState(config, {
        qualityFindingResolutions: { ...(existingState.values.qualityFindingResolutions || {}), ...resolutions },
        managerApproved: false,
        exportUrl: "",
      });
      return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
    }

    if (body.action === "START") {
      if (hasExistingState && existingState.next?.length) return NextResponse.json(responseFromSnapshot(existingState));
      await graph.invoke({ proposalId, ownerId: user.id, aiProfile: activeProfile.name, initialPrompt: body.initialPrompt, proposalMetadata: proposalMetadata(body.proposalMetadata), commercialDocumentId: body.commercialDocumentId?.trim() || undefined, workflowStatus: "running", workflowError: null }, config);
    } else if (body.action === "SUBMIT_CLARIFICATIONS") {
      if (!hasExistingState) return NextResponse.json({ error: "No active workflow state found to resume.", requestId }, { status: 404 });
      const gapDecisions = body.gapDecisions || {};
      const continuationErrors = validateGapContinuation({
        gaps: existingState.values?.gapAnalysis?.gaps || [],
        selectedGapIds: existingState.values?.clarificationGapIds || [],
        userAnswers: body.userAnswers || {},
        decisions: gapDecisions,
      });
      if (continuationErrors.length) {
        return NextResponse.json({
          error: "Blocking clarification gaps remain unresolved.",
          details: continuationErrors,
          requestId,
        }, { status: 422 });
      }
      await graph.updateState(config, { userAnswers: body.userAnswers || {}, gapDecisions, workflowStatus: "running", workflowError: null });
      await graph.invoke(null, config);
    } else if (body.action === "SUBMIT_MANAGER_REVIEW") {
      if (!hasExistingState) return NextResponse.json({ error: "No active workflow state found to resume.", requestId }, { status: 404 });
      if (body.managerApproved === true) {
        const proposal = (existingState.values.proposalDraft || existingState.values.finalProposal || {}) as ProposalDraft;
        const editorialReview = evaluateEditorialQuality(finalizeProposalDraft(proposal, existingState.values.qualityFindingResolutions));
        if (editorialReview.blocking) return NextResponse.json({
          error: "Finalization blocked by unresolved Release 3 editorial findings.", editorialReview, requestId,
        }, { status: 422 });
        const qualityReport = evaluateProposalQuality({ semanticReview: existingState.values.qualityReport?.claimReview,
          requirements: existingState.values.normalizedRequirements || [], proposal,
          evidence: Object.values(proposal as ProposalDraft).flatMap((section) => section.evidence || []),
          requirementSectionOverrides: existingState.values.requirementSectionOverrides || {},
          qualityFindingResolutions: existingState.values.qualityFindingResolutions || {},
        });
        await persistQualityReport(proposalId, qualityReport);
        await graph.updateState(config, { qualityReport, exportUrl: qualityReport.blocking ? "" : existingState.values.exportUrl || "" });
        if (qualityReport.blocking) return NextResponse.json({
          error: "Finalization blocked by unresolved Release 2 quality findings.", qualityReport, requestId,
        }, { status: 422 });
      }
      await graph.updateState(config, { managerApproved: body.managerApproved, managerFeedback: body.managerFeedback || {}, workflowStatus: "running", workflowError: null });
      await graph.invoke(null, config);
    } else if (body.action === "RETRY") {
      if (!hasExistingState) return NextResponse.json({ error: "No failed workflow state found to retry.", requestId }, { status: 404 });
      const savedError = existingState.values?.workflowError;
      const workflowError = resolveWorkflowError(savedError, existingState.tasks, existingState.createdAt);
      if (!workflowError?.retryable) {
        const failedAttempt = await actionPool.query(
          "SELECT 1 FROM workflow_jobs WHERE proposal_id=$1 AND status='failed' ORDER BY updated_at DESC LIMIT 1",
          [proposalId],
        ).catch((error: { code?: string }) => {
          if (error.code === "42P01") return { rowCount: 0 };
          throw error;
        });
        if (existingState.next?.[0] === "retrieveCompanyKnowledgeNode" || existingState.next?.[0] === "managerReviewGateNode") {
          return NextResponse.json(responseFromSnapshot(existingState));
        }
        // Allow resuming an interrupted automated stage (e.g., direct server
        // restart mid-node or failed background worker) because the advisory
        // lock guarantees no other run is currently executing for this thread.
        const hasInterruptedAutomatedNode = Boolean(existingState.next?.length);
        if (!failedAttempt.rowCount && !hasInterruptedAutomatedNode) {
          return NextResponse.json({ error: "This workflow is not in a retryable failed state.", requestId }, { status: 409 });
        }
        if (!existingState.next?.length) {
          return NextResponse.json({ error: "This workflow is not in a retryable failed state.", requestId }, { status: 409 });
        }
      }
      // A LangGraph task error is already attached to its checkpoint. Resume that
      // exact task; creating an update checkpoint here can skip the failed node.
      if (savedError) await graph.updateState(config, { workflowStatus: "running", workflowError: null });
      await graph.invoke(null, config);
    } else {
      return NextResponse.json({ error: "Invalid action.", requestId }, { status: 400 });
    }
    return NextResponse.json(responseFromSnapshot(await graph.getState(config)));
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    const message = error instanceof Error ? error.message : "Internal Server Error";
    let failedNode: string | null = null;
    if (graph && config) {
      try {
        const snapshot = await graph.getState(config);
        failedNode = snapshot.next?.[0] || null;
        const workflowError: WorkflowErrorState = { message, node: failedNode, requestId, occurredAt: new Date().toISOString(), retryable: true };
        await graph.updateState(config, { workflowStatus: "failed", workflowError });
      } catch (persistenceError) {
        console.error("Workflow error state persistence failed", { requestId, persistenceError });
      }
    }
    console.error("Workflow Route Error", { requestId, failedNode, errorCode: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: message, requestId, workflow: { status: "failed", currentNode: failedNode, canRetry: true } }, { status: 500 });
  }
}

async function executeLockedWorkflowRequest(req: Request) {
  if (alreadyLocked(req)) return handleWorkflowAction(req);
  let body: { proposalId?: unknown; action?: unknown };
  try { body = await req.clone().json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (typeof body.proposalId !== "string" || !body.proposalId.trim() || body.action === "STATUS") return handleWorkflowAction(req);
  let client: import('pg').PoolClient;
  try { client = await actionPool.connect(); }
  catch { return NextResponse.json({error:'Database unavailable. No workflow action was started.'},{status:503}); }
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [body.proposalId.trim()]);
    return await handleWorkflowAction(req);
  } catch {
    return NextResponse.json({error:'Workflow action was interrupted. Check saved progress before retrying.'},{status:503});
  } finally {
    let discard = false;
    try { await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [body.proposalId.trim()]); }
    catch { discard = true; }
    client.release(discard);
  }
}

/** Both direct API and worker adapters must use this executor. */
export async function executeWorkflowRequest(req: Request) {
  return withLogContext({},async()=>{
    const started=Date.now();
    logEvent("info","workflow.invocation.started");
    try {
      const response=await executeLockedWorkflowRequest(req);
      logEvent(response.ok?"info":"warn","workflow.invocation.finished",{durationMs:Date.now()-started,status:response.status});
      return response;
    } catch {
      logEvent("error","workflow.invocation.failed",{durationMs:Date.now()-started,errorCode:"executor_failure"});
      return NextResponse.json({error:"Workflow execution failed. Check saved progress before retrying."},{status:500});
    }
  });
}
