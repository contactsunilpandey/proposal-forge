import { CLAIM_POLICY_VERSION, isClassificationUncertain, claimPassages, passageBasis, claimDecision, signature, type ClaimReview, type ClaimDecisionCode } from "./claim-review";
import type { ProposalDraft } from "@/lib/workflow/state";
import type { EvidenceReference, ProposalBlock } from "./structured-content";

export type RequirementClassification = "mandatory" | "optional" | "informative" | "assumption";
export type RequirementResolution = "addressed" | "excluded" | "unresolved";
export type QualitySeverity = "blocking" | "warning" | "suggestion";
export type ClaimClass = "client_requirement" | "client_context" | "proposed_approach" | "supplier_commitment" | "assumption_or_dependency" | "commercial_commitment" | "neutral";
export type QualityFindingResolutionAction =
  | "unresolved"
  | "revise"
  | "remove_claim"
  | "convert_to_assumption"
  | "manager_authorize"
  | "acknowledge_warning";

export interface QualityFindingResolution {
  action: QualityFindingResolutionAction;
  note: string;
  replacementText?: string;
  reviewerInstruction?: string;
  findingFingerprint?: string;
  /** Stable issue ancestry across wording and block-index changes. */
  semanticKey?: string;
}

export interface RequirementSectionOverride {
  sectionKey: string | null;
  resolution: RequirementResolution;
}

export interface NormalizedRequirement {
  id: string;
  version: number;
  classification: RequirementClassification;
  statement: string;
  authoritativeEvidenceIds: string[];
  sourceRequirementIds: string[];
  lineage: { supersedesId: string | null; mergedFromIds: string[] };
}

export interface RequirementCoverageRow {
  requirementId: string;
  classification: RequirementClassification;
  statement: string;
  resolution: RequirementResolution;
  proposalSectionKeys: string[];
  evidenceIds: string[];
  evidenceStatus: "supplier_evidence" | "client_requirement_only" | "none";
}

export interface QualityFinding {
  reasonCode?: ClaimDecisionCode;
  /** Navigation identity from classified meaning; never a blanket approval. */
  issueKey?: string;
  id: string;
  severity: QualitySeverity;
  code: "requirement_unresolved" | "invalid_evidence" | "unsupported_claim" | "contradiction" | "ambiguity" | "semantic_review_required" | "semantic_classification_required";
  message: string;
  requirementIds: string[];
  evidenceIds: string[];
  sectionKeys: string[];
  /** Stable address used to edit the exact offending proposal material. */
  blockLocation?: string | null;
  offendingExcerpt?: string | null;
  evidenceRejectionReason?: string | null;
  previousResolutionAttempt?: string | null;
  fingerprint?: string;
  claimId?: string;
  claimStart?: number;
  claimEnd?: number;
  targetText?: string;
  targetFingerprint?: string;
  /** Identifies the underlying issue independently of mutable wording/QF id. */
  semanticKey?: string;
}

export interface ProposalQualityReport {
  policyVersion?: string;
  claimReview?: ClaimReview;
  semanticReviewStatus?: { status: "running" | "complete" | "needs_human_review" | "failed"; total: number; reviewed: number; pending: number; failed: number; rounds?: number; message: string };
  generatedAt: string;
  blocking: boolean;
  summary: { blocking: number; warning: number; suggestion: number; requirements: number; addressed: number; excluded: number };
  coverage: RequirementCoverageRow[];
  findings: QualityFinding[];
}

function normalizedText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Treat source forms such as F001 and REQ-F001 as the same requirement. */
function requirementAliasKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^REQ(?=[A-Z]*\d)/, "");
}

