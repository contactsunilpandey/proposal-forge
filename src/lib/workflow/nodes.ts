import { introducesRisk } from "@/lib/proposal/claim-convergence";
import { completeClaimReview, reviewClaims } from "@/lib/proposal/claim-review";
import { createClaimReviewer } from "@/lib/proposal/claim-review-model";
// src/lib/workflow/nodes.ts
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { z } from "zod";
import { ProposalDraft, WorkflowState } from "./state";
// import { vectorStore } from "@/lib/vectorStoreLang";
import { createConfiguredChatModel, configuredModelName } from "@/lib/ai/chat-model";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { prompts, systemPrompt } from "./prompt-config";
import { normalizeAndRankGaps, proposalGapSchema, selectPriorityClarifications } from "./gap-analysis";
import { Pool } from "pg";
import {
  retrieveDocuments,
  retrieveDynamicCoverage,
} from "@/lib/retrieval/retriever";
import {
  buildRagContext,
} from "@/lib/retrieval/context-builder";
import { retrieveCommercialCosting } from "@/lib/costing/commercial-costing.repository";
import {
  costingToCommercialBlock,
  generatedProposalSectionSchema,
  materializeAuthoritativeEvidence,
  normalizeAndValidateSection,
} from "@/lib/proposal/structured-content";
import { buildDecisionEvidenceContext, buildEvidenceContext, recoverEvaluationEvidence } from "@/lib/proposal/evidence";
import { buildProposalSectionPlan, createDraftFromPlan, findSectionDefinition } from "@/lib/proposal/section-plan";
import { finalizeProposalDraft } from "@/lib/proposal/proposal-quality";
import { evaluateProposalQuality, normalizeRequirements } from "@/lib/proposal/quality-gate";
import { persistQualityReport, persistRequirementCatalog } from "@/lib/proposal/quality-repository";
import { invokeInstrumentedStructured } from "@/lib/observability/instrumented-structured-output";
import { evaluateEditorialQuality } from "@/lib/proposal/editorial-review";
import { assertClientFacingReplacement } from "@/lib/proposal/editorial-resolution";
import { buildLocalSectionPrompt } from "@/lib/ai/local-prompt-budget";
import { errorCategory } from "@/lib/observability/error-category";
// 1. Initialize Connection Pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
});


function readPositiveInteger(name: string, fallback: number): number {
  const rawValue = process.env[name];
  if (!rawValue) return fallback;

  const parsedValue = Number.parseInt(rawValue, 10);
  return Number.isFinite(parsedValue) && parsedValue > 0
    ? parsedValue
    : fallback;
}

const MODEL_NAME = configuredModelName("primary");
const FAST_MODEL_NAME = configuredModelName("fast");
export const model = createConfiguredChatModel("primary");
export const fastModel = createConfiguredChatModel("fast", 0);
const SMALL_LOCAL_MODEL = runtimeProfile().promptProfile === "small-local";
const LOCAL_CONTEXT_TOKENS = readPositiveInteger("LOCAL_AI_CONTEXT_TOKENS", 8192);
const LOCAL_SECTION_INPUT_CHARACTERS = readPositiveInteger("LOCAL_AI_SECTION_INPUT_CHARACTERS", 12000);
const LOCAL_CONTEXT_SCALE = Math.min(2, Math.max(0.5, LOCAL_CONTEXT_TOKENS / 8192));
const promptCharacters = (localLimit:number,remoteLimit:number) => SMALL_LOCAL_MODEL ? Math.round(localLimit * LOCAL_CONTEXT_SCALE) : remoteLimit;

function truncateText(
  value: string,
  maxCharacters: number
): string {
  if (value.length <= maxCharacters) {
    return value;
  }

  return `${value.slice(0, maxCharacters)}\n[Context truncated to remain within the model context budget.]`;
}

function safeJson(
  value: unknown,
  maxCharacters: number
): string {
  return truncateText(
    JSON.stringify(value ?? {}, null, 2),
    maxCharacters
  );
}

function proposalForReview(
  proposal: ProposalDraft
): string {
  const compactProposal = Object.fromEntries(
    Object.entries(proposal).map(([key, section]) => [
      key,
      {
        title: section.title,
        content: truncateText(section.content ?? JSON.stringify(section.blocks ?? []), promptCharacters(1200,2500)),
      },
    ])
  );

  return safeJson(compactProposal, promptCharacters(9000,18000));
}

function getSectionInstructions(sectionKey: string): string {
  const definition = findSectionDefinition(sectionKey);
  if (!definition) throw new Error(`Unknown proposal section: ${sectionKey}`);
  return prompts[definition.instructionKey];
}

