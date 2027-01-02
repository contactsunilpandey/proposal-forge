import { markAlreadyLocked } from "@/lib/workflow/action-lock";
import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getCompiledGraph } from "@/lib/workflow/graph";
import { pool } from "@/lib/db";
import {
  canonical,
  reviewDraftSchema,
  type ReviewWorkspace,
} from "@/lib/workflow/review-draft";
import { validateGapContinuation } from "@/lib/workflow/gap-analysis";
import { evaluateProposalQuality } from "@/lib/proposal/quality-gate";
import { evaluateEditorialQuality } from "@/lib/proposal/editorial-review";
import type { ProposalDraft } from "@/lib/workflow/state";
import { POST as applyWorkflowAction } from "@/app/api/proposal/workflow/route";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";

function token(values: unknown) {
  return createHash("sha256").update(canonical(values)).digest("hex");
}
export async function executeReviewRequest(request: Request) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: Record<string, any>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid review request." }, { status: 400 });
    }
    body = parsed;
  } catch {
    return NextResponse.json({ error: "Invalid or empty JSON request body." }, { status: 400 });
  }
  if (
    typeof body.proposalId !== "string" ||
    !body.proposalId.trim() ||
    !["clarification", "manager"].includes(String(body.kind)) ||
    !["load", "save", "submit", "continue", "apply"].includes(String(body.action))
  )
    return NextResponse.json(
      { error: "Invalid review request." },
      { status: 400 },
    );
  const kind = body.kind as "clarification" | "manager";
  try { await requireProposalAccess(body.proposalId, "manage"); } catch (error) { return authErrorResponse(error) ?? NextResponse.json({error:"Authorization failed."},{status:500}); }
  // Database advisory lock serializes browser tabs without changing database schema.
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      body.proposalId,
    ]);
    const graph = await getCompiledGraph(),
      config = {
        configurable: { thread_id: body.proposalId },
        recursionLimit: 100,
      };
    const snapshot = await graph.getState(config),
      v = snapshot.values;
    if (!v || !Object.keys(v).length)
      return NextResponse.json(
        { error: "Proposal not found." },
        { status: 404 },
      );
    const basis = token({
      draft: v.proposalDraft,
      questions: v.clarificationQuestions,
      gaps: v.gapAnalysis,
      quality: v.qualityFindingResolutions,
      mappings: v.requirementSectionOverrides,
      editorial: v.editorialResolutions,
      review: v.reviewWorkspace,
      next: snapshot.next,
    });
    const workspace = (v.reviewWorkspace || {}) as ReviewWorkspace;
    const saved = workspace[kind];
    if (body.action === "load")
      return NextResponse.json({
        basis,
        saved: saved
          ? {
              ...saved,
              submittedBasis:
                saved.submittedBasis ===
                token({
                  draft: saved.draft,
                  proposal: v.proposalDraft,
                  quality: v.qualityFindingResolutions,
                  mappings: v.requirementSectionOverrides,
                  editorial: v.editorialResolutions,
                })
                  ? saved.submittedBasis
                  : undefined,
            }
          : undefined,
        workspace,
        completed: !snapshot.next?.length && Boolean(v.exportUrl),
      });
    const expected =
      kind === "clarification"
        ? "retrieveCompanyKnowledgeNode"
        : "managerReviewGateNode";
    if (!snapshot.next?.includes(expected))
      return NextResponse.json(
        {
          error:
            "This review is no longer awaiting input. Reload the proposal.",
        },
        { status: 409 },
      );
    if (body.basis !== basis)
      return NextResponse.json(
        {
          error:
            "This proposal changed since you opened it. Your inputs are retained. Reload the saved review before replacing newer work.",
        },
        { status: 409 },
      );
    if (body.action === "apply") {
      if (
        kind !== "manager" ||
        ![
          "APPLY_QUALITY_RESOLUTIONS", "REVALIDATE_QUALITY",
          "UPDATE_REQUIREMENT_MAPPINGS",
          "RESOLVE_EDITORIAL_FINDING",
        ].includes(body.operation)
      )
        return NextResponse.json(
          { error: "Invalid correction operation." },
          { status: 400 },
        );
      return await applyWorkflowAction(
        markAlreadyLocked(new Request(request.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...body.payload,
            proposalId: body.proposalId,
            action: body.operation,
          }),
        })),
      );
    }
    const rawDraft = body.action === "continue" ? saved?.draft : body.draft;
    // Manager Review does not edit clarification gap decisions; drop malformed
    // legacy gap entries so manager save/revalidate is never blocked by them.
    const sanitizedDraft =
      kind === "manager" && rawDraft && typeof rawDraft === "object" && !Array.isArray(rawDraft)
        ? { ...(rawDraft as Record<string, unknown>), gaps: {} }
        : rawDraft;
    const parsed = reviewDraftSchema.safeParse(sanitizedDraft);
    if (!parsed.success)
      return NextResponse.json(
        {
          error: "Invalid review draft.",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 422 },
      );
    const draft = parsed.data;
    const errors: string[] = [];
    if (body.action !== "save") {
      if (kind === "clarification") {
        for (const q of v.clarificationQuestions || [])
          if (!draft.answers[q]?.trim()) errors.push(q);
        errors.push(
          ...validateGapContinuation({
            gaps: v.gapAnalysis?.gaps || [],
            selectedGapIds: v.clarificationGapIds || [],
            userAnswers: draft.answers,
            decisions: draft.gaps,
          }),
        );
      } else {
        const proposal = (v.proposalDraft ||
          v.finalProposal ||
          {}) as ProposalDraft;
        const quality = evaluateProposalQuality({ semanticReview: v.qualityReport?.claimReview,
          requirements: v.normalizedRequirements || [],
          proposal,
          evidence: Object.values(proposal).flatMap((s) => s.evidence || []),
          requirementSectionOverrides: v.requirementSectionOverrides || {},
          qualityFindingResolutions: v.qualityFindingResolutions || {},
        });
        if (quality.blocking)
          errors.push(
            "Resolve and apply submission blockers and required mappings before submitting.",
          );
        if (evaluateEditorialQuality(proposal).blocking)
          errors.push(
            "Correct blocking editorial conflicts before submitting.",
          );
        if (
          canonical(draft.quality) !==
            canonical(v.qualityFindingResolutions || {}) ||
          canonical(draft.mappings) !==
            canonical(v.requirementSectionOverrides || {})
        )
          errors.push(
            "Apply your pending quality and mapping decisions before submitting.",
          );
        if (Object.values(draft.feedback).some((x) => x.trim()))
          errors.push(
            "Apply section revision instructions before submitting, then clear completed instructions.",
          );
      }
    }
    if (errors.length)
      return NextResponse.json(
        { error: "Some required items still need attention.", details: errors },
        { status: 422 },
      );
    if (body.action === "continue") {
      if (
        !saved?.submittedBasis ||
        saved.submittedBasis !==
          token({
            draft: saved.draft,
            proposal: v.proposalDraft,
            quality: v.qualityFindingResolutions,
            mappings: v.requirementSectionOverrides,
            editorial: v.editorialResolutions,
          })
      )
        return NextResponse.json(
          { error: "Submit the current review before continuing." },
          { status: 409 },
        );
      await graph.updateState(
        config,
        kind === "clarification"
          ? {
              userAnswers: draft.answers,
              gapDecisions: draft.gaps,
              workflowStatus: "running",
              workflowError: null,
            }
          : {
              managerApproved: true,
              managerFeedback: {},
              workflowStatus: "running",
              workflowError: null,
            },
      );
      await graph.invoke(null, config);
      return NextResponse.json({ success: true });
    }
    const updated = {
      draft,
      savedAt: new Date().toISOString(),
      totals: saved?.totals || {
        priority: v.clarificationQuestions?.length || 0,
        gaps: (v.gapAnalysis?.gaps || []).filter(
          (g: { id: string }) => !v.clarificationGapIds?.includes(g.id),
        ).length,
        quality: Math.max(
          v.qualityReport?.summary.blocking || 0,
          (v.qualityReport?.summary.blocking || 0) + Object.values(v.qualityFindingResolutions || {}).filter((decision: unknown) => {
            const action = decision && typeof decision === "object" && "action" in decision ? String((decision as { action: unknown }).action) : "unresolved";
            return !["unresolved", "acknowledge_warning"].includes(action);
          }).length,
        ),
        editorial: v.editorialReview?.findings.length || 0,
      },
      ...(body.action === "submit"
        ? {
            submittedBasis: token({
              draft,
              proposal: v.proposalDraft,
              quality: v.qualityFindingResolutions,
              mappings: v.requirementSectionOverrides,
              editorial: v.editorialResolutions,
            }),
          }
        : {}),
    };
    await graph.updateState(config, {
      reviewWorkspace: { ...workspace, [kind]: updated },
    });
    return NextResponse.json({ success: true, saved: updated });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Review operation failed. Your inputs are retained.",
      },
      { status: 500 },
    );
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
      body.proposalId,
    ]);
    client.release();
  }
}
