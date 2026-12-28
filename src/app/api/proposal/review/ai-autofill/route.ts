import { NextResponse } from "next/server";
import { z } from "zod";
import { getCompiledGraph } from "@/lib/workflow/graph";
import { createConfiguredChatModel, configuredModelName } from "@/lib/ai/chat-model";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";
import { enforceConfiguredGuardrails } from "@/lib/ai/guardrails";

export const runtime = "nodejs";
export const maxDuration = 180;
const actionSchema = z.enum(["unresolved", "remove_claim", "revise", "convert_to_assumption", "acknowledge_warning"]);
const clarificationSchema = z.object({ answers: z.array(z.object({ question: z.string(), answer: z.string().max(20000) })), gaps: z.array(z.object({ id: z.string(), handling: z.enum(["provide_answer", "proceed_with_assumption", "include_as_risk", "resolve_during_discovery", "ask_client", "no_action"]), resolution: z.string().max(20000) })) });
const managerSchema = z.object({ quality: z.array(z.object({ id: z.string(), action: actionSchema, note: z.string().max(1800) })), mappings: z.array(z.object({ requirementId: z.string(), sectionKey: z.string().nullable(), resolution: z.enum(["addressed", "excluded", "unresolved"]) })) });

function bounded(value: unknown, maximum = 60_000) { const text = JSON.stringify(value ?? {}, null, 2); return text.length <= maximum ? text : `${text.slice(0, maximum)}\n[context truncated]`; }
function usageEstimate(input: string, output: unknown) {
  const inputTokens = Math.ceil(input.length / 4), outputTokens = Math.ceil(JSON.stringify(output).length / 4);
  const estimatedCostUsd = (inputTokens * 0.25 + outputTokens * 2) / 1_000_000;
  const inrRate = Number(process.env.OPENAI_USD_INR_RATE || 87);
  return { inputTokens, outputTokens, estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)), estimatedCostInr: Number((estimatedCostUsd * inrRate).toFixed(2)), inrRate };
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "AI review auto-fill is available only in development." }, { status: 403 });
  try {
    const body = await request.json();
    const profile = runtimeProfile();
    if (!profile.localOnly && body.confirmPaidCall !== true) return NextResponse.json({ error: "Explicit paid-call confirmation is required." }, { status: 400 });
    const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim() : "";
    const kind = body.kind === "manager" ? "manager" : body.kind === "clarification" ? "clarification" : null;
    if (!proposalId || !kind) return NextResponse.json({ error: "A valid proposal and review stage are required." }, { status: 400 });
    await requireProposalAccess(proposalId, "manage");
    const graph = await getCompiledGraph();
    const snapshot = await graph.getState({ configurable: { thread_id: proposalId } });
    const values = snapshot.values;
    if (!values || !Object.keys(values).length) return NextResponse.json({ error: "Workflow state was not found." }, { status: 404 });
    const modelName = configuredModelName("fast");
    const model = createConfiguredChatModel("fast", 0);
    if (kind === "clarification") {
      const prompt = `Fill this proposal clarification form using only the supplied evidence and analysis. Provide concise final answers, not instructions, placeholders, or dummy text. Never invent dates, prices, capabilities, commitments, or client decisions. If unsupported, explicitly defer the item to Discovery. Return every question and gap exactly once.\nQUESTIONS\n${bounded(values.clarificationQuestions)}\nGAPS\n${bounded(values.gapAnalysis)}\nANALYSIS\n${bounded(values.requirementAnalysis)}\nEVIDENCE\n${bounded(values.requirementEvidence)}`;
      if (!profile.localOnly) await enforceConfiguredGuardrails("external_transmission", prompt, { workflowId: proposalId, node: "clarificationReviewAutofill" });
      const result = await model.withStructuredOutput(clarificationSchema, { name: "clarification_review_autofill" }).invoke(prompt);
      await enforceConfiguredGuardrails("output", JSON.stringify(result), { workflowId: proposalId, node: "clarificationReviewAutofill" });
      const questions = new Set((values.clarificationQuestions || []) as string[]), gapIds = new Set(((values.gapAnalysis?.gaps || []) as Array<{ id: string }>).map(gap => gap.id));
      const output = { answers: result.answers.filter(item => questions.has(item.question)), gaps: result.gaps.filter(item => gapIds.has(item.id)) };
      return NextResponse.json({ ...output, usage: profile.localOnly ? { estimatedCostUsd: 0, estimatedCostInr: 0 } : usageEstimate(prompt, output), model: modelName, local: profile.localOnly });
    }
    const report = values.qualityReport;
    const prompt = `Prepare draft Manager Review decisions using only the supplied proposal, quality findings, coverage, and evidence. Notes must contain specific corrective rationale, never dummy text. Never authorize unsupported commitments. For blockers choose remove_claim, revise, or convert_to_assumption. Map only to a section that explicitly addresses the requirement; otherwise leave unresolved. Return every finding and coverage row exactly once.\nPROPOSAL\n${bounded(values.proposalDraft)}\nQUALITY\n${bounded(report)}\nEVIDENCE\n${bounded(values.requirementEvidence)}`;
    if (!profile.localOnly) await enforceConfiguredGuardrails("external_transmission", prompt, { workflowId: proposalId, node: "managerReviewAutofill" });
    const result = await model.withStructuredOutput(managerSchema, { name: "manager_review_autofill" }).invoke(prompt);
    await enforceConfiguredGuardrails("output", JSON.stringify(result), { workflowId: proposalId, node: "managerReviewAutofill" });
    const findings = new Map(((report?.findings || []) as Array<{ id: string; severity: string }>).map(f => [f.id, f])), coverageIds = new Set(((report?.coverage || []) as Array<{ requirementId: string }>).map(r => r.requirementId)), sectionKeys = new Set(Object.keys(values.proposalDraft || {}));
    const output = { quality: result.quality.filter(item => { const finding = findings.get(item.id); return Boolean(finding) && !(finding?.severity === "blocking" && item.action === "acknowledge_warning"); }), mappings: result.mappings.filter(item => coverageIds.has(item.requirementId)).map(item => sectionKeys.has(item.sectionKey || "") ? item : { ...item, sectionKey: null, resolution: "unresolved" as const }) };
    return NextResponse.json({ ...output, usage: profile.localOnly ? { estimatedCostUsd: 0, estimatedCostInr: 0 } : usageEstimate(prompt, output), model: modelName, local: profile.localOnly });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("AI review auto-fill failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "AI review auto-fill failed." }, { status: 500 });
  }
}