// export async function generateTitleNode(state: WorkflowState) {
//   try {
//     const titleSchema = z.object({
//       title: z
//         .string()
//         .describe("A concise 3 to 6 word title summarizing the proposal request"),
//     });

//     const firstMessage = truncateText(
//       state.initialPrompt || "",
//       500
//     );

//     if (!firstMessage) {
//       return { title: "Untitled Proposal" };
//     }

//     const structuredModel = fastModel.withStructuredOutput(titleSchema, {
//       name: "generate_proposal_title",
//       method: "jsonSchema",
//     });

//     const prompt = ChatPromptTemplate.fromMessages([
//       ["human", prompts.generateTitleNode],
//     ]);

//     const chain = prompt.pipe(structuredModel);

//     const result = await chain.invoke({ firstMessage });

//     const threadTitle = result.title || "New Business Proposal";

//     const query = `
//       INSERT INTO threads (id, title, metadata)
//       VALUES ($1, $2, $3)
//       ON CONFLICT (id) DO UPDATE 
//       SET title = EXCLUDED.title,
//           metadata = threads.metadata || EXCLUDED.metadata;
//     `;

//     await pool.query(query, [
//       state.proposalId,
//       threadTitle,
//       JSON.stringify({ createdAt: new Date().toISOString() }),
//     ]);

//     return { title: threadTitle };
//   } catch (error) {
//     console.error("Error in generateTitleNode:", error);
//     return { title: "New Proposal Thread" };
//   }
// }

export async function generateTitleNode(
  state: WorkflowState
) {
  try {
    const requestSchema = z.object({
      title: z
        .string()
        .describe(
          prompts.schemaTitleDescription
        ),

      requestSummary: z
        .string()
        .describe(
          prompts.schemaRequestSummaryDescription
        ),

      searchQuery: z
        .string()
        .describe(
          prompts.schemaSearchQueryDescription
        ),
    });

    const firstMessage =
      state.initialPrompt?.trim() || "";

    if (!firstMessage) {
      return {
        title: "Untitled Proposal",
        requestSummary: "",
        searchQuery:
          "business objectives functional requirements constraints",
      };
    }

    const structuredModel =
      fastModel.withStructuredOutput(
        requestSchema,
        {
          name: "proposal_request_analysis",
          method: "jsonSchema",
          includeRaw: true,
        }
      );

    const prompt =
      ChatPromptTemplate.fromMessages([
        [
          "human",
          prompts.generateTitleNode,
        ],
      ]);

    const result = await invokeInstrumentedStructured(prompt.pipe(structuredModel), {
        /*
         * Send the complete prompt. Do not truncate it.
         */
        firstMessage,
      }, { workflowId: state.proposalId, node: "generateTitleNode", model: FAST_MODEL_NAME });

    const threadTitle =
      result.title ||
      "New Business Proposal";

    await pool.query(
      `
      INSERT INTO threads (
        id,
        title,
        metadata,
        owner_id,
        ai_profile
      )
      VALUES (
        $1,
        $2,
        $3::jsonb,
        $4,
        $5
      )
      ON CONFLICT (id)
      DO UPDATE SET
        title = EXCLUDED.title,
        metadata =
          COALESCE(
            threads.metadata,
            '{}'::jsonb
          ) ||
          EXCLUDED.metadata
      `,
      [
        state.proposalId,
        threadTitle,
        JSON.stringify({
          createdAt:
            new Date().toISOString(),
          requestSummary:
            result.requestSummary,
          searchQuery:
            result.searchQuery,
        }),
        state.ownerId,
        state.aiProfile,
      ]
    );

    return {
      title: threadTitle,
      requestSummary:
        result.requestSummary,
      searchQuery:
        result.searchQuery,
    };
  } catch (error) {
    console.error(
      "Error in generateTitleNode:",
      error
    );

    return {
      title: "New Proposal Thread",
      requestSummary:
        state.initialPrompt || "",
      searchQuery:
        "business objectives functional requirements constraints",
    };
  }
}

