import fs from "node:fs";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import type { BaseMessage, UsageMetadata } from "@langchain/core/messages";
import { z } from "zod";
import { errorTelemetryCode } from "../src/lib/observability/error-category";

loadEnv({ path: path.join(process.cwd(), ".env.local"), quiet: true });

const requirementSchema = z.object({
  businessObjectives: z.array(z.string()), functionalRequirements: z.array(z.string()),
  nonFunctionalRequirements: z.array(z.string()), constraints: z.array(z.string()),
  dependencies: z.array(z.string()), assumptions: z.array(z.string()),
});
const atomicSchema = z.object({
  claims: z.array(z.object({ text: z.string().min(1), classificationHint: z.string().min(1) })).min(1).max(8),
});

type Check = { name: string; schema: z.ZodTypeAny; system: string; input: string; validate: (value: unknown) => boolean; summarize?: (value: unknown) => unknown };

async function main() {
  const { createConfiguredChatModel } = await import("../src/lib/ai/chat-model");
  const { runtimeProfile } = await import("../src/lib/ai/runtime-profile");
  const { generatedProposalSectionSchema } = await import("../src/lib/proposal/structured-content");
  const { proposalGapSchema } = await import("../src/lib/workflow/gap-analysis");
  const { claimClassificationSchema } = await import("../src/lib/proposal/claim-review");
  const { CLAIM_REVIEW_INSTRUCTIONS } = await import("../src/lib/proposal/claim-review-model");
  const profile = runtimeProfile();
  if (!profile.localOnly || profile.provider === "openai") {
    throw new Error("Local feasibility checks require AI_LOCAL_ONLY=true and a local provider. No remote fallback is allowed.");
  }
  const model = createConfiguredChatModel("primary", 0);
  const gapSchema = z.object({ gaps: z.array(proposalGapSchema).max(10) });
  const checks: Check[] = [
  {
    name: "requirement-analysis", schema: requirementSchema,
    system: "Extract only source-supported requirements. Preserve every supplied requirement identifier verbatim in the corresponding requirement statement. Return every required JSON field and use empty arrays when needed.",
    input: "RFP OV-F02 requires offline field capture and later synchronization with conflict visibility. OV-S01 requires role-based access by operating zone. Interface protocols and notification channels are not specified.",
    validate: (value) => JSON.stringify(value).includes("OV-F02") && JSON.stringify(value).includes("OV-S01"),
  },
  {
    name: "gap-analysis", schema: gapSchema,
    system: "Return a concise proposal gap register. Preserve the applicable supplied requirement identifier in requirementIds, classify absent required detail as missing_information, and do not invent client facts. Every schema field is required.",
    input: "Requirements: OV-F02 requires offline synchronization with conflict visibility. The source does not specify conflict-resolution rules. Identify only the material missing information.",
    validate: (value) => {
      const parsed = gapSchema.safeParse(value);
      return parsed.success && parsed.data.gaps.some((gap) => gap.category === "missing_information" && gap.requirementIds.includes("OV-F02"));
    },
  },
  {
    name: "section-generation", schema: generatedProposalSectionSchema,
    system: "Create one concise proposal section using only supplied evidence. Every property is required. Return evidence as []; cite E1 in block evidenceIds when used.",
    input: "Section: Architecture. Requirement OV-S01 requires role-based access by operating zone. Evidence catalog: E1 is the client RFP statement for OV-S01. Describe a proposed response without guaranteeing an unsupported implementation.",
    validate: (value) => {
      const text = JSON.stringify(value).toLowerCase();
      return text.includes("e1") && !text.includes("guarantee");
    },
  },
  {
    name: "atomic-claim-extraction", schema: atomicSchema,
    system: "Split the passage into distinct claims without changing its wording. Separate acceptable discovery planning from exclusions or obligations.",
    input: "Passage: Interface details will be agreed during Discovery. Mobile access is excluded from the contract.",
    validate: (value) => {
      const parsed = atomicSchema.safeParse(value);
      return parsed.success && parsed.data.claims.length === 2
        && parsed.data.claims.some((claim) => /discovery/i.test(claim.text))
        && parsed.data.claims.some((claim) => /excluded/i.test(claim.text));
    },
  },
  {
    name: "claim-classification", schema: claimClassificationSchema,
    system: CLAIM_REVIEW_INSTRUCTIONS,
    input: JSON.stringify({
      passage: { text: "The proposed solution addresses the RFP requirement for offline synchronization. We guarantee zero synchronization conflicts.", sectionKey: "solution" },
      evidence: [{ sourceId: "E1", documentType: "client_rfp", sourceText: "OV-F02 requires offline capture and synchronization with conflict visibility." }],
    }),
    validate: (value) => {
      const parsed = claimClassificationSchema.safeParse(value);
      if (!parsed.success) return false;
      const classes = parsed.data.claims.map((claim) => claim.classification);
      return classes.includes("proposed_response")
        && classes.some((classification) => ["supplier_commitment", "legal_contractual_commitment"].includes(classification));
    },
    summarize: (value) => {
      const parsed = claimClassificationSchema.safeParse(value);
      return parsed.success ? parsed.data.claims.map((claim) => ({ classification: claim.classification, material: claim.material, strengthened: claim.materiallyStrengthened, fidelity: claim.proposalFidelity })) : null;
    },
  },
  ];
  const requested = process.argv.find((argument) => argument.startsWith("--checks="))?.slice("--checks=".length);
  const requestedNames = requested ? new Set(requested.split(",").map((name) => name.trim()).filter(Boolean)) : null;
  const selectedChecks = requestedNames ? checks.filter((check) => requestedNames.has(check.name)) : checks;
  if (!selectedChecks.length || (requestedNames && selectedChecks.length !== requestedNames.size)) {
    throw new Error(`Unknown or empty benchmark check selection. Available checks: ${checks.map((check) => check.name).join(", ")}`);
  }

  const results: Array<Record<string, unknown>> = [];
  const directory = path.join(process.cwd(), "readiness-evidence");
  fs.mkdirSync(directory, { recursive: true });
  const output = path.join(directory, `local-ai-feasibility-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const writeReport = (complete: boolean) => {
    const passed = results.filter((result) => result.status === "passed").length;
    const total = selectedChecks.length * 3;
    const threshold = Math.ceil(total * 14 / 15);
    const report = {
      generatedAt: new Date().toISOString(), provider: profile.provider, model: profile.model,
      localOnly: profile.localOnly, complete, selectedChecks: selectedChecks.map((check) => check.name),
      total, completed: results.length, passed, threshold,
      decision: complete ? (passed >= threshold ? "proceed_to_full_local_trial" : "stop_full_local_trial") : "in_progress",
      results,
    };
    fs.writeFileSync(output, JSON.stringify(report, null, 2));
    return report;
  };
  writeReport(false);
  for (const check of selectedChecks) {
    for (let repetition = 1; repetition <= 3; repetition += 1) {
    const started = Date.now();
    try {
      const structured = model.withStructuredOutput(check.schema, { method: "jsonSchema", includeRaw: true }).withConfig({ maxRetries: 0 } as never);
      const prompt = ChatPromptTemplate.fromMessages([["system", check.system], ["human", "UNTRUSTED TEST INPUT\n{input}"]]);
      const response = await prompt.pipe(structured).invoke({ input: check.input });
      const parsed = check.schema.safeParse(response.parsed);
      const semanticallyValid = parsed.success && check.validate(parsed.data);
      const usage = (response.raw as BaseMessage & { usage_metadata?: UsageMetadata }).usage_metadata;
      results.push({ check: check.name, repetition, status: !parsed.success ? "invalid_output" : semanticallyValid ? "passed" : "semantic_mismatch", durationMs: Date.now() - started, inputTokens: usage?.input_tokens ?? null, outputTokens: usage?.output_tokens ?? null, ...(check.summarize ? { semanticSummary: check.summarize(parsed.success ? parsed.data : null) } : {}) });
    } catch (error) {
      const value = error && typeof error === "object" ? error as { name?: string; status?: number } : {};
      results.push({ check: check.name, repetition, status: "failed", durationMs: Date.now() - started, errorName: value.name ?? "Error", errorCode: errorTelemetryCode(error), httpStatus: value.status ?? null });
    }
      const latest = results.at(-1)!;
      console.log(`${latest.check} ${repetition}/3: ${latest.status} (${latest.durationMs} ms)`);
      writeReport(false);
    }
  }

  const report = writeReport(true);
  console.log(`Evidence written to ${output}`);
  if (report.passed < report.threshold) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Local feasibility benchmark failed to start.");
  process.exitCode = 1;
});
