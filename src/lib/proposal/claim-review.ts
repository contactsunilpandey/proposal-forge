import { createHash } from "node:crypto";
import { z } from "zod";
import type { ProposalDraft } from "@/lib/workflow/state";
import type { EvidenceReference } from "./structured-content";
import { materialNumericValues } from './numeric-evidence';
import { errorCategory } from '../observability/error-category';
import { CLAIM_UNIT_CONTRACT_VERSION, claimUnits } from './claim-units';

export const CLAIM_POLICY_VERSION = "roadmap-v1.1" as const;
export const CLAIM_REVIEW_CONTRACT_VERSION = "atomic-claims-v5" as const;
const proposalFidelitySchema = z.enum(["not_applicable", "faithful", "strengthened", "unsupported", "unclear"]);
const PREVIOUS_CLAIM_REVIEW_CONTRACT_VERSION = "application-owned-text-v1";
const CLASSIFICATION_AWARE_EVIDENCE_VERSION = "classification-aware-evidence-v2";
const MIN_CLASSIFICATION_CONFIDENCE = 0.7;
export const claimClasses = ["client_fact_context", "client_requirement", "proposed_response", "supplier_capability", "supplier_commitment", "assumption_dependency", "exclusion", "commercial_commitment", "legal_contractual_commitment", "credibility_experience_claim", "neutral", "unknown"] as const;
export const claimAssessmentSchema = z.object({
  claims: z.array(z.object({
    quote: z.string().min(1),
    classification: z.enum(claimClasses),
    obligationOwner: z.enum(["client", "supplier", "joint", "none", "unclear"]),
    actor: z.string().min(1),
    subject: z.string().min(1),
    predicate: z.string().min(1),
    modality: z.string(),
    material: z.boolean(),
    materialTerms: z.array(z.string()),
    supportedEvidenceIds: z.array(z.string()),
    sourceEntailsClaim: z.boolean(),
    proposalFidelity: proposalFidelitySchema.optional(),
    materiallyStrengthened: z.boolean(),
    confidence: z.number().min(0).max(1),
    explanation: z.string().min(1),
    previousClaimId: z.string().nullable(),
  })).min(1),
});
const claimMeaningSchema = claimAssessmentSchema.shape.claims.element.omit({ quote: true }).extend({
  proposalFidelity: proposalFidelitySchema,
  start: z.number().int().nonnegative().nullable().optional(),
  end: z.number().int().positive().nullable().optional(),
  unitIds: z.array(z.string().min(1)).min(1).nullable().optional(),
});
/** Model-facing contract: source text and spans are owned by application code. */
export const claimClassificationSchema = z.object({
  claims: z.array(claimMeaningSchema).min(1).max(32),
});
export const claimAssessmentBatchSchema = z.object({
  reviews: z.array(z.object({
    location: z.string().min(1),
    claims: claimAssessmentSchema.shape.claims,
  })).min(1),
});
export const claimClassificationBatchSchema = z.object({
  reviews: z.array(z.object({
    location: z.string().min(1),
    claims: claimClassificationSchema.shape.claims,
  })).min(1),
});
export type ClaimAssessment = z.infer<typeof claimAssessmentSchema>["claims"][number];
export interface ClaimPassage { location: string; sectionKey: string; text: string; context?: string; evidenceIds: string[]; requirementIds: string[] }
export interface ReviewedClaim extends ClaimAssessment { id: string; fingerprint: string; start: number; end: number }
export type ClaimSegmentationMode = "whole_passage" | "unit_ids" | "raw_spans" | "mixed" | "legacy_quotes";
export interface PassageReview {
  basis: string;
  location: string;
  claims: ReviewedClaim[];
  escalation?: "invalid_output";
  segmentation?: { contractVersion: typeof CLAIM_UNIT_CONTRACT_VERSION; unitCount: number; mode: ClaimSegmentationMode };
}
export interface ClaimReview { policyVersion: typeof CLAIM_POLICY_VERSION; contractVersion?: string; passages: PassageReview[]; lineagePassages?: PassageReview[]; incomplete?: boolean; attempts?: Record<string, number>; uncertaintyAttempts?: Record<string, number>; exhaustedLocations?: string[]; failureReasons?: Record<string, string>; failureKinds?: Record<string, "invalid_output" | "provider_error">; totalPassages?: number; reviewedPassages?: number; pendingPassages?: number; batchDiagnostics?: { schemaFailures: number; missingLocations: number; duplicateLocations: number; invalidPassages: number } }
export interface ClaimReviewRun { review: ClaimReview; status: "complete" | "needs_human_review" | "failed"; rounds: number }
export interface ClaimAuthority {
  status: "approved" | "retired";
  authorityScope: string;
  validFrom: string;
  validUntil: string;
  version: number;
}
export type AuthorityEvidence = EvidenceReference & { approval?: ClaimAuthority };