// STAGE 2: Requirement Analysis (deterministic retrieval query + RAG)
export async function requirementAnalysisNode(state: WorkflowState) {
  console.log("--> Starting requirementAnalysisNode");

  // Reuse the request-analysis query instead of spending another model call.
  // const searchQuery = state.initialPrompt
  //   ? truncateText(
  //       state.initialPrompt.replace(/\s+/g, " ").trim(),
  //       500
  //     )
  //   : "business objectives functional requirements constraints";

  const searchQuery =
    state.searchQuery?.trim() ||
    state.requestSummary?.trim() ||
    state.initialPrompt?.trim() ||
    "business objectives functional requirements constraints";

  console.log("Requirement retrieval query:", {
    searchQuery,
    generatedBy:
      state.searchQuery
        ? "generateTitleNode"
        : "fallback",
  });

  console.log("searchQuery:", searchQuery);

  // ---------------------------------------------------------
  // 1. Semantic retrieval
  // ---------------------------------------------------------

  const semanticChunks = await retrieveDocuments(
    searchQuery,
    {
      proposalId: state.proposalId,
      ownerId: state.ownerId,
      k: 5,
    }
  );


  // ---------------------------------------------------------
  // 2. Mandatory RFP coverage retrieval
  // ---------------------------------------------------------

  const coverage = await retrieveDynamicCoverage({
    proposalId: state.proposalId,
    ownerId: state.ownerId,
    docType: "client_rfp",
  });
  const coverageChunks = coverage.documents;


  // ---------------------------------------------------------
  // 3. Merge + deduplicate
  // ---------------------------------------------------------

  const documentsByChunkId = new Map<string, typeof semanticChunks[number]>();

  for (const document of [
    ...semanticChunks,
    ...coverageChunks,
  ]) {
    const chunkId = document.metadata?.chunkId;

    // const key =
    //   typeof chunkId === "string"
    //     ? chunkId
    //     : `${document.metadata?.documentId ?? ""}:${document.metadata?.chunkIndex ?? ""}`;

    const key = [
      document.metadata?.documentId ?? "",
      chunkId ?? "",
      document.metadata?.chunkIndex ?? "",
    ].join(":");

    if (!documentsByChunkId.has(key)) {
      documentsByChunkId.set(key, document);
    }
  }

  const relevantChunks = Array.from(
    documentsByChunkId.values()
  ).sort((a, b) => {
    const aIndex =
      typeof a.metadata?.chunkIndex === "number"
        ? a.metadata.chunkIndex
        : Number.MAX_SAFE_INTEGER;

    const bIndex =
      typeof b.metadata?.chunkIndex === "number"
        ? b.metadata.chunkIndex
        : Number.MAX_SAFE_INTEGER;

    return aIndex - bIndex;
  });


  // ---------------------------------------------------------
  // 4. Build LLM context
  // ---------------------------------------------------------

  // const contextText = relevantChunks
  //   .map((c) => c.pageContent)
  //   .join("\n\n");
  const contextText = buildRagContext(
    relevantChunks,
    {
      maxCharacters: promptCharacters(14000,22000),
    }
  );


  console.log("Requirement retrieval:", {
    semanticChunks: semanticChunks.length,
    coverageChunks: coverageChunks.length,
    uniqueChunks: relevantChunks.length,
    contextCharacters: contextText.length,
  });

  const schema = z.object({
    businessObjectives: z.array(z.string()),
    functionalRequirements: z.array(z.string()),
    nonFunctionalRequirements: z.array(z.string()),
    constraints: z.array(z.string()),
    dependencies: z.array(z.string()),
    assumptions: z.array(z.string()),
  });

  const structuredModel = model.withStructuredOutput(schema, {
    method: "jsonSchema",
    includeRaw: true,
  });

  const prompt = ChatPromptTemplate.fromMessages([
    ["system", systemPrompt(prompts.requirementAnalysisNodeSystem)],
    ["human", prompts.requirementAnalysisNodeUser],
  ]);

  const chain = prompt.pipe(structuredModel);

  const analysis = await invokeInstrumentedStructured(chain, { context: contextText }, { workflowId: state.proposalId, node: "requirementAnalysisNode", model: MODEL_NAME });

  const requirementEvidence = buildEvidenceContext(relevantChunks, promptCharacters(14000,22000));
  const normalizedRequirements = normalizeRequirements(analysis, requirementEvidence.references);
  await persistRequirementCatalog({ proposalId: state.proposalId, requirements: normalizedRequirements, evidence: requirementEvidence.references });
  console.log("<-- Finished requirementAnalysisNode");
  return {
    requirementAnalysis: analysis,
    normalizedRequirements,
    requirementEvidence,
    coverageSectionTitles: coverage.sectionTitles,
  };
}