/** Stable, deterministic identifier suitable for checkpoints, APIs, and database records. */
export function stableId(prefix: string, ...parts: string[]): string {
  let hash = 0x811c9dc5;
  for (const character of parts.map(normalizedText).join("|")) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${prefix}-${hash.toString(16).padStart(8, "0").toUpperCase()}`;
}

function explicitRequirementId(statement: string): string | null {
  return statement.match(/\b(?:REQ|RFP|NFR|FR)(?:[-_ ]?[A-Z]+)?[-_ ]?\d+[A-Z0-9._-]*\b/i)?.[0].replace(/\s+/g, "-").toUpperCase() ?? null;
}

export function normalizeRequirements(
  analysis: Record<string, string[] | undefined>,
  evidence: EvidenceReference[],
): NormalizedRequirement[] {
  const groups: Array<[string, RequirementClassification]> = [
    ["functionalRequirements", "mandatory"], ["nonFunctionalRequirements", "mandatory"],
    ["constraints", "mandatory"], ["dependencies", "mandatory"],
    ["businessObjectives", "informative"], ["assumptions", "assumption"],
  ];
  const seen = new Map<string, NormalizedRequirement>();
  for (const [key, classification] of groups) {
    for (const statement of analysis[key] ?? []) {
      const canonical = normalizedText(statement);
      if (!canonical) continue;
      const sourceRequirementIds = Array.from(new Set([
        ...(explicitRequirementId(statement) ? [explicitRequirementId(statement)!] : []),
        ...evidence.filter((item) => normalizedText(item.excerpt ?? "").includes(canonical.slice(0, 48))).flatMap((item) => item.requirementIds),
      ]));
      const id = sourceRequirementIds[0] ?? stableId("REQ", classification, canonical);
      const evidenceIds = evidence.filter((item) => item.requirementIds.includes(id) || item.requirementIds.some((sourceId) => sourceRequirementIds.includes(sourceId))).map((item) => item.sourceId);
      const existing = seen.get(id);
      if (existing) {
        existing.authoritativeEvidenceIds = Array.from(new Set([...existing.authoritativeEvidenceIds, ...evidenceIds]));
        continue;
      }
      seen.set(id, { id, version: 1, classification, statement, authoritativeEvidenceIds: evidenceIds, sourceRequirementIds, lineage: { supersedesId: null, mergedFromIds: [] } });
    }
  }
  return [...seen.values()];
}

function blockReferences(block: ProposalBlock): { requirementIds: string[]; evidenceIds: string[]; statuses: string[]; text: string } {
  switch (block.type) {
    case "paragraph": return { requirementIds: block.requirementIds, evidenceIds: block.evidenceIds, statuses: [], text: block.text };
    case "bullets": return { requirementIds: block.requirementIds, evidenceIds: block.evidenceIds, statuses: [], text: block.items.join(" ") };
    case "table": return { requirementIds: block.requirementIds, evidenceIds: block.evidenceIds, statuses: [], text: [block.title ?? "", ...block.headers, ...block.rows.flat()].join(" ") };
    case "requirements": return { requirementIds: block.items.map((item) => item.id), evidenceIds: block.items.flatMap((item) => item.evidenceIds), statuses: block.items.map((item) => item.status), text: block.items.map((item) => `${item.requirement} ${item.response}`).join(" ") };
    case "risks": return { requirementIds: [], evidenceIds: block.items.flatMap((item) => item.evidenceIds), statuses: [], text: block.items.map((item) => `${item.risk} ${item.impact} ${item.mitigation}`).join(" ") };
    case "milestones": return { requirementIds: [], evidenceIds: block.items.flatMap((item) => item.evidenceIds), statuses: [], text: block.items.flatMap((item) => [item.phase, item.timing, ...item.deliverables, ...item.dependencies]).join(" ") };
    case "assumptions": return { requirementIds: [], evidenceIds: block.items.flatMap((item) => item.evidenceIds), statuses: block.items.map((item) => item.category), text: block.items.map((item) => item.statement).join(" ") };
    case "commercial": return { requirementIds: [], evidenceIds: [], statuses: [], text: block.pendingReason ?? block.tables.map((item) => item.title).join(" ") };
  }
}

/**
 * Makes the manager's coverage decision authoritative in structured requirement
 * blocks. Generated statuses describe the draft; saved mappings describe the
 * reviewed proposal and must not leave a stale `excluded` value behind.
 */
export function applyRequirementMappingDecisions(
  proposal: ProposalDraft,
  requirements: NormalizedRequirement[],
  overrides: Record<string, RequirementSectionOverride>,
): ProposalDraft {
  const output = structuredClone(proposal);
  const decisionByAlias = new Map<string, RequirementResolution>();
  for (const requirement of requirements) {
    const decision = overrides[requirement.id]?.resolution;
    if (!decision || decision === "unresolved") continue;
    for (const id of [requirement.id, ...requirement.sourceRequirementIds]) decisionByAlias.set(id, decision);
  }
  for (const section of Object.values(output)) {
    section.blocks = (section.blocks ?? []).map((block): ProposalBlock => {
      if (block.type !== "requirements") return block;
      return {
        ...block,
        items: block.items.map((item) => {
          const decision = decisionByAlias.get(item.id);
          if (decision === "excluded") return { ...item, status: "excluded" as const };
          if (decision === "addressed" && item.status === "excluded") return { ...item, status: "proposed" as const };
          return item;
        }),
      };
    });
  }
  return output;
}

function excerpt(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length <= 320 ? compact : `${compact.slice(0, 317)}...`;
}

const commitmentPattern = /\b(shall|will|guarantee(?:s|d)?|commit(?:s|ted|ment|ments)?|ensure(?:s|d)?|certif(?:y|ies|ied)|has delivered|proven)\b/i;
const supplierScopePattern = /\b(?:we|the supplier)\s+(?:exclude|excludes|will not|shall not)\b|\b(?:is|are)\s+out of scope\b/i;
const ambiguityPattern = /\b(tbd|tbc|to be confirmed|to be agreed|subject to clarification|as appropriate|where possible)\b/i;
const measurableOutcomePattern = /\b(?:reduce|decrease|improve|increase|save|saving|achieve|deliver|target)\w*\b[^.!?]{0,80}\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)?\s*%[^.!?]{0,80}\b(?:reduction|improvement|increase|saving|uptake|adoption|utilization|satisfaction)\b/i;

function evidenceAuthority(documentType: string | undefined): "supplier" | "client" | "other" {
  const type = documentType?.toLowerCase() ?? "";
  if (/knowledge|company|commercial|approved|manager_authorization/.test(type)) return "supplier";
  if (/client|rfp|tender|requirement/.test(type)) return "client";
  return "other";
}

export function classifyProposalClaim(text: string, sectionTitle = "", statuses: string[] = []): ClaimClass {
  if (statuses.includes("assumption") || /^\s*explicit assumption\s*:/i.test(text) || /\bsubject to (?:validation|confirmation|agreement)\b/i.test(text)) return "assumption_or_dependency";
  if (/\b(?:proposed solution|proposed approach|proposed architecture|solution design)\b/i.test(text) && /\b(?:designed|intended|evaluated|assessed|address|support|align|respond)\w*\b/i.test(text) && !/\bguarantee|\bcommit(?:s|ted)?\b/i.test(text)) return "proposed_approach";
  const clientActor = /\b(?:northstar|the client|client|customer|buyer|the rfp|rfp|tender)\b/i;
  if (clientActor.test(text) && /\b(?:requires?|requests?|mandates?|specifies?|defines?|sets?|targets?|must|shall)\b/i.test(text)) return "client_requirement";
  if (clientActor.test(text) && /\b(?:identifies?|describes?|states?|lists?|notes?|recognizes?)\b/i.test(text)) return "client_context";
  if (/commercial|pricing|cost/i.test(sectionTitle) && (commitmentPattern.test(text) || /\b(?:price|fee|rate|discount|margin)\b/i.test(text))) return "commercial_commitment";
  if (supplierScopePattern.test(text) || commitmentPattern.test(text)) return "supplier_commitment";
  return "neutral";
}

export function evaluateLegacyProposalQuality(options: {
  requirements: NormalizedRequirement[];
  proposal: ProposalDraft;
  evidence: EvidenceReference[];
  requirementSectionOverrides?: Record<string, RequirementSectionOverride>;
  qualityFindingResolutions?: Record<string, QualityFindingResolution>;
  generatedAt?: string;
  deterministicOnly?: boolean;
}): ProposalQualityReport {
  const evidenceById = new Map(options.evidence.map((item) => [item.sourceId, item]));
  const usage = new Map<string, { sections: Set<string>; evidence: Set<string>; statuses: Set<string> }>();
  const findings: QualityFinding[] = [];
  const addFinding = (finding: Omit<QualityFinding, "id" | "previousResolutionAttempt">) => {
    const normalizedFinding = {
      ...finding,
      requirementIds: [...new Set(finding.requirementIds)],
      evidenceIds: [...new Set(finding.evidenceIds)],
      sectionKeys: [...new Set(finding.sectionKeys)],
    };
    const fingerprint = stableId(
      "QFF", normalizedFinding.code, normalizedFinding.sectionKeys.join(","), normalizedFinding.offendingExcerpt ?? "",
      normalizedFinding.requirementIds.join(","), normalizedFinding.evidenceIds.join(","),
    );
    const semanticKey = stableId(
      "QFS", normalizedFinding.code, normalizedFinding.sectionKeys.join(","),
      normalizedFinding.requirementIds.join(","), normalizedFinding.evidenceIds.join(","),
    );
    const id = stableId(
      "QF", normalizedFinding.code, normalizedFinding.sectionKeys.join(","), normalizedFinding.blockLocation ?? "",
      normalizedFinding.requirementIds.join(","), normalizedFinding.evidenceIds.join(","),
    );
    const directPrior = options.qualityFindingResolutions?.[id];
    const prior = directPrior && (!directPrior.findingFingerprint || directPrior.findingFingerprint === fingerprint)
      ? directPrior
      : Object.values(options.qualityFindingResolutions ?? {}).find((item) => item.findingFingerprint === fingerprint)
        ?? Object.values(options.qualityFindingResolutions ?? {}).find((item) => item.semanticKey === semanticKey);
    const previousResolutionAttempt = prior && !["unresolved", "acknowledge_warning", "manager_authorize"].includes(prior.action)
      ? `Revision attempted but finding remains (${prior.action.replace(/_/g, " ")}${prior.note.trim() ? `: ${prior.note.trim()}` : ""}).`
      : null;
    findings.push({ ...normalizedFinding, id, fingerprint, semanticKey, previousResolutionAttempt });
  };

  const inspectMaterial = (
    sectionKey: string,
    sectionTitle: string,
    location: string,
    refs: { requirementIds: string[]; evidenceIds: string[]; statuses: string[]; text: string },
  ) => {
    const claimClass = classifyProposalClaim(refs.text, sectionTitle, refs.statuses);
    for (const evidenceId of refs.evidenceIds) {
      if (!evidenceById.has(evidenceId)) addFinding({
        severity: "blocking", code: "invalid_evidence", message: `Section ${sectionTitle} references unknown evidence ${evidenceId}.`,
        requirementIds: refs.requirementIds, evidenceIds: [evidenceId], sectionKeys: [sectionKey], blockLocation: location,
        offendingExcerpt: excerpt(refs.text), evidenceRejectionReason: `Evidence ${evidenceId} is not present in the authoritative evidence catalog.`,
      });
    }
    if (!options.deterministicOnly && ["supplier_commitment", "commercial_commitment"].includes(claimClass)) {
      const evidenceTypes = refs.evidenceIds.map((id) => evidenceById.get(id)?.documentType ?? "unknown");
      const authorized = refs.evidenceIds.some((id) => /knowledge|company|commercial|approved/i.test(evidenceById.get(id)?.documentType ?? ""));
      if (!authorized) addFinding({
        severity: "blocking", code: "unsupported_claim", message: `Material supplier commitment or scope decision in ${sectionTitle} has no authorized supplier or commercial origin.`,
        requirementIds: refs.requirementIds, evidenceIds: refs.evidenceIds, sectionKeys: [sectionKey], blockLocation: location,
        offendingExcerpt: excerpt(refs.text),
        evidenceRejectionReason: refs.evidenceIds.length
          ? `Referenced evidence types (${[...new Set(evidenceTypes)].join(", ")}) establish context or client requirements, not supplier authority to make this commitment.`
          : "No authoritative supplier, approved company-knowledge, or commercial evidence is cited.",
      });
    }
    if (!options.deterministicOnly && !["client_requirement", "client_context", "proposed_approach", "assumption_or_dependency"].includes(claimClass) && measurableOutcomePattern.test(refs.text)) {
      const authorized = refs.evidenceIds.some((id) => evidenceAuthority(evidenceById.get(id)?.documentType) === "supplier");
      if (!authorized) addFinding({
        severity: "blocking", code: "unsupported_claim", message: `Measurable benefit target in ${sectionTitle} has no authorized supplier or commercial origin.`,
        requirementIds: refs.requirementIds, evidenceIds: refs.evidenceIds, sectionKeys: [sectionKey], blockLocation: location,
        offendingExcerpt: excerpt(refs.text),
        evidenceRejectionReason: "A numeric outcome target must cite approved supplier/commercial evidence or be stated as an explicit assumption subject to validation.",
      });
    }
    if (ambiguityPattern.test(refs.text)) addFinding({
      severity: "warning", code: "ambiguity", message: `Ambiguous or unresolved wording remains in ${sectionTitle}.`,
      requirementIds: refs.requirementIds, evidenceIds: refs.evidenceIds, sectionKeys: [sectionKey], blockLocation: location,
      offendingExcerpt: excerpt(refs.text), evidenceRejectionReason: null,
    });
  };

  for (const [sectionKey, section] of Object.entries(options.proposal)) {
    for (const [blockIndex, block] of (section.blocks ?? []).entries()) {
      const refs = blockReferences(block);
      const location = `${sectionKey}.blocks[${blockIndex}]`;
      if (block.type === "risks") {
        // Risk statements describe possible events; mitigations describe planned
        // responses. Inspecting the whole table as one sentence can make a
        // qualified mitigation look like an unqualified commitment.
        for (const item of block.items) {
          inspectMaterial(sectionKey, section.title, location, {
            requirementIds: [], evidenceIds: item.evidenceIds, statuses: [],
            text: `${item.risk} ${item.impact}`,
          });
          inspectMaterial(sectionKey, section.title, location, {
            requirementIds: [], evidenceIds: item.evidenceIds,
            statuses: /^\s*explicit assumption\s*:/i.test(item.mitigation) ? ["assumption"] : [],
            text: item.mitigation,
          });
        }
      } else {
        inspectMaterial(sectionKey, section.title, location, refs);
      }
      for (const requirementId of refs.requirementIds) {
        const current = usage.get(requirementId) ?? { sections: new Set(), evidence: new Set(), statuses: new Set() };
        current.sections.add(sectionKey); refs.evidenceIds.forEach((id) => current.evidence.add(id)); refs.statuses.forEach((status) => current.statuses.add(status)); usage.set(requirementId, current);
      }
    }
    if (section.content?.trim()) inspectMaterial(sectionKey, section.title, `${sectionKey}.content`, { requirementIds: [], evidenceIds: [], statuses: [], text: section.content });
  }

  for (const [requirementId, record] of usage) {
    if (record.statuses.has("excluded") && (record.statuses.has("confirmed") || record.statuses.has("proposed"))) {
      addFinding({ severity: "blocking", code: "contradiction", message: `${requirementId} is both excluded and committed/proposed.`, requirementIds: [requirementId], evidenceIds: [...record.evidence], sectionKeys: [...record.sections], blockLocation: null, offendingExcerpt: null, evidenceRejectionReason: null });
    }
  }

  const coverage = options.requirements.map((requirement): RequirementCoverageRow => {
    const aliases = Array.from(new Set([requirement.id, ...requirement.sourceRequirementIds]));
    const aliasKeys = new Set(aliases.map(requirementAliasKey));
    const matchedRecords = [...usage.entries()]
      .filter(([id]) => aliases.includes(id) || aliasKeys.has(requirementAliasKey(id)))
      .map(([, item]) => item);
    const sections = new Set(matchedRecords.flatMap((item) => [...item.sections]));
    const evidenceIds = new Set(matchedRecords.flatMap((item) => [...item.evidence]));
    const statuses = new Set(matchedRecords.flatMap((item) => [...item.statuses]));
    const override = options.requirementSectionOverrides?.[requirement.id];
    if (override?.sectionKey && options.proposal[override.sectionKey]) sections.add(override.sectionKey);
    const resolution: RequirementResolution = override?.resolution
      ?? (statuses.has("excluded") ? "excluded" : sections.size ? "addressed" : "unresolved");
    if (requirement.classification === "mandatory" && resolution === "unresolved") addFinding({ severity: "blocking", code: "requirement_unresolved", message: `Mandatory requirement ${requirement.id} is neither addressed nor explicitly excluded.`, requirementIds: [requirement.id], evidenceIds: requirement.authoritativeEvidenceIds, sectionKeys: [], blockLocation: null, offendingExcerpt: excerpt(requirement.statement), evidenceRejectionReason: null });
    const reportedEvidenceIds = evidenceIds.size ? [...evidenceIds] : requirement.authoritativeEvidenceIds;
    const authorities = new Set(reportedEvidenceIds.map((id) => evidenceAuthority(evidenceById.get(id)?.documentType)));
    const evidenceStatus = authorities.has("supplier") ? "supplier_evidence" : authorities.has("client") ? "client_requirement_only" : "none";
    return { requirementId: requirement.id, classification: requirement.classification, statement: requirement.statement, resolution, proposalSectionKeys: [...sections], evidenceIds: reportedEvidenceIds, evidenceStatus };
  });
  const deduplicatedFindings = [...new Map(findings.map((item) => [item.id, item])).values()];
  const fingerprintCounts = new Map<string, number>();
  for (const finding of deduplicatedFindings) {
    if (finding.fingerprint) fingerprintCounts.set(finding.fingerprint, (fingerprintCounts.get(finding.fingerprint) ?? 0) + 1);
  }
  const uniqueFindings = deduplicatedFindings.filter((finding) => {
    const direct = options.qualityFindingResolutions?.[finding.id];
    const candidate = direct && (!direct.findingFingerprint || direct.findingFingerprint === finding.fingerprint)
      ? direct
      : (finding.fingerprint && fingerprintCounts.get(finding.fingerprint) === 1
        ? Object.values(options.qualityFindingResolutions ?? {}).find((item) => item.findingFingerprint === finding.fingerprint)
        : undefined);
    const resolution = candidate && (!candidate.findingFingerprint || candidate.findingFingerprint === finding.fingerprint) ? candidate : undefined;
    if (!resolution) return true;
    if (finding.severity !== "blocking" && resolution.action === "acknowledge_warning") return false;
    return !(finding.code === "unsupported_claim" && resolution.action === "manager_authorize" && resolution.note.trim());
  });
  const count = (severity: QualitySeverity) => uniqueFindings.filter((item) => item.severity === severity).length;
  return {
    generatedAt: options.generatedAt ?? new Date().toISOString(), blocking: count("blocking") > 0,
    summary: { blocking: count("blocking"), warning: count("warning"), suggestion: count("suggestion"), requirements: coverage.length, addressed: coverage.filter((item) => item.resolution === "addressed").length, excluded: coverage.filter((item) => item.resolution === "excluded").length },
    coverage, findings: uniqueFindings,
  };
}

/** Current gate: deterministic foundation plus a content-bound semantic assessment. */
export function evaluateProposalQuality(options: Parameters<typeof evaluateLegacyProposalQuality>[0] & { semanticReview?: ClaimReview }): ProposalQualityReport {
  const base = evaluateLegacyProposalQuality({ ...options, deterministicOnly: true });
  const findings = [...base.findings];
  const review = options.semanticReview;
  const pending: ReturnType<typeof claimPassages> = [];
  const reviewedPassages: Array<{ passage: ReturnType<typeof claimPassages>[number]; review: NonNullable<ClaimReview>["passages"][number] }> = [];
  const allPassages = claimPassages(options.proposal);
  for (const passage of allPassages) {
    const reviewed = review?.policyVersion === CLAIM_POLICY_VERSION
      ? review.passages.find(p => p.location === passage.location && p.basis === passageBasis(passage, options.evidence)) : undefined;
    if (!reviewed) {
      pending.push(passage);
      continue;
    }
    reviewedPassages.push({ passage, review: reviewed });
  }
  const coverageComplete = Boolean(review?.policyVersion === CLAIM_POLICY_VERSION && !review.incomplete && pending.length === 0);
  const uncertainPassages = coverageComplete ? reviewedPassages.map(item => ({
    ...item,
    uncertainClaims: item.review.claims.filter(isClassificationUncertain),
  })).filter(item => item.uncertainClaims.length > 0) : [];
  const semanticComplete = coverageComplete && uncertainPassages.length === 0;
  if (coverageComplete) for (const { passage, review: passageReview } of reviewedPassages) {
    for (const claim of passageReview.claims) {
      if (isClassificationUncertain(claim)) continue;
      const decision = claimDecision(claim, options.evidence, options.generatedAt?.slice(0, 10));
      if (!decision.blocked) continue;
      findings.push({ id: `QF-${signature([claim.id, passage.location, claim.start, claim.end]).slice(0, 24)}`, code: "unsupported_claim", severity: "blocking", message: decision.reason, reasonCode: decision.reasonCode, requirementIds: passage.requirementIds, evidenceIds: claim.supportedEvidenceIds, sectionKeys: [passage.sectionKey], blockLocation: passage.location, offendingExcerpt: claim.quote, evidenceRejectionReason: claim.explanation, issueKey: signature([claim.actor.trim().toLowerCase(), claim.subject.trim().toLowerCase(), claim.predicate.trim().toLowerCase(), claim.classification, claim.obligationOwner]), claimId: claim.id, claimStart: claim.start, claimEnd: claim.end, targetText: passage.text, targetFingerprint: signature(passage.text), fingerprint: claim.fingerprint, semanticKey: claim.id });
    }
  }
  if (pending.length) {
    const exhausted = new Set(review?.exhaustedLocations ?? []);
    const exhaustedCount = pending.filter(passage => exhausted.has(passage.location)).length;
    findings.push({
      id: `QF-${signature(["semantic-review-pending", pending.map(passage => passageBasis(passage, options.evidence))]).slice(0, 24)}`,
      code: "semantic_review_required", severity: "blocking",
      message: exhaustedCount
        ? `Semantic review could not complete for ${exhaustedCount} of ${pending.length} pending passages after the retry limit. Evaluator recovery is required; these are not manager decisions.`
        : `Semantic review is incomplete for ${pending.length} proposal passages. Manager findings remain unpublished.`,
      sectionKeys: [...new Set(pending.map(passage => passage.sectionKey))],
      requirementIds: [...new Set(pending.flatMap(passage => passage.requirementIds))],
      evidenceIds: [...new Set(pending.flatMap(passage => passage.evidenceIds))],
      semanticKey: "semantic-review-pending",
    });
  }
  for (const { passage, review: passageReview, uncertainClaims } of uncertainPassages) findings.push({
    id: `QF-${signature(["semantic-classification-required", passage.location, passageReview.basis]).slice(0, 24)}`,
    code: "semantic_classification_required", severity: "blocking",
    message: "Automated classification did not converge for this passage. Replace it with final, unambiguous client-facing text or remove it.",
    sectionKeys: [passage.sectionKey], requirementIds: passage.requirementIds, evidenceIds: passage.evidenceIds,
    blockLocation: passage.location, offendingExcerpt: passage.text,
    evidenceRejectionReason: [...new Set(uncertainClaims.map(claim => claim.explanation))].join(" "),
    claimId: uncertainClaims[0].id, claimStart: 0, claimEnd: passage.text.length, targetText: passage.text,
    targetFingerprint: signature(passage.text), fingerprint: signature([passageReview.basis, "semantic-classification-required"]),
    semanticKey: `classification:${passage.location}`,
  });
  const finalFindings = [...new Map(findings.map(finding => [`${finding.code}:${finding.semanticKey ?? finding.id}:${finding.fingerprint ?? finding.message}:${finding.blockLocation ?? ''}:${finding.claimStart ?? ''}:${finding.claimEnd ?? ''}`, finding])).values()];
  const blocking = finalFindings.filter(f => f.severity === "blocking").length;
  const failed = review?.exhaustedLocations?.length ?? 0;
  const needsHumanReview = coverageComplete && uncertainPassages.length > 0;
  const semanticReviewStatus = review ? {
    status: (semanticComplete ? "complete" : needsHumanReview ? "needs_human_review" : failed ? "failed" : "running") as "running" | "complete" | "needs_human_review" | "failed",
    total: allPassages.length, reviewed: reviewedPassages.length, pending: pending.length, failed,
    message: semanticComplete ? "Semantic review is complete and manager findings are stable." : needsHumanReview ? `${uncertainPassages.length} passages require explicit human replacement or removal; all other manager findings are stable.` : failed ? `Semantic review failed for ${failed} passages; manager findings remain unpublished.` : `Semantic review is processing ${pending.length} remaining passages; manager findings remain unpublished.`,
  } : undefined;
  return { ...base, policyVersion: CLAIM_POLICY_VERSION, claimReview: review, semanticReviewStatus, findings: finalFindings, blocking: blocking > 0, summary: { ...base.summary, blocking } };
}