export function signature(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function isClassificationUncertain(claim: Pick<ReviewedClaim, "classification" | "confidence" | "proposalFidelity">): boolean {
  return claim.classification === "unknown" || claim.confidence < MIN_CLASSIFICATION_CONFIDENCE || (claim.classification === 'proposed_response' && claim.proposalFidelity === 'unclear');
}

/** Extracts independently editable prose fields; commercial tables remain deterministic. */
export function claimPassages(draft: ProposalDraft): ClaimPassage[] {
  const result: ClaimPassage[] = [];
  for (const [sectionKey, section] of Object.entries(draft)) {
    let context = section.title;
    const add = (location: string, text: string, evidenceIds: string[] = [], requirementIds: string[] = []) => {
      if (text.trim()) result.push({ location, sectionKey, text, context, evidenceIds: [...new Set(evidenceIds)].sort(), requirementIds: [...new Set(requirementIds)].sort() });
    };
    if (section.content?.trim() && !section.blocks?.length) add(`${sectionKey}.content`, section.content, (section.evidence ?? []).map(e => e.sourceId));
    for (const [b, block] of (section.blocks ?? []).entries()) {
      context = JSON.stringify({ section: section.title, blockType: block.type, ...(block.type === "table" && block.title ? { blockTitle: block.title } : {}) });
      const loc = `${sectionKey}.blocks[${b}]`;
      switch (block.type) {
        case "paragraph": add(`${loc}.text`, block.text, block.evidenceIds, block.requirementIds); break;
        case "bullets": block.items.forEach((t, i) => add(`${loc}.items[${i}]`, t, block.evidenceIds, block.requirementIds)); break;
        case "table":
          if (block.title) add(`${loc}.title`, block.title, block.evidenceIds, block.requirementIds);
          block.headers.forEach((t, i) => add(`${loc}.headers[${i}]`, t, block.evidenceIds, block.requirementIds));
          block.rows.forEach((r, i) => {
            context = JSON.stringify({ section: section.title, title: block.title, headers: block.headers, row: r });
            r.forEach((t, j) => add(`${loc}.rows[${i}][${j}]`, t, block.evidenceIds, block.requirementIds));
          }); break;
        case "requirements": block.items.forEach((item, i) => {
          context = JSON.stringify({ section: section.title, blockType: block.type, item });
          add(`${loc}.items[${i}].requirement`, item.requirement, item.evidenceIds, [item.id]);
          add(`${loc}.items[${i}].response`, item.response, item.evidenceIds, [item.id]);
        }); break;
        case "assumptions": block.items.forEach((item, i) => {
          context = JSON.stringify({ section: section.title, blockType: block.type, category: item.category });
          add(`${loc}.items[${i}].statement`, item.statement, item.evidenceIds);
        }); break;
        case "risks": block.items.forEach((item, i) => {
          context = JSON.stringify({ section: section.title, blockType: block.type, item });
          for (const field of ["risk", "impact", "mitigation"] as const) add(`${loc}.items[${i}].${field}`, item[field], item.evidenceIds);
        }); break;
        case "milestones": block.items.forEach((item, i) => {
          context = JSON.stringify({ section: section.title, blockType: block.type, item });
          add(`${loc}.items[${i}].phase`, item.phase, item.evidenceIds);
          add(`${loc}.items[${i}].timing`, item.timing, item.evidenceIds);
          item.deliverables.forEach((t, j) => add(`${loc}.items[${i}].deliverables[${j}]`, t, item.evidenceIds));
          item.dependencies.forEach((t, j) => add(`${loc}.items[${i}].dependencies[${j}]`, t, item.evidenceIds));
        }); break;
        case "commercial": break;
      }
    }
  }
  return result;
}

export function passageBasis(passage: ClaimPassage, evidence: EvidenceReference[]): string {
  return signature({ policy: CLAIM_POLICY_VERSION, claimUnits: CLAIM_UNIT_CONTRACT_VERSION, text: passage.text, context: passage.context, requirements: passage.requirementIds,
    evidence: passage.evidenceIds.map(id => evidence.find(e => e.sourceId === id) ?? { missing: id }) });
}

function formattingOnly(value: string): boolean {
  const withoutTraceabilityMarkers = value.replace(/\[(?:EV|REQ)-[^\]]+\]/gi, "");
  return withoutTraceabilityMarkers.replace(/[\s\-*•#>:;,.!?()[\]{}'"“”‘’`_/\\|]+/g, "") === "";
}

/**
 * Strict guard for bare structural labels (e.g., "M1 Discovery", "Approval Turnaround").
 * Never matches any passage containing material numbers, currency/percentages, durations,
 * SLAs, warranties, certifications, credentials, or obligation verbs.
 */
export function isBareStructuralLabel(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (trimmed.split(/\s+/).length > 6) return false;
  if (materialNumericValues(trimmed).length > 0) return false;
  if (/[%$€£₹]|\b(?:USD|INR|EUR|GBP)\b/i.test(trimmed)) return false;
  if (/\b(?:week|weeks|month|months|day|days|hour|hours|rpo|rto|sla|uptime|availability|guarantee|guaranteeing|warrant|certif|iso|soc|proven|will|shall|must|exclude|excluded|include|included|deliver|provide|ensure|assume|depend)\b/i.test(trimmed)) {
    return false;
  }
  return true;
}

function deterministicStructuralReview(passage: ClaimPassage, evidence: EvidenceReference[]): PassageReview | undefined {
  let context: { headers?: unknown } = {};
  try { context = JSON.parse(passage.context ?? "{}"); } catch { return undefined; }
  const column = Number(passage.location.match(/\.rows\[\d+\]\[(\d+)\]$/)?.[1]);
  const headers = Array.isArray(context.headers) ? context.headers.map(String) : [];
  const responseStatus = Number.isInteger(column) && headers[column]?.trim().toLowerCase() === "response status";
  const tableLabel = /\.title$|\.headers\[\d+\]$/.test(passage.location);
  const milestonePhaseLabel = /\.phase$/.test(passage.location) && isBareStructuralLabel(passage.text);
  const columnHeader = Number.isInteger(column) ? headers[column]?.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ") : "";
  const structuralCell = /^(?:phase|stage|category|requirement id|requirement reference|reference id)$/.test(columnHeader)
    || /^(?:REQ|RFP|NFR|FR)[-_ ]?[A-Z0-9._-]+$/i.test(passage.text.trim())
    || (/^(?:milestone|workstream|module|component|kpi|metric|dimension|id|ref)$/.test(columnHeader) && isBareStructuralLabel(passage.text));
  if (!tableLabel && !milestonePhaseLabel && !structuralCell && (!responseStatus || passage.text.trim().toLowerCase() !== "proposed")) return undefined;
  return validatePassageReview(passage, evidence, { claims: [{
    quote: passage.text,
    classification: "neutral",
    obligationOwner: "none",
    actor: "proposal document",
    subject: tableLabel ? "table label" : milestonePhaseLabel ? "milestone phase label" : structuralCell ? "table row label" : "response status label",
    predicate: tableLabel || milestonePhaseLabel || structuralCell ? "labels structured proposal content" : "marks the adjacent requirement response as proposed",
    modality: "label",
    material: false,
    materialTerms: [],
    supportedEvidenceIds: [],
    sourceEntailsClaim: false,
    materiallyStrengthened: false,
    confidence: 1,
    explanation: tableLabel || milestonePhaseLabel || structuralCell ? "This is a structural label; its associated values are evaluated separately." : "This is a structural table status label; the adjacent requirement description is evaluated separately.",
    previousClaimId: null,
  }] });
}

export function validatePassageReview(passage: ClaimPassage, evidence: EvidenceReference[], raw: unknown, previous: ReviewedClaim[] = []): PassageReview {
  const suppliedQuotes = Boolean(raw && typeof raw === "object" && Array.isArray((raw as { claims?: unknown }).claims)
    && (raw as { claims: unknown[] }).claims.every(claim => claim && typeof claim === "object" && "quote" in claim));
  let modelClaims: z.infer<typeof claimMeaningSchema>[] = [];
  const parsed = suppliedQuotes
    ? claimAssessmentSchema.parse(raw)
    : (() => {
      const meanings = claimClassificationSchema.parse(raw).claims;
      modelClaims = meanings;
      return { claims: meanings.map(claim => {
        if (claim.unitIds) {
          const units = claimUnits(passage.text);
          const selected = claim.unitIds.map(id => units.find(u => u.id === id));
          if (selected.some(u => !u) || selected.some((u, i) => i > 0 && selected[i - 1]!.end !== u!.start)) {
            throw new Error("Atomic claim units are unknown, duplicated or non-contiguous.");
          }
          const start = selected[0]!.start;
          const end = selected[selected.length - 1]!.end;
          if ((claim.start != null && claim.start !== start) || (claim.end != null && claim.end !== end)) {
            throw new Error("Atomic claim units contradict the supplied span.");
          }
          return { ...claim, quote: passage.text.slice(start, end), start, end };
        }
        const hasSpan = claim.start != null || claim.end != null;
        if ((meanings.length > 1 || hasSpan) && (claim.start == null || claim.end == null
          || claim.end <= claim.start || claim.end > passage.text.length)) {
          throw new Error("Atomic claims require valid original-text spans.");
        }
        const start = claim.start ?? 0;
        const end = claim.end ?? passage.text.length;
        return { ...claim, quote: passage.text.slice(start, end), start, end };
      }) };
    })();
  const claims: ReviewedClaim[] = [];
  const consumed = new Set<string>();
  let cursor = 0;
  for (const c of parsed.claims) {
    if (c.proposalFidelity !== undefined && ((c.classification === "proposed_response" && c.proposalFidelity === "not_applicable") || (c.classification !== "proposed_response" && c.proposalFidelity !== "not_applicable"))) throw new Error("Proposal fidelity does not match the claim classification.");
    if (c.proposalFidelity === "faithful" && c.materiallyStrengthened) throw new Error("Faithful response assessment contradicts material strengthening.");
    const start = suppliedQuotes ? passage.text.indexOf(c.quote, cursor) : ('start' in c ? Number(c.start) : 0);
    if (start < cursor || !formattingOnly(passage.text.slice(cursor, start))) throw new Error("Semantic review omitted or changed proposal text.");
    if (c.supportedEvidenceIds.some(id => !passage.evidenceIds.includes(id) || !evidence.some(e => e.sourceId === id))) throw new Error("Semantic review cited evidence outside the passage.");
    const prior = c.previousClaimId ? previous.find(p => p.id === c.previousClaimId) : undefined;
    if (c.previousClaimId && (!prior || consumed.has(c.previousClaimId) || prior.actor !== c.actor || prior.subject !== c.subject || prior.predicate !== c.predicate)) throw new Error("Semantic lineage is missing, duplicated or belongs to a different obligation.");
    // The semantic identity belongs to the obligation, not its current section.
    // Separate occurrences keep separate edit locations while sharing lineage.
    const id = prior?.id ?? `CL-${signature([c.actor, c.subject, c.predicate, passage.requirementIds, c.classification]).slice(0, 24)}`;
    // Distinct occurrences of the same semantic obligation share lineage, not edit targets.
    consumed.add(id);
    const end = start + c.quote.length;
    claims.push({ ...c, id, start, end, fingerprint: signature([c.quote, c.classification, c.materialTerms, passageBasis(passage, evidence)]) });
    cursor = end;
  }
  if (!formattingOnly(passage.text.slice(cursor))) throw new Error("Semantic review did not cover the full passage.");
  const units = claimUnits(passage.text);
  const usesUnits = modelClaims.some(claim => Boolean(claim.unitIds?.length));
  const usesRawSpans = modelClaims.some(claim => !claim.unitIds?.length && (claim.start != null || claim.end != null));
  const mode: ClaimSegmentationMode = suppliedQuotes ? "legacy_quotes"
    : usesUnits && usesRawSpans ? "mixed"
      : usesUnits ? "unit_ids"
        : usesRawSpans ? "raw_spans"
          : "whole_passage";
  return {
    basis: passageBasis(passage, evidence),
    location: passage.location,
    claims,
    segmentation: { contractVersion: CLAIM_UNIT_CONTRACT_VERSION, unitCount: units.length, mode },
  };
}

export function claimSegmentationDiagnostics(review: Pick<ClaimReview, "passages">) {
  const counts: Record<ClaimSegmentationMode | "unrecorded", number> = {
    whole_passage: 0,
    unit_ids: 0,
    raw_spans: 0,
    mixed: 0,
    legacy_quotes: 0,
    unrecorded: 0,
  };
  for (const passage of review.passages) counts[passage.segmentation?.mode ?? "unrecorded"] += 1;
  return {
    passages: review.passages.length,
    modes: counts,
    unitSelectionRate: review.passages.length
      ? counts.unit_ids / review.passages.length
      : null,
    rawOffsetPassages: counts.raw_spans + counts.mixed,
  };
}

export type ClaimDecisionCode = 'supported' | 'classification_uncertain' | 'material_strengthening' | 'missing_citation' | 'invalid_reference' | 'numeric_mismatch' | 'unsupported_meaning' | 'client_source_required' | 'dependency_decision_required' | 'approval_required';
/** Decision policy consumes meaning; it never classifies prose by keywords. */
export function claimDecision(claim: ReviewedClaim, evidence: EvidenceReference[], now = new Date().toISOString().slice(0, 10)): { blocked: boolean; reason: string; reasonCode: ClaimDecisionCode } {
  const block = (reason: string, reasonCode: ClaimDecisionCode = 'unsupported_meaning') => ({ blocked: true, reason, reasonCode });
  if (isClassificationUncertain(claim)) return block("Claim meaning requires explicit human review.", 'classification_uncertain');
  if (claim.materiallyStrengthened) return block("The claim adds or strengthens source scope, terms or obligations.", 'material_strengthening');
  if (claim.proposalFidelity === "strengthened") return block("The proposed response adds or strengthens source scope, terms or obligations.", 'material_strengthening');
  if (claim.classification === "neutral" && !claim.material) return { blocked: false, reason: claim.explanation, reasonCode: 'supported' };
  if (claim.classification === "assumption_dependency" && !claim.material) return { blocked: false, reason: claim.explanation, reasonCode: 'supported' };
  if (!claim.supportedEvidenceIds.length) return block("No applicable supporting evidence is cited. Link evidence supporting the asserted meaning; any required authorization must also be verified.", 'missing_citation');
  const sources = claim.supportedEvidenceIds.map(id => evidence.find(e => e.sourceId === id) as AuthorityEvidence | undefined);
  if (sources.some(e => !e)) return block("Claim references missing evidence.", 'invalid_reference');
  const rfpClasses = ["client_fact_context", "client_requirement", "proposed_response"];
  if (rfpClasses.includes(claim.classification)) {
    const claimedNumbers = materialNumericValues(claim.quote);
    const sourceNumbers = new Set(materialNumericValues(sources.map(e => e?.sourceText ?? e?.excerpt ?? '').join(' ')));
    if (claimedNumbers.some(n => !sourceNumbers.has(n))) return block("A stated material numeric value is absent from the cited source. Verify the value and its conditions.", 'numeric_mismatch');
  }
  if (rfpClasses.includes(claim.classification)) {
    const supported = claim.classification === "proposed_response" && claim.proposalFidelity !== undefined
      ? claim.proposalFidelity === "faithful" : claim.sourceEntailsClaim;
    if (!supported) return block("Applicable evidence does not support this claim's asserted meaning.");
    if (sources.some(e => ["client_rfp", "client_clarification"].includes(e!.documentType))) return { blocked: false, reason: claim.explanation, reasonCode: 'supported' };
    return block("This client statement or bounded proposed response needs matching client RFP or client clarification evidence. Link the applicable client source; supplier approval is not a substitute.", 'client_source_required');
  }
  if (["assumption_dependency", "exclusion"].includes(claim.classification)
    && claim.obligationOwner === "client"
    && claim.sourceEntailsClaim
    && sources.some(e => ["client_rfp", "client_clarification"].includes(e!.documentType))) {
    return { blocked: false, reason: claim.explanation, reasonCode: 'supported' };
  }
  if (!claim.sourceEntailsClaim) return block("Applicable evidence does not support this claim's asserted meaning.");
  const scope = claim.classification === "credibility_experience_claim" ? "experience_claim" : claim.classification;
  const approved = sources.some(e => {
    const a = e?.approval;
    return a?.status === "approved" && a.authorityScope === scope && a.version === (e?.version ?? 1)
      && a.validFrom <= now && a.validUntil >= now && a.validFrom <= a.validUntil;
  });
  if (approved) return { blocked: false, reason: claim.explanation, reasonCode: 'supported' };
  if (claim.classification === 'assumption_dependency') return block("This added material dependency needs an explicit authorized decision covering its owner and consequences. A proposed Discovery plan must instead be assessed against the applicable client requirement without adding obligations.", 'dependency_decision_required');
  return block("This material claim needs current, relevant approval within the required authority scope.", 'approval_required');
}

export type ClaimReviewInput = { passage: ClaimPassage; evidence: EvidenceReference[]; prior: ReviewedClaim[] };
export type ClaimReviewer = ((passage: ClaimPassage, evidence: EvidenceReference[], prior: ReviewedClaim[]) => Promise<unknown>) & {
  batch?: (inputs: ClaimReviewInput[]) => Promise<unknown>;
  isStopped?: () => boolean;
  batchLimits?: { maximumPassages: number; maximumPayloadCharacters: number };
};
const MAX_ASSESSMENT_ATTEMPTS = 3;
export async function reviewClaims(draft: ProposalDraft, evidence: EvidenceReference[], reviewer: ClaimReviewer, previous?: ClaimReview, maximumCalls = 32, onProgress?: (review: ClaimReview) => Promise<void>): Promise<ClaimReview> {
  // Direct callers (including correction review) also need migration. Old
  // whole-passage assessments remain ancestry, never validated atomic coverage.
  if (previous?.policyVersion === CLAIM_POLICY_VERSION && previous.contractVersion === 'proposal-fidelity-v4') {
    previous = { ...previous, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION,
      lineagePassages: [...new Map([...(previous.lineagePassages ?? []), ...previous.passages].map(p => [p.location, p])).values()],
      passages: [], attempts: {}, uncertaintyAttempts: {}, exhaustedLocations: undefined,
      failureReasons: undefined, failureKinds: undefined, incomplete: true };
  }
  const allPassages = claimPassages(draft);
  const passages: PassageReview[] = [];
  const lineagePassages = previous?.policyVersion === CLAIM_POLICY_VERSION ? previous.lineagePassages : undefined;
  const previousByLocation = new Map(previous?.policyVersion === CLAIM_POLICY_VERSION ? [...(lineagePassages ?? []), ...previous.passages].map(p => [p.location, p.claims]) : []);
  let calls = 0;
  let incomplete = false;
  const attempts = { ...(previous?.attempts ?? {}) };
  const uncertaintyAttempts = { ...(previous?.uncertaintyAttempts ?? {}) };
  const failureReasons = { ...(previous?.failureReasons ?? {}) };
  const failureKinds = { ...(previous?.failureKinds ?? {}) };
  const batchDiagnostics = { schemaFailures: 0, missingLocations: 0, duplicateLocations: 0, invalidPassages: 0, ...previous?.batchDiagnostics };
  const exhaustedLocations: string[] = [];
  const saveProgress = async () => {
    if (!onProgress) return;
    // Keep partial findings unpublished, including the last batch until the
    // complete round has passed uncertainty and termination checks.
    await onProgress(structuredClone({ policyVersion: CLAIM_POLICY_VERSION, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, passages, lineagePassages, attempts, uncertaintyAttempts, batchDiagnostics, exhaustedLocations, failureReasons, failureKinds, totalPassages: allPassages.length, reviewedPassages: passages.length, pendingPassages: Math.max(0, allPassages.length - passages.length), incomplete: true }));
  };
  const previousExhausted = new Set(previous?.exhaustedLocations ?? []);
  // Older batch logic charged one failed batch to every contained passage.
  // A large all-at-once exhaustion is recoverable evaluator state, not 284
  // independent semantic failures.
  const recoverBatchWideExhaustion = previousExhausted.size > 32;
  const pending: ClaimReviewInput[] = [];
  for (const passage of allPassages) {
    const basis = passageBasis(passage, evidence);
    const cached = previous?.policyVersion === CLAIM_POLICY_VERSION ? previous.passages.find(p => p.basis === basis) : undefined;
    if (cached) { passages.push({ ...cached, location: passage.location }); continue; }
    const structural = deterministicStructuralReview(passage, evidence);
    if (structural) { passages.push(structural); delete failureReasons[passage.location]; continue; }
    const applicable = evidence.filter(e => passage.evidenceIds.includes(e.sourceId));
    if (recoverBatchWideExhaustion && previousExhausted.has(passage.location)) attempts[basis] = 0;
    // Persist completed assessments; remaining or oversized passages stay pending.
    if ((attempts[basis] ?? 0) >= MAX_ASSESSMENT_ATTEMPTS || passage.text.length > 20000 || (passage.context?.length ?? 0) > 40000 || JSON.stringify(applicable).length > 80000) { incomplete = true; exhaustedLocations.push(passage.location); continue; }
    // Changed text only needs lineage candidates from the same editable field.
    // Sending every claim already reviewed made later requests grow to tens of
    // thousands of tokens and caused short, incomplete structured responses.
    pending.push({ passage, evidence: applicable, prior: previousByLocation.get(passage.location) ?? [] });
  }

  if (reviewer.batch) {
    const batchReviewer = reviewer.batch;
    const batchLimits = reviewer.batchLimits ?? { maximumPassages: 8, maximumPayloadCharacters: 80000 };
    const batches: ClaimReviewInput[][] = [];
    let batch: ClaimReviewInput[] = [];
    for (const input of pending) {
      const candidate = [...batch, input];
      const uniqueEvidence = [...new Map(candidate.flatMap(item => item.evidence).map(item => [item.sourceId, item])).values()];
      // Match the actual batch payload: evidence shared by many passages is sent
      // once, so it must not be counted once per table cell or bullet.
      const payloadSize = JSON.stringify({ passages: candidate.map(item => item.passage), evidence: uniqueEvidence }).length;
      if (batch.length && (batch.length >= batchLimits.maximumPassages || payloadSize > batchLimits.maximumPayloadCharacters)) {
        batches.push(batch);
        batch = [input];
      } else {
        batch = candidate;
      }
    }
    if (batch.length) batches.push(batch);
    const markIndividualFailure = (input: ClaimReviewInput, kind: "invalid_output" | "provider_error") => {
      const basis = passageBasis(input.passage, evidence);
      attempts[basis] = (attempts[basis] ?? 0) + 1;
      failureReasons[input.passage.location] = "Single-passage semantic assessment could not be validated.";
      failureKinds[input.passage.location] = kind;
      incomplete = true;
      if (attempts[basis] >= MAX_ASSESSMENT_ATTEMPTS) exhaustedLocations.push(input.passage.location);
    };
    const reviewIndividually = async (input: ClaimReviewInput): Promise<void> => {
      if (calls >= maximumCalls || reviewer.isStopped?.()) { incomplete = true; return; }
      calls += 1;
      let raw: unknown;
      try {
        raw = await reviewer(input.passage, input.evidence, input.prior);
      } catch (error) {
        if (reviewer.isStopped?.()) { incomplete = true; return; }
        const category = errorCategory(error);
        markIndividualFailure(input, category === 'invalid_output' ? 'invalid_output' : 'provider_error');
        failureReasons[input.passage.location] = `Semantic review failed (${category}).`;
        return;
      }
      try {
        passages.push(validatePassageReview(input.passage, evidence, raw, input.prior));
        delete failureReasons[input.passage.location];
        delete failureKinds[input.passage.location];
      } catch {
        markIndividualFailure(input, "invalid_output");
      }
    };
    const PROVIDER_OUTAGE_CATEGORIES = new Set(["provider_unavailable", "provider_rate_limit", "provider_timeout"]);
    const MAX_CONSECUTIVE_PROVIDER_FAILURES = 2;
    let consecutiveProviderFailures = 0;
    let providerAborted = false;

    const batchConcurrency = (() => {
      const explicit = Number.parseInt(process.env.CLAIM_REVIEW_CONCURRENCY || "", 10);
      if (Number.isInteger(explicit) && explicit > 0) return Math.min(6, explicit);
      if (process.env.NODE_ENV === "test") return 1;
      const isLocal = ["lmstudio", "ollama"].includes((process.env.AI_PROVIDER || "").toLowerCase()) &&
        (process.env.AI_LOCAL_ONLY || "false").toLowerCase() === "true";
      return isLocal ? 1 : 3;
    })();

    const reviewGroup = async (group: ClaimReviewInput[]): Promise<void> => {
      if (calls >= maximumCalls || reviewer.isStopped?.() || providerAborted) { incomplete = true; return; }
      calls += 1;
      try {
        const raw = await batchReviewer(group);
        consecutiveProviderFailures = 0;
        const legacy = claimAssessmentBatchSchema.safeParse(raw);
        const current = legacy.success ? legacy : claimClassificationBatchSchema.safeParse(raw);
        if (!current.success) { batchDiagnostics.schemaFailures += 1; throw current.error; }
        const parsed = current.data;
        const requested = new Set(group.map(input => input.passage.location));
        const counts = parsed.reviews.reduce((all, item) => all.set(item.location, (all.get(item.location) ?? 0) + 1), new Map<string, number>());
        batchDiagnostics.missingLocations += [...requested].filter(location => !counts.has(location)).length;
        batchDiagnostics.duplicateLocations += [...counts.values()].filter(count => count > 1).length;
        const byLocation = new Map(parsed.reviews.filter(item => requested.has(item.location) && counts.get(item.location) === 1).map(item => [item.location, item]));
        const individualRetries: ClaimReviewInput[] = [];
        for (const input of group) {
          try {
            passages.push(validatePassageReview(input.passage, evidence, byLocation.get(input.passage.location), input.prior));
            delete failureReasons[input.passage.location];
            delete failureKinds[input.passage.location];
          } catch {
            // Preserve valid siblings and retry only the missing or malformed
            // passage through the smaller single-passage schema.
            batchDiagnostics.invalidPassages += 1;
            individualRetries.push(input);
          }
        }
        for (let index = 0; index < individualRetries.length; index += 4) {
          await Promise.all(individualRetries.slice(index, index + 4).map(reviewIndividually));
        }
      } catch (error) {
        if (reviewer.isStopped?.()) { incomplete = true; return; }
        const category = errorCategory(error);
        if (PROVIDER_OUTAGE_CATEGORIES.has(category)) {
          // Do not recursively split a batch when the upstream provider itself
          // is unavailable, rate-limited, or timing out — splitting multiplies
          // failing calls and retries. Fail fast after consecutive outages.
          consecutiveProviderFailures += 1;
          incomplete = true;
          for (const input of group) {
            failureReasons[input.passage.location] = `Semantic review paused (${category}).`;
            failureKinds[input.passage.location] = "provider_error";
          }
          if (consecutiveProviderFailures >= MAX_CONSECUTIVE_PROVIDER_FAILURES) {
            providerAborted = true;
          }
          return;
        }
        // A batch-level schema/content failure is not evidence that every
        // contained passage is invalid. Split it and isolate only the passage
        // that actually fails.
        if (group.length > 1 && calls < maximumCalls) {
          const middle = Math.ceil(group.length / 2);
          await reviewGroup(group.slice(0, middle));
          await reviewGroup(group.slice(middle));
        } else if (group.length === 1) {
          await reviewIndividually(group[0]);
        } else {
          incomplete = true;
          for (const input of group) failureReasons[input.passage.location] = "Semantic batch assessment could not be validated within this round.";
        }
      }
    };
    for (let index = 0; index < batches.length; index += batchConcurrency) {
      if (calls >= maximumCalls || reviewer.isStopped?.() || providerAborted) { incomplete = true; break; }
      const remainingBudget = Math.max(0, maximumCalls - calls);
      const waveSize = Math.min(batchConcurrency, remainingBudget);
      if (waveSize <= 0) { incomplete = true; break; }
      const wave = batches.slice(index, index + waveSize);
      if (wave.length === 1) {
        await reviewGroup(wave[0]);
      } else {
        await Promise.all(wave.map((group) => reviewGroup(group)));
      }
      // Persistence errors escape here, outside provider/fallback handlers.
      // Do not spend on another wave if durable progress cannot be saved.
      await saveProgress();
      if (waveSize < batchConcurrency) {
        // Adjust index if budget capped this wave smaller than batchConcurrency
        index += waveSize - batchConcurrency;
      }
    }
    if (batches.length > calls || providerAborted) incomplete = true;
  } else {
    for (const input of pending) {
      if (calls >= maximumCalls || reviewer.isStopped?.()) { incomplete = true; break; }
      calls += 1;
      const basis = passageBasis(input.passage, evidence);
      attempts[basis] = (attempts[basis] ?? 0) + 1;
      try {
        const raw = await reviewer(input.passage, input.evidence, input.prior);
        passages.push(validatePassageReview(input.passage, evidence, raw, input.prior));
        delete failureReasons[input.passage.location];
        delete failureKinds[input.passage.location];
      } catch (error) {
        if (reviewer.isStopped?.()) { delete attempts[basis]; incomplete = true; break; }
        // Keep completed work and continue; never persist provider errors.
        incomplete = true;
        failureReasons[input.passage.location] = `Semantic review failed (${errorCategory(error)}).`;
        failureKinds[input.passage.location] = errorCategory(error) === 'invalid_output' ? "invalid_output" : "provider_error";
        if (attempts[basis] >= MAX_ASSESSMENT_ATTEMPTS) exhaustedLocations.push(input.passage.location);
      }
      await saveProgress();
    }
  }
  const ordered = passages.sort((a, b) => a.location.localeCompare(b.location, undefined, { numeric: true }));
  const pendingPassages = Math.max(0, allPassages.length - ordered.length);
  return { policyVersion: CLAIM_POLICY_VERSION, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, passages: ordered, lineagePassages, attempts, uncertaintyAttempts, batchDiagnostics, totalPassages: allPassages.length, reviewedPassages: ordered.length, pendingPassages, ...((incomplete || pendingPassages) ? { incomplete: true } : {}), ...(exhaustedLocations.length ? { exhaustedLocations: [...new Set(exhaustedLocations)] } : {}), ...(Object.keys(failureReasons).length ? { failureReasons } : {}), ...(Object.keys(failureKinds).length ? { failureKinds } : {}) };
}

function humanEscalationReview(draft: ProposalDraft, evidence: EvidenceReference[], review: ClaimReview): ClaimReview {
  const reviewed = new Set(review.passages.map(item => item.basis));
  const escalated = claimPassages(draft).filter(passage => !reviewed.has(passageBasis(passage, evidence))).map(passage => deterministicStructuralReview(passage, evidence) ?? validatePassageReview(passage, evidence, { claims: [{
    quote: passage.text,
    classification: "unknown" as const,
    obligationOwner: "unclear" as const,
    actor: "unresolved actor",
    subject: "passage requiring human classification",
    predicate: "requires explicit review",
    modality: "unknown",
    material: true,
    materialTerms: [],
    supportedEvidenceIds: [],
    sourceEntailsClaim: false,
    materiallyStrengthened: false,
    confidence: 0,
    explanation: "Automated classification did not converge. A manager must replace or remove this exact passage before approval.",
    previousClaimId: null,
  }] })).map(passage => passage.claims[0]?.classification === "unknown" ? { ...passage, escalation: "invalid_output" as const } : passage);
  const passages = [...review.passages, ...escalated].sort((a, b) => a.location.localeCompare(b.location, undefined, { numeric: true }));
  return { ...review, passages, incomplete: undefined, exhaustedLocations: undefined, failureReasons: undefined, failureKinds: undefined, totalPassages: passages.length, reviewedPassages: passages.length, pendingPassages: 0 };
}

function terminalizeInvalidOutput(draft: ProposalDraft, evidence: EvidenceReference[], review: ClaimReview): ClaimReview {
  if (!review.incomplete) return review;
  const reviewed = new Set(review.passages.map(item => item.basis));
  const missing = claimPassages(draft).filter(passage => !reviewed.has(passageBasis(passage, evidence)));
  const exhausted = new Set(review.exhaustedLocations ?? []);
  if (!missing.length || !review.failureReasons || !missing.every(passage => {
    const kind = review.failureKinds?.[passage.location];
    return exhausted.has(passage.location) && (!kind || kind === "invalid_output");
  })) return review;
  return humanEscalationReview(draft, evidence, review);
}

function isTerminalEscalation(passage: PassageReview): boolean {
  return passage.escalation === "invalid_output" || passage.claims.some(claim =>
    claim.classification === "unknown"
    && claim.confidence === 0
    && claim.explanation.startsWith("Automated classification did not converge."));
}

/** One user operation runs bounded internal rounds and returns only complete or failed. */
export async function completeClaimReview(
  draft: ProposalDraft,
  evidence: EvidenceReference[],
  reviewer: ClaimReviewer,
  previous?: ClaimReview,
  options: { maximumRounds?: number; callsPerRound?: number; onRound?: (review: ClaimReview, round: number) => Promise<void>; onProgress?: (review: ClaimReview, round: number) => Promise<void> } = {},
): Promise<ClaimReviewRun> {
  const maximumRounds = Math.max(1, options.maximumRounds ?? 8);
  // Reserve three rounds for isolated validation/uncertainty retries. Batch
  // fallback can require one call per passage, so a fixed 32-call round cannot
  // cover large drafts even when every individual response succeeds.
  const requestedCalls = Math.max(1, options.callsPerRound ?? 32);
  const passageCount = claimPassages(draft).length;
  const callsPerRound = passageCount > requestedCalls * maximumRounds
    ? Math.max(requestedCalls, Math.ceil(passageCount / Math.max(1, maximumRounds - 3)))
    : requestedCalls;
  let review = previous;
  if (review?.policyVersion === CLAIM_POLICY_VERSION && review.contractVersion !== CLAIM_REVIEW_CONTRACT_VERSION) {
    // Preserve validated cached assessments, but failures from the former
    // model-owned quotation contract are not failures under this contract.
    const previousContractVersion = review.contractVersion;
    const passages = review.passages.filter(passage => previousContractVersion !== 'proposal-fidelity-v4' && !isTerminalEscalation(passage)
      && !passage.claims.some(claim => claim.classification === "proposed_response" && claim.proposalFidelity === undefined)
      && !([PREVIOUS_CLAIM_REVIEW_CONTRACT_VERSION, CLASSIFICATION_AWARE_EVIDENCE_VERSION].includes(previousContractVersion ?? "")
        && passage.claims.some(claim => claim.classification === "assumption_dependency" || claim.classification === "exclusion"))
      && !(previousContractVersion === PREVIOUS_CLAIM_REVIEW_CONTRACT_VERSION && passage.claims.some(claim =>
        claim.classification === "proposed_response" || (claim.classification === "neutral" && claim.material))));
    const totalPassages = claimPassages(draft).length;
    const pendingPassages = Math.max(0, totalPassages - passages.length);
    const lineagePassages = [...new Map([...(review.lineagePassages ?? []), ...review.passages].map(p => [p.location, p])).values()];
    review = { ...review, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, passages, lineagePassages, attempts: {}, uncertaintyAttempts: {}, exhaustedLocations: undefined, failureReasons: undefined, failureKinds: undefined, totalPassages, reviewedPassages: passages.length, pendingPassages, ...(pendingPassages ? { incomplete: true } : { incomplete: undefined }) };
  }
  if (review?.policyVersion === CLAIM_POLICY_VERSION && review.exhaustedLocations?.length) {
    const terminal = terminalizeInvalidOutput(draft, evidence, review);
    if (terminal !== review) {
      review = terminal;
    } else {
      // Retry limits are scoped to one user operation. A later supported
      // revalidation must be able to recover persisted evaluator failures without
      // editing checkpoints, while the bounded rounds still prevent infinite work.
      const exhausted = new Set(review.exhaustedLocations);
      const attempts = { ...(review.attempts ?? {}) };
      for (const passage of claimPassages(draft)) {
        if (exhausted.has(passage.location)) delete attempts[passageBasis(passage, evidence)];
      }
      review = { ...review, attempts, exhaustedLocations: undefined };
    }
  }
  let priorReviewed = -1;
  for (let round = 1; round <= maximumRounds; round += 1) {
    review = await reviewClaims(draft, evidence, reviewer, review, callsPerRound, options.onProgress ? progress => options.onProgress!(progress, round) : undefined);
    if (reviewer.isStopped?.()) {
      await options.onRound?.(review, round);
      return { review, status: "failed", rounds: round };
    }
    // Do not require another button click merely to convert bounded invalid
    // structured output into exact human-edit targets. This transition is part
    // of the same revalidation operation and never applies to provider errors.
    review = terminalizeInvalidOutput(draft, evidence, review);
    if (!review.incomplete && (review.pendingPassages ?? 0) === 0) {
      const uncertain = review.passages.filter(passage => passage.claims.some(isClassificationUncertain));
      if (!uncertain.length) {
        await options.onRound?.(review, round);
        return { review, status: "complete", rounds: round };
      }
      const uncertaintyAttempts = { ...(review.uncertaintyAttempts ?? {}) };
      // Synthetic passages created after invalid structured output are already
      // terminal human work. Preserve them while retrying ordinary low-confidence
      // classifications; otherwise one exhausted passage can publish every older
      // confidence signal as a manager issue.
      const retryable = uncertain.filter(passage => !isTerminalEscalation(passage) && (uncertaintyAttempts[passage.basis] ?? 0) < 2);
      if (!retryable.length) {
        await options.onRound?.(review, round);
        return { review, status: "needs_human_review", rounds: round };
      }
      for (const passage of retryable) uncertaintyAttempts[passage.basis] = (uncertaintyAttempts[passage.basis] ?? 0) + 1;
      const retryLocations = new Set(retryable.map(passage => passage.location));
      const retained = review.passages.filter(passage => !retryLocations.has(passage.location));
      review = { ...review, passages: retained, uncertaintyAttempts, reviewedPassages: retained.length, pendingPassages: retryable.length, incomplete: true };
    }
    await options.onRound?.(review, round);
    const reviewed = review.reviewedPassages ?? review.passages.length;
    const exhausted = review.exhaustedLocations?.length ?? 0;
    if (reviewed === priorReviewed && exhausted > 0 && exhausted >= (review.pendingPassages ?? 0)) return { review, status: "failed", rounds: round };
    priorReviewed = reviewed;
  }
  return { review: review!, status: "failed", rounds: maximumRounds };
}