// STAGE 3: Gap Analysis (LLM)
export async function gapAnalysisNode(state: WorkflowState) {
  console.log("--> Starting gapAnalysisNode");

  const schema = z.object({ gaps: z.array(proposalGapSchema).max(100) });

  const structuredModel = model.withStructuredOutput(schema, {
    method: "jsonSchema",
    includeRaw: true,
  });

  const prompt = ChatPromptTemplate.fromMessages([
    ["system", systemPrompt(prompts.gapAnalysisNodeSystem)],
    ["human", prompts.gapAnalysisNodeUser],
  ]);

  const chain = prompt.pipe(structuredModel);

  const result = await invokeInstrumentedStructured(chain, {
    requirements: safeJson(state.requirementAnalysis, promptCharacters(6500,10000)),
  }, { workflowId: state.proposalId, node: "gapAnalysisNode", model: MODEL_NAME });

  const gapAnalysis = { gaps: normalizeAndRankGaps(result.gaps) };


  console.log("<-- Finished gapAnalysisNode");
  return { gapAnalysis };
}

// STAGE 4: Retrieve Similar Proposals (deterministic query + RAG)
export async function retrieveSimilarProposalsNode(state: WorkflowState) {
  console.log("--> Starting retrieveSimilarProposalsNode");

  try {
    // Construct search query directly from state to save latency & rate limits
    const objectives = state.requirementAnalysis?.businessObjectives
      ?.slice(0, 3)
      .join(" ") || "";
    const functionals = state.requirementAnalysis?.functionalRequirements
      ?.slice(0, 3)
      .join(" ") || "";
    const query = truncateText(
      `${objectives} ${functionals}`.trim() ||
      "enterprise solution business proposal",
      500
    );

    const similarProposals = await retrieveDocuments(
      query,
      {
        docType: "historical_proposal",
        ownerId: state.ownerId,
        k: 3,
      }
    );

    console.log("<-- Finished retrieveSimilarProposalsNode");
    return {
      similarProposals: (similarProposals || []).map((p) => ({
        id: p.metadata?.id ?? crypto.randomUUID(),
        title: p.metadata?.title ?? "Historical Proposal",
        summary: p.pageContent ?? "",
      })),
    };
  } catch (error) {
    console.error("Error in retrieveSimilarProposalsNode:", error);
    return { similarProposals: [] };
  }
}

// STAGE 5: deterministic selection from the complete classified gap register.
export function clarificationQuestionsNode(state: WorkflowState) {

  console.log("--> Starting clarificationQuestionsNode");

  const selected = selectPriorityClarifications(state.gapAnalysis?.gaps || [], 5);
  console.log("<-- Finished clarificationQuestionsNode", selected);
  return selected;
}

// STAGE 6A: Retrieve Company Knowledge (deterministic query + RAG)
export async function retrieveCompanyKnowledgeNode(state: WorkflowState) {
  console.log("--> Starting retrieveCompanyKnowledgeNode");

  const objectives =
    state.requirementAnalysis?.businessObjectives
      ?.slice(0, 3)
      .join(" ") || "";
  const functionalNeeds =
    state.requirementAnalysis?.functionalRequirements
      ?.slice(0, 3)
      .join(" ") || "";
  const clarificationAnswers = Object.values(
    state.userAnswers || {}
  )
    .slice(0, 3)
    .join(" ");
  const searchQuery = truncateText(
    `${objectives} ${functionalNeeds} ${clarificationAnswers}`.trim() ||
    "company capabilities delivery experience governance security compliance",
    700
  );

  const companyKnowledge = await retrieveDocuments(
    searchQuery,
    {
      docType: "knowledge_base",
      ownerId: state.ownerId,
      k: 5,
    }
  );

  console.log("Company knowledge retrieved:", {
    count: companyKnowledge.length,
  });


  return {
    companyKnowledge,
  };
}

export async function retrieveCostingNode(state: WorkflowState) {
  console.log("--> Starting retrieveCostingNode");

  const costing = await retrieveCommercialCosting({
    proposalId: state.proposalId,
    commercialDocumentId: state.commercialDocumentId,
    ownerId: state.ownerId,
  });

  if (costing.status === "not_found") {
    console.warn("No commercial workbook was linked to this proposal.");
  } else {
    console.log(
      `Retrieved ${costing.tables.length} costing table(s) from ${costing.sourceFileName}.`
    );
  }

  console.log("<-- Finished retrieveCostingNode");
  return { costing };
}

// // STAGE 7A: AI Consistency Review (LLM)
// export async function aiReviewNode(state: WorkflowState) {
//   const schema = z.object({
//     isConsistent: z.boolean(),
//     score: z.number().min(0).max(100),
//     feedback: z.array(z.string()),
//     flaggedSections: z.array(z.string()),
//   });

//   const structuredModel = model.withStructuredOutput(schema, {
//     method: "jsonMode",
//   });

//   const prompt = ChatPromptTemplate.fromMessages([
//     ["system", prompts.aiReviewNodeSystem],
//     ["human", prompts.aiReviewNodeUser]
//   ]);

//   const chain = prompt.pipe(structuredModel);
//   const review = await chain.invoke({
//     draft: JSON.stringify(state.finalProposal),
//   });

//   return { aiReview: review };
// }

// STAGE 7A: AI Consistency Review (LLM)
export async function aiReviewNode(state: WorkflowState) {
  console.log("--> Starting aiReviewNode");

  const schema = z.object({
    isConsistent: z.boolean(),
    summary: z.string().min(1).max(800),
    scoreBreakdown: z.object({
      requirementCoverage: z.number().min(0).max(20),
      evidenceGrounding: z.number().min(0).max(20),
      internalConsistency: z.number().min(0).max(20),
      scopeAndDelivery: z.number().min(0).max(20),
      commercialIntegrity: z.number().min(0).max(20),
    }),
    feedback: z.array(z.string()),
    flaggedSections: z.array(z.string()),
  });

  const structuredModel = model.withStructuredOutput(schema, {
    method: "jsonSchema",
    includeRaw: true,
  });

  const prompt = ChatPromptTemplate.fromMessages([
    ["system", systemPrompt(prompts.aiReviewNodeSystem)],
    ["human", prompts.aiReviewNodeUser],
  ]);

  const chain = prompt.pipe(structuredModel);

  const rawReview = await invokeInstrumentedStructured(chain, {
    draft: proposalForReview(state.proposalDraft),
    requirements: safeJson(
      state.requirementAnalysis,
      4000
    ),
  }, { workflowId: state.proposalId, node: "aiReviewNode", model: MODEL_NAME });
  const score = Object.values(rawReview.scoreBreakdown).reduce((total, value) => total + value, 0);
  const review = { ...rawReview, score };
  const claimReviewer = createClaimReviewer(fastModel, state.proposalId, FAST_MODEL_NAME);
  const evaluationEvidence = recoverEvaluationEvidence(Object.values(state.proposalDraft).flatMap(s => s.evidence ?? []), state.requirementEvidence, state.userAnswers);
  const recoveredById = new Map(evaluationEvidence.map(item => [item.sourceId, item]));
  const reviewedDraft = Object.fromEntries(Object.entries(state.proposalDraft).map(([key, section]) => [key, { ...section, evidence: (section.evidence ?? []).map(item => recoveredById.get(item.sourceId) ?? item) }])) as ProposalDraft;
  const semanticRun = await completeClaimReview(state.proposalDraft, evaluationEvidence, claimReviewer, state.qualityReport?.claimReview, { callsPerRound: 32, maximumRounds: 8 });
  const semanticReview = semanticRun.review;
  const qualityReport = evaluateProposalQuality({
    semanticReview,
    requirements: state.normalizedRequirements || [],
    proposal: state.proposalDraft,
    evidence: evaluationEvidence,
    requirementSectionOverrides: state.requirementSectionOverrides || {},
    qualityFindingResolutions: state.qualityFindingResolutions || {},
  });
  if (qualityReport.semanticReviewStatus) {
    qualityReport.semanticReviewStatus.status = semanticRun.status;
    qualityReport.semanticReviewStatus.rounds = semanticRun.rounds;
    qualityReport.semanticReviewStatus.message = semanticRun.status === "complete"
      ? "Semantic review is complete and manager findings are stable."
      : semanticRun.status === "needs_human_review"
        ? "Persistent classification uncertainty is published as explicit classifier issues; all other findings are stable."
        : `Semantic review stopped after ${semanticRun.rounds} bounded rounds. Evaluator recovery is required before manager findings can be published.`;
  }
  const spending = claimReviewer.diagnostics();
  if (spending.stopped && qualityReport.semanticReviewStatus) qualityReport.semanticReviewStatus.message = `Semantic review stopped at its $${spending.limitUsd} application spending limit. Do not retry without reviewing the budget. Reserved estimate: $${spending.reservedUsd.toFixed(4)} across ${spending.requests} requests.`;
  await persistQualityReport(state.proposalId, qualityReport);
  const editorialReview = evaluateEditorialQuality(state.proposalDraft);

  console.log("<-- Finished aiReviewNode");

  return {
    aiReview: review,
    proposalDraft: reviewedDraft,
    qualityReport,
    editorialReview,
  };
}

const regenerationSchema = z.object({
  Section: z.string(),
  RevisedContent: z.string(),
});

// STAGE 7B: Regenerate Changed Sections (LLM + Optional Context Query)
export async function regenerateSectionsNode(state: WorkflowState) {
  const currentProposal = { ...state.proposalDraft };
  const feedback = state.managerFeedback || {};

  for (const [feedbackTarget, instruction] of Object.entries(feedback)) {
    const blockMatch = feedbackTarget.match(/^(.+)\.blocks\[(\d+)]$/);
    const contentMatch = feedbackTarget.match(/^(.+)\.content$/);
    const sectionKey = blockMatch?.[1] ?? contentMatch?.[1] ?? feedbackTarget;
    if (sectionKey in currentProposal) {
      const typedSectionKey =
        sectionKey as keyof ProposalDraft;
      const targetSection =
        currentProposal[typedSectionKey];
      if (targetSection.authoritativeText) throw new Error("Authoritative manager text requires an explicit human edit; regeneration is disabled for this section.");
      const targetBlockIndex = blockMatch ? Number(blockMatch[2]) : null;
      const targetMaterial = targetBlockIndex !== null
        ? targetSection.blocks?.[targetBlockIndex]
        : contentMatch ? targetSection.content : undefined;

      // Retrieve additional context if the feedback requests specific external information
      let supplementaryContext = "";
      try {

        const kbDocs = await retrieveDocuments(
          truncateText(String(instruction), 500),
          {
            docType: "knowledge_base",
            ownerId: state.ownerId,
            k: 2,
          }
        );

        supplementaryContext = truncateText(
          kbDocs
            .map((doc) => doc.pageContent)
            .join("\n\n"),
          4000
        );

      } catch (e) {
        console.warn("Optional KB search skipped during regeneration:", e);
      }

      const prompt = ChatPromptTemplate.fromMessages([
        ["system", systemPrompt(prompts.regenerateSectionsNodeSystem)],
        ["human", prompts.regenerateSectionsNodeUser],
      ]);
      const structuredModel = model.withStructuredOutput(regenerationSchema, {
        method: "jsonSchema",
        includeRaw: true,
      });

      const response = await invokeInstrumentedStructured(prompt.pipe(structuredModel), {
        sectionName: targetSection.title,
        content: truncateText(targetMaterial === undefined
          ? (targetSection.content ?? JSON.stringify(targetSection.blocks ?? []))
          : (typeof targetMaterial === "string" ? targetMaterial : JSON.stringify(targetMaterial)), 8000),
        instruction: truncateText(String(instruction), 1500),
        context: supplementaryContext,
      }, { workflowId: state.proposalId, node: "regenerateSectionsNode", section: sectionKey, model: MODEL_NAME });
      assertClientFacingReplacement(response.RevisedContent);

      const carriedRequirementIds = [...new Set((targetSection.blocks ?? []).flatMap((block) => {
        if ("requirementIds" in block) return block.requirementIds;
        if (block.type === "requirements") return block.items.map((item) => item.id);
        return [];
      }))];
      const carriedEvidenceIds = [...new Set((targetSection.blocks ?? []).flatMap((block) => {
        if ("evidenceIds" in block) return block.evidenceIds;
        if ("items" in block && Array.isArray(block.items)) return block.items.flatMap((item) => "evidenceIds" in item ? item.evidenceIds : []);
        return [];
      }))];

      // (currentProposal as any)[sectionKey] = {
      //   ...targetSection,
      //   content: response.content,
      // };
      if (targetBlockIndex !== null && targetSection.blocks?.[targetBlockIndex]) {
        const original = targetSection.blocks[targetBlockIndex];
        const requirementIds = "requirementIds" in original ? original.requirementIds : carriedRequirementIds;
        const evidenceIds = "evidenceIds" in original ? original.evidenceIds : carriedEvidenceIds;
        const blocks = [...targetSection.blocks];
        blocks[targetBlockIndex] = { type: "paragraph", text: response.RevisedContent, requirementIds, evidenceIds };
        currentProposal[typedSectionKey] = { ...targetSection, blocks };
      } else if (contentMatch) {
        currentProposal[typedSectionKey] = { ...targetSection, content: response.RevisedContent };
      } else {
        currentProposal[typedSectionKey] = {
          ...targetSection,
          content: undefined,
          blocks: [{ type: "paragraph", text: response.RevisedContent, requirementIds: carriedRequirementIds, evidenceIds: carriedEvidenceIds }],
          evidence: targetSection.evidence ?? [],
        };
      }
    }
  }

  const candidateEvidence = Object.values(currentProposal).flatMap(section => section.evidence ?? []);
  const candidateReview = await reviewClaims(currentProposal, candidateEvidence, createClaimReviewer(fastModel, state.proposalId, FAST_MODEL_NAME), state.qualityReport?.claimReview);
  const candidateQuality = evaluateProposalQuality({ requirements: state.normalizedRequirements || [], proposal: currentProposal, evidence: candidateEvidence, semanticReview: candidateReview, requirementSectionOverrides: state.requirementSectionOverrides || {} });
  const previousQuality = state.qualityReport ?? evaluateProposalQuality({ requirements: state.normalizedRequirements || [], proposal: state.proposalDraft, evidence: Object.values(state.proposalDraft).flatMap(section => section.evidence ?? []) });
  if (introducesRisk(previousQuality, candidateQuality)) {
    return { proposalDraft: state.proposalDraft, finalProposal: state.finalProposal || state.proposalDraft, managerFeedback: {}, managerApproved: false, exportUrl: "", qualityEscalation: { owner: "proposal_manager" as const, reason: "The automated revision introduced new or unverified risk. The previous proposal was retained for explicit human review.", issueIds: candidateQuality.findings.filter(f => f.severity === "blocking").map(f => f.semanticKey ?? f.id), createdAt: new Date().toISOString() } };
  }

  return {
    proposalDraft: currentProposal,
    finalProposal: currentProposal,
    qualityReport: candidateQuality,
    managerFeedback: {},
  };
}

// STAGE 7C: Final Doc Export
export async function exportDocumentNode(state: WorkflowState) {
  const proposal = finalizeProposalDraft(state.finalProposal || state.proposalDraft, state.qualityFindingResolutions);
  const editorialReview = evaluateEditorialQuality(proposal);
  const qualityReport = evaluateProposalQuality({
    semanticReview: state.qualityReport?.claimReview,
    requirements: state.normalizedRequirements || [],
    proposal,
    evidence: Object.values(proposal).flatMap((section) => section.evidence ?? []),
    requirementSectionOverrides: state.requirementSectionOverrides || {},
    qualityFindingResolutions: state.qualityFindingResolutions || {},
  });
  await persistQualityReport(state.proposalId, qualityReport);
  if (qualityReport.blocking || editorialReview.blocking) return { finalProposal: proposal, qualityReport, editorialReview, exportUrl: "" };
  return { finalProposal: proposal, qualityReport, editorialReview, exportUrl: `/api/proposal/${state.proposalId}/export?mode=final` };
}


//=====Phase 2

export function initializeProposalDraftNode(state: WorkflowState) {
  const plan = buildProposalSectionPlan({
    initialPrompt: state.initialPrompt,
    requirementAnalysis: state.requirementAnalysis,
    hasCommercials: state.costing?.status === "available",
  });
  const proposalDraft = createDraftFromPlan(plan);

  return {
    proposalDraft,
    currentSection: null,
    sectionsToGenerate: plan.map((section) => section.key),
  };
}

export function getNextProposalSectionNode(
  state: WorkflowState
) {
  const remaining = [
    ...(state.sectionsToGenerate || []),
  ];

  if (remaining.length === 0) {
    return {
      currentSection: null,
      proposalDraft: finalizeProposalDraft(state.proposalDraft, state.qualityFindingResolutions),
    };
  }

  const nextSection = remaining.shift()!;

  return {
    currentSection: nextSection,
    sectionsToGenerate: remaining,
  };
}



export async function generateProposalSectionNode(
  state: WorkflowState
) {
  const sectionKey = state.currentSection;

  if (!sectionKey) {
    throw new Error(
      "currentSection is not set"
    );
  }

  if (sectionKey === "pricing") {
    const pricing = state.costing?.status === "available"
      ? costingToCommercialBlock(state.costing.sourceFileName, state.costing.tables)
      : {
          type: "commercial" as const,
          sourceFileName: null,
          tables: [],
          pendingReason: "Pricing is pending because no commercial workbook is linked to this proposal.",
        };

    return {
      proposalDraft: {
        ...state.proposalDraft,
        pricing: { title: state.proposalDraft.pricing?.title ?? "Commercial Proposal", blocks: [pricing], evidence: [] },
      },
    };
  }

  console.log(
    `========== Generating ${sectionKey} ==========`
  );

  const sectionSchema = generatedProposalSectionSchema;

  const structuredModel =
    model.withStructuredOutput(sectionSchema, {
      name: "generate_proposal_section",
      method: "jsonSchema",
      includeRaw: true,
    });

  const sectionInstructions = getSectionInstructions(sectionKey);

  const prompt = ChatPromptTemplate.fromMessages([
    ["system", systemPrompt(prompts.generateProposalSectionNodeSystem)],
    ["human", prompts.generateProposalSectionNodeUser],
  ]);

  const companyDocuments = (state.companyKnowledge || []).filter(
    (item): item is import("@langchain/core/documents").Document =>
      Boolean(item && typeof item === "object" && "pageContent" in item)
  );
  const historicalDocuments = (state.similarProposals || []).map((item) => ({
    pageContent: String(item.summary ?? ""),
    metadata: { fileName: item.title, docType: "historical_proposal" },
  })) as import("@langchain/core/documents").Document[];
  const supplementalEvidence = buildEvidenceContext([...companyDocuments, ...historicalDocuments], promptCharacters(5000,18000), "S");
  const requirementEvidence = state.requirementEvidence ?? { text: "", references: [] };
  const decisionEvidence = buildDecisionEvidenceContext(state.userAnswers, state.gapDecisions, state.gapAnalysis?.gaps ?? []);
  const evidenceContext = {
    text: [requirementEvidence.text, decisionEvidence.text, supplementalEvidence.text].filter(Boolean).join("\n\n"),
    references: [
      ...requirementEvidence.references,
      ...decisionEvidence.references,
      ...supplementalEvidence.references,
    ],
  };

  const localPrompt = SMALL_LOCAL_MODEL ? buildLocalSectionPrompt({
    sectionKey,
    sectionName: state.proposalDraft[sectionKey]?.title ?? findSectionDefinition(sectionKey)?.title ?? sectionKey,
    sectionInstructions,
    requirements: state.normalizedRequirements ?? [],
    gaps: state.gapAnalysis?.gaps ?? [],
    userAnswers: state.userAnswers ?? {},
    gapDecisions: state.gapDecisions ?? {},
    evidence: evidenceContext.references,
    similarProposals: state.similarProposals ?? [],
  }, LOCAL_SECTION_INPUT_CHARACTERS) : null;

  if (localPrompt) {
    console.log("Local section prompt budget:", {
      sectionKey,
      maximumCharacters: localPrompt.maximumCharacters,
      requirements: localPrompt.requirements.length,
      gaps: localPrompt.gaps.length,
      evidence: localPrompt.evidence.length,
      evidenceCharacters: localPrompt.evidenceText.length,
    });
  }

  const invocationInput = {
    sectionName:
      state.proposalDraft[sectionKey]?.title ?? findSectionDefinition(sectionKey)?.title ?? sectionKey,
    sectionInstructions,
    requirements: localPrompt
      ? JSON.stringify(localPrompt.requirements)
      : safeJson(state.normalizedRequirements?.length ? state.normalizedRequirements : state.requirementAnalysis, promptCharacters(3500,6500)),
    gaps: localPrompt ? JSON.stringify({ gaps: localPrompt.gaps }) : safeJson(state.gapAnalysis, promptCharacters(1500,3000)),
    userAnswers: localPrompt
      ? JSON.stringify({ answers: localPrompt.userAnswers, gapDecisions: localPrompt.gapDecisions })
      : safeJson({ answers: state.userAnswers, gapDecisions: state.gapDecisions }, promptCharacters(2000,4000)),
    companyKnowledge: localPrompt ? localPrompt.evidenceText : truncateText(evidenceContext.text,promptCharacters(7000,40000)),
    similarProposals: localPrompt ? JSON.stringify(localPrompt.similarProposals) : safeJson(state.similarProposals, promptCharacters(1000,3000)),
    evidenceCatalog: localPrompt
      ? JSON.stringify(localPrompt.evidence.map(({ sourceText: _sourceText, ...reference }) => reference))
      : safeJson(evidenceContext.references, promptCharacters(3000,7000)),
  };

  const invokeSection = () => invokeInstrumentedStructured(prompt.pipe(structuredModel), invocationInput,
    { workflowId: state.proposalId, node: "generateProposalSectionNode", section: sectionKey, model: MODEL_NAME, provider: runtimeProfile().provider });

  let result;
  try {
    result = await invokeSection();
  } catch (error) {
    // One retry is useful for malformed JSON/schema output. Provider timeouts
    // are never retried here because they can pin a CPU-only host for minutes.
    if (errorCategory(error) !== "invalid_output") throw error;
    console.warn("Section returned invalid structured output; retrying once.", { sectionKey });
    result = await invokeSection();
  }

  const groundedResult = materializeAuthoritativeEvidence(
    result,
    localPrompt?.evidence ?? evidenceContext.references,
  );
  const validated = normalizeAndValidateSection(groundedResult, {
    maxWords: readPositiveInteger("PROPOSAL_SECTION_MAX_WORDS", 900),
  });
  const updatedDraft: ProposalDraft = {
    ...state.proposalDraft,

    [sectionKey]: {
      ...validated,
    },
  };

  console.log(
    `========== Completed ${sectionKey} ==========`
  );

  return {
    proposalDraft: updatedDraft,
  };
}

/** Explicit no-op checkpoint used solely as the manager HITL boundary. */
export function managerReviewGateNode() {
  return {};
}
