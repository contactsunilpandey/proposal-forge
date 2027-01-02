import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CLAIM_POLICY_VERSION, CLAIM_REVIEW_CONTRACT_VERSION, claimPassages, completeClaimReview, isBareStructuralLabel, passageBasis, validatePassageReview, reviewClaims, claimDecision, signature, type ClaimAssessment, type ClaimReview, type ClaimReviewInput } from "./claim-review";
import { evaluateProposalQuality } from "./quality-gate";
import { applyDeterministicQualityResolutions, advanceQualityRevalidationAttempts } from "./quality-resolution";
import { finalizeProposalDraft } from "./proposal-quality";
import type { EvidenceReference } from "./structured-content";
import type { ProposalDraft } from "@/lib/workflow/state";
import { introducesRisk, reviewEscalation } from "./claim-convergence";
import { managerQualityFindings, pendingSemanticPassageCount, substantiveBlockingCount } from "./quality-actions";

const cases = JSON.parse(readFileSync(resolve("tests/fixtures/release3-claim-policy-fixtures.json"), "utf8")).cases as Array<{ id: string; text: string; expectedClaimClass: ClaimAssessment["classification"]; expectedUnsupportedMaterialClaimBlock: boolean; evidence: EvidenceReference[]; requirementIds: string[]; reason: string }>;
// Golden semantic judgements are distinct from deterministic authority outcomes.
// These mocks test policy consumption, not the accuracy of a paid model.
const unsupported = new Set(["availability-guarantee", "unsupported-proven", "mixed-requirement-proven", "future-contractual-exclusion", "invented-price", "invented-date", "unsupported-certification", "unsupported-credential", "unsupported-capability", "unsupported-indemnity", "assumption-laundering", "irrelevant-approved-evidence"]);
const stronger = new Set(["availability-strengthened", "availability-maintenance-removed", "integration-invented-scope"]);
const draft = (text: string, evidence: EvidenceReference[] = []): ProposalDraft => ({ scope: { title: "Scope", evidence, blocks: [{ type: "paragraph", text, evidenceIds: evidence.map(e => e.sourceId), requirementIds: ["REQ-FIXTURE-1"] }] } });
const assessment = (text: string, overrides: Partial<ClaimAssessment> = {}): ClaimAssessment => ({ quote: text, classification: "supplier_commitment", obligationOwner: "supplier", actor: "supplier", subject: "availability", predicate: "guarantee", modality: "guaranteed", material: true, materialTerms: ["99.9%"], supportedEvidenceIds: [], sourceEntailsClaim: false, materiallyStrengthened: false, confidence: 0.99, explanation: "No applicable guarantee authority.", previousClaimId: null, ...overrides });

describe("Roadmap v1.1 classification-aware authority", () => {
  it("covers a large draft within the bounded run when only individual responses are available", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 424 }, (_, i) => `Review topic number ${i}.`), evidenceIds: [], requirementIds: [] }] } };
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "neutral", obligationOwner: "none", material: false, materialTerms: [] })] }));
    const run = await completeClaimReview(proposal, [], reviewer, undefined, { callsPerRound: 32, maximumRounds: 8 });
    expect(run.status).toBe("complete");
    expect(run.review.pendingPassages).toBe(0);
    expect(run.rounds).toBeLessThanOrEqual(8);
    expect(reviewer).toHaveBeenCalledTimes(424);
    await completeClaimReview(proposal, [], reviewer, run.review);
    expect(reviewer).toHaveBeenCalledTimes(424);
  });
  it.each(cases)("$id", async c => {
    const proposal = draft(c.text, c.evidence);
    const reviewer = vi.fn(async () => ({ claims: [assessment(c.text, { classification: c.expectedClaimClass, material: c.id !== "client-dependency", materialTerms: [], supportedEvidenceIds: unsupported.has(c.id) ? [] : c.evidence.map(e => e.sourceId), sourceEntailsClaim: !unsupported.has(c.id), materiallyStrengthened: stronger.has(c.id), explanation: c.reason })] }));
    const semanticReview = await reviewClaims(proposal, c.evidence, reviewer);
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: c.evidence, semanticReview, generatedAt: "2026-09-08T00:00:00Z" });
    expect(report.findings.some(f => f.code === "unsupported_claim" && f.severity === "blocking")).toBe(c.expectedUnsupportedMaterialClaimBlock);
    expect(report.findings.some(f => f.code === "semantic_review_required")).toBe(false);
  });

  it("rejects incomplete or fabricated semantic coverage and unrelated evidence", () => {
    const passage = claimPassages(draft("RFP requires integration. We guarantee zero downtime."))[0];
    expect(() => validatePassageReview(passage, [], { claims: [assessment("RFP requires integration.")] })).toThrow(/full passage/);
    expect(() => validatePassageReview(passage, [], { claims: [assessment(passage.text, { supportedEvidenceIds: ["invented"] })] })).toThrow(/outside/);
    expect(() => validatePassageReview(passage, [], { claims: [assessment("safe replacement")] })).toThrow(/changed/);
  });

  it("keeps source text and edit offsets under application control for new model responses", () => {
    const passage = claimPassages(draft("The proposed response addresses the requirement."))[0];
    const { quote: _quote, ...meaning } = assessment(passage.text, { classification: "proposed_response", sourceEntailsClaim: true, proposalFidelity: "faithful" });
    const reviewed = validatePassageReview(passage, [], { claims: [meaning] });
    expect(reviewed.claims[0]).toMatchObject({ quote: passage.text, start: 0, end: passage.text.length });
    expect(() => validatePassageReview(passage, [], { claims: [meaning, meaning] })).toThrow();
  });

  it("permits omitted formatting markers but never omitted material values", () => {
    const formatted = claimPassages(draft("- Client requirement. [EV-1]\n- Proposed response."))[0];
    expect(validatePassageReview(formatted, [], { claims: [
      assessment("Client requirement.", { classification: "client_requirement" }),
      assessment("Proposed response.", { classification: "proposed_response" }),
    ] }).claims).toHaveLength(2);
    const material = claimPassages(draft("Availability is 99.9% required."))[0];
    expect(() => validatePassageReview(material, [], { claims: [assessment("Availability is"), assessment("required.")] })).toThrow(/omitted/);
  });

  it("blocks missing and stale reviews rather than inferring authority", async () => {
    const proposal = draft("We guarantee 99.9% availability.");
    const semanticReview = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text)] }));
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [] }).findings[0].code).toBe("semantic_review_required");
    const changed = draft("We guarantee 99.99% availability.");
    expect(evaluateProposalQuality({ requirements: [], proposal: changed, evidence: [], semanticReview }).findings[0].code).toBe("semantic_review_required");
  });

  it("withholds provisional semantic blockers until every passage is assessed", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: ["We guarantee availability.", "Pending response."], evidenceIds: [], requirementIds: [] }] } };
    const firstPassage = claimPassages(proposal)[0];
    const partial = await reviewClaims({ scope: { ...proposal.scope, blocks: [{ type: "bullets", items: [firstPassage.text], evidenceIds: [], requirementIds: [] }] } }, [], async p => ({ claims: [assessment(p.text)] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: { ...partial, incomplete: true, totalPassages: 2, reviewedPassages: 1, pendingPassages: 1 } });
    expect(report.findings.filter(f => f.code === "unsupported_claim")).toHaveLength(0);
    expect(report.findings.filter(f => f.code === "semantic_review_required")).toHaveLength(1);
    expect(substantiveBlockingCount(report)).toBe(0);
  });

  it("does not let a saved note or generic approved evidence authorize a guarantee", async () => {
    const proposal = draft("We guarantee availability.");
    const semanticReview = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text)] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview });
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview, qualityFindingResolutions: { [report.findings[0].id]: { action: "manager_authorize", note: "Approved" } } }).blocking).toBe(true);
    expect(claimDecision(semanticReview.passages[0].claims[0], []).blocked).toBe(true);
  });

  it("allows an exact client-owned dependency from client evidence but blocks the same wording as supplier-owned", async () => {
    const evidence = [{ sourceId: "EV-1", documentType: "client_rfp", fileName: "rfp.docx", excerpt: "The client will provide access to the ERP.", requirementIds: ["REQ-1"] }] as EvidenceReference[];
    const clientOwned = assessment("The client will provide access to the ERP.", { classification: "assumption_dependency", obligationOwner: "client", supportedEvidenceIds: ["EV-1"], sourceEntailsClaim: true });
    const supplierOwned = { ...clientOwned, obligationOwner: "supplier" as const };
    expect(claimDecision(validatePassageReview(claimPassages(draft(clientOwned.quote, evidence))[0], evidence, { claims: [clientOwned] }).claims[0], evidence).blocked).toBe(false);
    expect(claimDecision(validatePassageReview(claimPassages(draft(supplierOwned.quote, evidence))[0], evidence, { claims: [supplierOwned] }).claims[0], evidence).blocked).toBe(true);
  });

  it("rejects a strengthened number even if the semantic reviewer misses the difference", async () => {
    const c = cases.find(c => c.id === "availability-strengthened")!;
    const proposal = draft(c.text, c.evidence);
    const review = await reviewClaims(proposal, c.evidence, async p => ({ claims: [assessment(p.text, { classification: "proposed_response", materialTerms: ["99.99% availability"], sourceEntailsClaim: true, supportedEvidenceIds: c.evidence.map(e => e.sourceId), materiallyStrengthened: false })] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: c.evidence, semanticReview: review });
    expect(report.findings[0].message).toContain("numeric value");
  });

  it("does not treat requirement identifiers or numbered labels as material values", async () => {
    const evidence = [{ sourceId: "EV-1", documentType: "client_rfp", fileName: "rfp.docx", excerpt: "The audit history requirement applies.", requirementIds: ["REQ-F004"] }] as EvidenceReference[];
    const proposal = draft("4. Audit history responds to REQ-F004.", evidence);
    const review = await reviewClaims(proposal, evidence, async p => ({ claims: [assessment(p.text, { classification: "proposed_response", materialTerms: ["audit history", "REQ-F004"], sourceEntailsClaim: true, supportedEvidenceIds: ["EV-1"] })] }));
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence, semanticReview: review }).findings.some(f => f.message.includes("numeric value"))).toBe(false);
  });

  it("classifies table phase and requirement-id cells structurally without a model call", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "table", title: null, headers: ["Phase", "Requirement ID"], rows: [["Discovery", "REQ-N001"]], evidenceIds: [], requirementIds: [] }] } };
    const reviewer = vi.fn();
    const review = await reviewClaims(proposal, [], reviewer);
    expect(review.passages).toHaveLength(4);
    expect(review.passages.every(p => p.claims[0].classification === "neutral" && p.claims[0].material === false)).toBe(true);
    expect(reviewer).not.toHaveBeenCalled();
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: review }).blocking).toBe(false);
  });
});

describe("Exact replacement and convergence", () => {
  it("keeps atomic replacement verbatim, metadata, and final preparation through revalidation", async () => {
    const proposal = draft("Client context. We guarantee availability.");
    const semanticReview = await reviewClaims(proposal, [], async () => ({ claims: [assessment("Client context.", { classification: "neutral", material: false }), assessment("We guarantee availability.")] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview });
    const finding = report.findings[0];
    const replacement = "The availability response requires review.  Preserve this spacing.";
    const resolutions = { [finding.id]: { action: "revise" as const, note: "", replacementText: replacement, findingFingerprint: finding.fingerprint } };
    const edited = applyDeterministicQualityResolutions(proposal, report, resolutions);
    const text = `Client context. ${replacement}`;
    expect(edited.scope.blocks?.[0]).toMatchObject({ text, requirementIds: ["REQ-FIXTURE-1"] });
    expect(finalizeProposalDraft(edited)).toEqual(edited);
    expect(JSON.parse(JSON.stringify(edited))).toEqual(edited);
    expect(evaluateProposalQuality({ requirements: [], proposal: edited, evidence: [], semanticReview }).blocking).toBe(true);
    expect(edited.scope.blocks?.[0]).toMatchObject({ text });
    expect(() => applyDeterministicQualityResolutions(edited, report, resolutions)).toThrow(/changed/);
  });

  it("rejects conflicting replacements but deduplicates equal decisions", async () => {
    const proposal = draft("We guarantee availability.");
    const semanticReview = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text)] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview });
    const first = report.findings[0], second = { ...first, id: "second" };
    const input = { ...report, findings: [first, second] };
    expect(() => applyDeterministicQualityResolutions(proposal, input, { [first.id]: { action: "revise", note: "Client requirement." }, second: { action: "revise", note: "Different text." } })).toThrow(/Conflicting/);
    const equal = applyDeterministicQualityResolutions(proposal, input, { [first.id]: { action: "revise", note: "Client requirement." }, second: { action: "revise", note: "Client requirement." } });
    expect(equal.scope.blocks?.[0]).toMatchObject({ text: "Client requirement." });
  });

  it("preserves lineage over paraphrase/move and fingerprints changed material terms", async () => {
    const proposal = draft("We guarantee 99.9% availability.");
    const first = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text)] }));
    const c = first.passages[0].claims[0];
    const moved = { delivery: { ...draft("Availability is guaranteed at 99.99%.").scope } };
    const next = await reviewClaims(moved, [], async p => ({ claims: [assessment(p.text, { materialTerms: ["99.99%"] })] }), first);
    expect(next.passages[0].claims[0].id).toBe(c.id);
    expect(next.passages[0].claims[0].fingerprint).not.toBe(c.fingerprint);
    const attempts = advanceQualityRevalidationAttempts({ [c.id]: 1 }, [c.id, c.id], 2);
    expect(attempts[c.id]).toBe(2);
    expect(() => advanceQualityRevalidationAttempts(attempts, [c.id])).toThrow(/manual review/);
    expect(() => validatePassageReview(claimPassages(moved)[0], [], { claims: [assessment(claimPassages(moved)[0].text, { previousClaimId: c.id, subject: "unrelated credential" })] }, [c])).toThrow(/different obligation/);
  });

  it("gives repeated obligations stable lineage before either occurrence has history", async () => {
    const text = "We guarantee 99.9% availability.";
    const proposal: ProposalDraft = {
      scope: draft(text).scope,
      delivery: { ...draft(text).scope, title: "Delivery" },
    };
    const review = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text)] }));
    expect(review.passages).toHaveLength(2);
    expect(review.passages[0].claims[0].id).toBe(review.passages[1].claims[0].id);
    expect(review.passages[0].location).not.toBe(review.passages[1].location);
  });

  it("reuses an unchanged assessment without another model call", async () => {
    const proposal = draft("We guarantee availability.");
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text)] }));
    const first = await reviewClaims(proposal, [], reviewer);
    expect(await reviewClaims(proposal, [], reviewer, first)).toEqual(first);
    expect(reviewer).toHaveBeenCalledTimes(1);
  });

  it("reviews many independent passages in one validated batch", async () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 40 }, (_, i) => `Item ${i + 1}.`), evidenceIds: [], requirementIds: [] }] },
    };
    const single = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "neutral", material: false })] })) as Parameters<typeof reviewClaims>[2];
    single.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) }));
    const review = await reviewClaims(proposal, [], single);
    expect(review.passages).toHaveLength(40);
    expect(single.batch).toHaveBeenCalledTimes(5);
    expect(single).not.toHaveBeenCalled();
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: review }).blocking).toBe(false);
  });

  it("counts shared evidence once when constructing batches", async () => {
    const shared = { sourceId: "EV-SHARED", documentType: "client_rfp", fileName: "rfp.docx", excerpt: "A".repeat(5000), version: 1 } as EvidenceReference;
    const proposal: ProposalDraft = {
      scope: { title: "Scope", evidence: [shared], blocks: [{ type: "bullets", items: Array.from({ length: 32 }, (_, i) => `Response ${i + 1}.`), evidenceIds: [shared.sourceId], requirementIds: [] }] },
    };
    const reviewer = vi.fn() as unknown as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) }));
    const review = await reviewClaims(proposal, [shared], reviewer);
    expect(review.passages).toHaveLength(32);
    expect(reviewer.batch).toHaveBeenCalledTimes(4);
  });

  it("splits a failed batch without charging every passage a failed attempt", async () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 16 }, (_, i) => `Item ${i + 1}.`), evidenceIds: [], requirementIds: [] }] },
    };
    const reviewer = vi.fn() as unknown as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => {
      if (inputs.length > 4) throw new Error("Batch output was malformed");
      return { reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) };
    });
    const review = await reviewClaims(proposal, [], reviewer);
    expect(review.passages).toHaveLength(16);
    expect(review.incomplete).toBeUndefined();
    expect(review.exhaustedLocations).toBeUndefined();
    expect(reviewer.batch).toHaveBeenCalledTimes(6);
  });

  it("classifies a response-status label from table structure without a model call", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "table", title: null, headers: ["Requirement ID", "Description", "Priority", "Response Status"], rows: [["REQ-1", "Export data", "Medium", "Proposed"]], evidenceIds: [], requirementIds: [] }] } };
    const seen: string[] = [];
    const reviewer = vi.fn(async p => { seen.push(p.text); return { claims: [assessment(p.text, { classification: "neutral", material: false })] }; });
    const review = await reviewClaims(proposal, [], reviewer);
    expect(review.passages).toHaveLength(8);
    expect(seen).not.toContain("Proposed");
  });

  it("recovers checkpoints created by the old batch-wide exhaustion bug", async () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 33 }, (_, i) => `Item ${i + 1}.`), evidenceIds: [], requirementIds: [] }] },
    };
    const extracted = claimPassages(proposal);
    const previous: ClaimReview = {
      policyVersion: CLAIM_POLICY_VERSION,
      passages: [], incomplete: true,
      attempts: Object.fromEntries(extracted.map(passage => [passageBasis(passage, []), 2])),
      exhaustedLocations: extracted.map(passage => passage.location),
    };
    const reviewer = vi.fn() as unknown as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) }));
    const review = await reviewClaims(proposal, [], reviewer, previous);
    expect(review.passages).toHaveLength(33);
    expect(review.incomplete).toBeUndefined();
    expect(review.exhaustedLocations).toBeUndefined();
  });

  it("recovers a mixed saved state without letting exhausted passages strand untouched work", async () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 24 }, (_, i) => `Item ${i + 1}.`), evidenceIds: [], requirementIds: [] }] },
    };
    const extracted = claimPassages(proposal);
    const completed = await reviewClaims({ scope: { ...proposal.scope, blocks: [{ type: "bullets", items: extracted.slice(0, 8).map(p => p.text), evidenceIds: [], requirementIds: [] }] } }, [], async p => ({ claims: [assessment(p.text, { classification: "neutral", material: false })] }));
    const previous: ClaimReview = {
      ...completed,
      incomplete: true,
      totalPassages: 24,
      reviewedPassages: 8,
      pendingPassages: 16,
      attempts: Object.fromEntries(extracted.slice(8, 10).map(passage => [passageBasis(passage, []), 3])),
      exhaustedLocations: extracted.slice(8, 10).map(passage => passage.location),
    };
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "neutral", material: false })] })) as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) }));
    const run = await completeClaimReview(proposal, [], reviewer, previous, { callsPerRound: 1, maximumRounds: 4 });
    expect(run).toMatchObject({ status: "complete", rounds: 1 });
    expect(run.review.passages).toHaveLength(24);
    expect(run.review.exhaustedLocations).toBeUndefined();
  });

  it("keeps prior-claim payloads local and retries malformed batch items individually", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: ["Changed one.", "Changed two."], evidenceIds: [], requirementIds: [] }] } };
    const previousProposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: ["Old one.", "Old two."], evidenceIds: [], requirementIds: [] }] } };
    const previous = await reviewClaims(previousProposal, [], async p => ({ claims: [assessment(p.text, { classification: "neutral", material: false })] }));
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "neutral", material: false })] })) as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: [{ location: inputs[0].passage.location, claims: [assessment(inputs[0].passage.text, { classification: "neutral", material: false })] }] }));
    const review = await reviewClaims(proposal, [], reviewer, previous);
    expect(review.passages).toHaveLength(2);
    expect(reviewer).toHaveBeenCalledTimes(1);
    expect(review.batchDiagnostics).toMatchObject({ missingLocations: 1, invalidPassages: 1, schemaFailures: 0 });
    expect(reviewer.batch).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ passage: expect.objectContaining({ location: "scope.blocks[0].items[0]" }), prior: previous.passages[0].claims }),
      expect.objectContaining({ passage: expect.objectContaining({ location: "scope.blocks[0].items[1]" }), prior: previous.passages[1].claims }),
    ]));
  });

  it("drains successful batches within the expanded fallback capacity and preserves cache", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: Array.from({ length: 40 }, (_, i) => `Item ${i + 1}.`), evidenceIds: [], requirementIds: [] }] } };
    const reviewer = vi.fn() as unknown as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput) => ({ location: input.passage.location, claims: [assessment(input.passage.text, { classification: "neutral", material: false })] })) }));
    const progress: number[] = [];
    const run = await completeClaimReview(proposal, [], reviewer, undefined, { callsPerRound: 1, maximumRounds: 6, onRound: async review => { progress.push(review.reviewedPassages ?? 0); } });
    expect(run).toMatchObject({ status: "complete", rounds: 1 });
    expect(progress).toEqual([40]);
    const repeat = await completeClaimReview(proposal, [], reviewer, run.review);
    expect(repeat).toMatchObject({ status: "complete", rounds: 1 });
    expect(reviewer.batch).toHaveBeenCalledTimes(5);
  });

  it("retries uncertain classifications internally before publishing findings", async () => {
    const proposal = draft("The response addresses the requirement.");
    let invocation = 0;
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "proposed_response", confidence: ++invocation === 1 ? 0.6 : 0.99, sourceEntailsClaim: true })] }));
    const run = await completeClaimReview(proposal, [], reviewer);
    expect(run).toMatchObject({ status: "complete", rounds: 2 });
    expect(reviewer).toHaveBeenCalledTimes(2);
  });

  it("terminates persistent uncertainty in explicit human review", async () => {
    const proposal = draft("Meaning remains uncertain.");
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "unknown", confidence: 0.5 })] }));
    const run = await completeClaimReview(proposal, [], reviewer);
    expect(run).toMatchObject({ status: "needs_human_review", rounds: 3 });
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: run.review });
    expect(report.findings.filter(f => f.code === "semantic_classification_required")).toHaveLength(1);
    expect(substantiveBlockingCount(report)).toBe(0);
    expect(reviewer).toHaveBeenCalledTimes(3);
  });

  it("routes a named classification at calibrated confidence into evidence policy instead of classifier escalation", async () => {
    const proposal = draft("Automation capabilities are proposed without supporting evidence.");
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "proposed_response", confidence: 0.7, sourceEntailsClaim: false })] }));
    const run = await completeClaimReview(proposal, [], reviewer);
    expect(run).toMatchObject({ status: "complete", rounds: 1 });
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: run.review });
    expect(report.findings.filter(f => f.code === "semantic_classification_required")).toHaveLength(0);
    expect(report.findings.filter(f => f.code === "unsupported_claim")).toHaveLength(1);
    expect(reviewer).toHaveBeenCalledTimes(1);
  });

  it("publishes one classifier issue for an uncertain passage with multiple claims", async () => {
    const proposal = draft("First uncertain meaning. Second uncertain meaning.");
    const semanticReview = await reviewClaims(proposal, [], async () => ({ claims: [
      assessment("First uncertain meaning.", { classification: "proposed_response", confidence: 0.6, subject: "first meaning", predicate: "propose" }),
      assessment("Second uncertain meaning.", { classification: "assumption_dependency", confidence: 0.7, subject: "second meaning", predicate: "assume" }),
    ] }));
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview });
    const issues = report.findings.filter(f => f.code === "semantic_classification_required");
    expect(issues).toHaveLength(1);
    expect(report.semanticReviewStatus?.message).toContain("1 passages");
    expect(issues[0]).toMatchObject({ offendingExcerpt: "First uncertain meaning. Second uncertain meaning.", claimStart: 0, claimEnd: 50 });
  });

  it("converts a persisted invalid-output terminal state into editable classifier issues without another model call", async () => {
    const proposal = draft("Ambiguous material passage.");
    const passage = claimPassages(proposal)[0];
    const basis = passageBasis(passage, []);
    const previous: ClaimReview = { policyVersion: CLAIM_POLICY_VERSION, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, passages: [], incomplete: true, attempts: { [basis]: 3 }, exhaustedLocations: [passage.location], failureReasons: { [passage.location]: "Invalid output." }, totalPassages: 1, reviewedPassages: 0, pendingPassages: 1 };
    const reviewer = vi.fn();
    const run = await completeClaimReview(proposal, [], reviewer, previous);
    expect(run).toMatchObject({ status: "needs_human_review", rounds: 1, review: { reviewedPassages: 1, pendingPassages: 0 } });
    expect(run.review.incomplete).toBeUndefined();
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: run.review });
    const issue = report.findings.find(f => f.code === "semantic_classification_required");
    expect(issue).toMatchObject({ blockLocation: passage.location, offendingExcerpt: passage.text, claimStart: 0, claimEnd: passage.text.length });
    expect(reviewer).not.toHaveBeenCalled();
  });

  it("retries quotation-contract failures once under the application-owned text contract", async () => {
    const proposal = draft("The proposed response addresses the requirement.");
    const passage = claimPassages(proposal)[0];
    const basis = passageBasis(passage, []);
    const previous: ClaimReview = { policyVersion: CLAIM_POLICY_VERSION, passages: [], incomplete: true, attempts: { [basis]: 3 }, exhaustedLocations: [passage.location], failureReasons: { [passage.location]: "Legacy quote coverage failed." }, failureKinds: { [passage.location]: "invalid_output" }, totalPassages: 1, reviewedPassages: 0, pendingPassages: 1 };
    const { quote: _quote, ...meaning } = assessment(passage.text, { classification: "proposed_response", sourceEntailsClaim: true, proposalFidelity: "faithful" });
    const reviewer = vi.fn(async () => ({ claims: [meaning] }));
    const run = await completeClaimReview(proposal, [], reviewer, previous);
    expect(run).toMatchObject({ status: "complete", rounds: 1, review: { contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, pendingPassages: 0 } });
    expect(run.review.passages[0].claims[0]).toMatchObject({ quote: passage.text, start: 0, end: passage.text.length });
    expect(reviewer).toHaveBeenCalledTimes(1);
  });

  it("selectively reassesses proposed responses and inconsistent neutral claims from the previous evidence contract", async () => {
    const evidence = [{ sourceId: "EV-1", documentType: "client_rfp", fileName: "rfp.docx", excerpt: "The client requires configurable workflows.", requirementIds: ["REQ-FIXTURE-1"] }] as EvidenceReference[];
    const proposal: ProposalDraft = { scope: { title: "Scope", evidence, blocks: [{ type: "bullets", items: ["The proposed solution supports configurable workflows.", "Unchanged client context."], evidenceIds: ["EV-1"], requirementIds: ["REQ-FIXTURE-1"] }] } };
    const old = await reviewClaims(proposal, evidence, async p => ({ claims: [assessment(p.text, {
      classification: p.text.startsWith("The proposed") ? "proposed_response" : "client_fact_context",
      material: true, supportedEvidenceIds: ["EV-1"], sourceEntailsClaim: true,
    })] }));
    const previous = { ...old, contractVersion: "application-owned-text-v1" as any };
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "proposed_response", material: true, supportedEvidenceIds: ["EV-1"], sourceEntailsClaim: true })] }));
    const run = await completeClaimReview(proposal, evidence, reviewer, previous);
    expect(run).toMatchObject({ status: "complete", rounds: 1 });
    expect(reviewer).toHaveBeenCalledTimes(1);
    expect(run.review.passages.find(p => p.location.endsWith("items[1]"))?.claims[0].classification).toBe("client_fact_context");
  });

  it("reassesses legacy responsibility and proposed-response judgments without fidelity", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: ["Client provides access.", "Bounded proposed response."], evidenceIds: [], requirementIds: [] }] } };
    const old = await reviewClaims(proposal, [], async p => ({ claims: [assessment(p.text, {
      classification: p.text.startsWith("Client") ? "assumption_dependency" : "proposed_response",
      obligationOwner: p.text.startsWith("Client") ? "client" : "supplier",
      sourceEntailsClaim: false,
    })] }));
    const previous = { ...old, contractVersion: "classification-aware-evidence-v2", passages: old.passages.map(p => ({ ...p, claims: p.claims.map(({ obligationOwner: _owner, ...claim }) => claim as any) })) };
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: p.text.startsWith("Client") ? "assumption_dependency" : "proposed_response", obligationOwner: "client", sourceEntailsClaim: false, proposalFidelity: p.text.startsWith("Client") ? "not_applicable" : "unsupported" })] }));
    const run = await completeClaimReview(proposal, [], reviewer, previous);
    expect(run).toMatchObject({ status: "complete", rounds: 1, review: { contractVersion: CLAIM_REVIEW_CONTRACT_VERSION } });
    expect(reviewer).toHaveBeenCalledTimes(2);
    expect(run.review.passages.find(p => p.location.endsWith("items[1]"))?.claims[0].classification).toBe("proposed_response");
  });

  it("converts newly exhausted invalid output during the same revalidation operation", async () => {
    const proposal = draft("Malformed model output must terminate safely.");
    const reviewer = vi.fn(async () => ({ claims: [] }));
    const run = await completeClaimReview(proposal, [], reviewer);
    expect(run).toMatchObject({ status: "needs_human_review", rounds: 3, review: { reviewedPassages: 1, pendingPassages: 0 } });
    expect(run.review.incomplete).toBeUndefined();
    expect(run.review.passages[0]).toMatchObject({ escalation: "invalid_output", location: "scope.blocks[0].text" });
    expect(reviewer).toHaveBeenCalledTimes(3);
  });

  it("preserves terminal invalid output while retrying older low-confidence classifications", async () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", blocks: [{ type: "bullets", items: ["Bounded proposed response.", "Malformed passage."], evidenceIds: [], requirementIds: [] }] } };
    const passages = claimPassages(proposal);
    const completed = await reviewClaims({ scope: { ...proposal.scope, blocks: [{ type: "bullets", items: [passages[0].text], evidenceIds: [], requirementIds: [] }] } }, [], async p => ({ claims: [assessment(p.text, { classification: "proposed_response", confidence: 0.6, sourceEntailsClaim: true })] }));
    const missingBasis = passageBasis(passages[1], []);
    const previous: ClaimReview = {
      ...completed, contractVersion: CLAIM_REVIEW_CONTRACT_VERSION, incomplete: true, totalPassages: 2, reviewedPassages: 1, pendingPassages: 1,
      attempts: { [missingBasis]: 3 }, exhaustedLocations: [passages[1].location],
      failureReasons: { [passages[1].location]: "Invalid output." }, failureKinds: { [passages[1].location]: "invalid_output" },
    };
    const reviewer = vi.fn(async p => ({ claims: [assessment(p.text, { classification: "proposed_response", confidence: 0.99, sourceEntailsClaim: true })] }));
    const run = await completeClaimReview(proposal, [], reviewer, previous);
    expect(run).toMatchObject({ status: "needs_human_review", rounds: 2, review: { reviewedPassages: 2, pendingPassages: 0 } });
    expect(reviewer).toHaveBeenCalledTimes(1);
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: run.review });
    expect(report.findings.filter(f => f.code === "semantic_classification_required")).toHaveLength(1);
    expect(report.findings.find(f => f.code === "semantic_classification_required")?.blockLocation).toBe(passages[1].location);
  });

  it("retains valid batch siblings when one assessment omits text", async () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: ["One.", "Two.", "Three."], evidenceIds: [], requirementIds: [] }] },
    };
    const reviewer = vi.fn() as unknown as Parameters<typeof reviewClaims>[2];
    reviewer.batch = vi.fn(async inputs => ({ reviews: inputs.map((input: ClaimReviewInput, index: number) => ({
      location: input.passage.location,
      claims: [assessment(index === 1 ? "Changed." : input.passage.text, { classification: "neutral", material: false })],
    })) }));
    const review = await reviewClaims(proposal, [], reviewer);
    expect(review.passages).toHaveLength(2);
    expect(review.incomplete).toBe(true);
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: review });
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0].message).toContain("1 proposal passages");
  });

  it("represents incomplete review as one workflow blocker", () => {
    const proposal: ProposalDraft = {
      scope: { title: "Scope", blocks: [{ type: "bullets", items: ["One.", "Two.", "Three."], evidenceIds: [], requirementIds: [] }] },
    };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [] });
    expect(report.findings.filter(f => f.code === "semantic_review_required")).toHaveLength(1);
    expect(report.findings[0].message).toContain("3 proposal passages");
  });

  it("separates legacy pending records from substantive manager blockers", () => {
    const base = evaluateProposalQuality({ requirements: [], proposal: {}, evidence: [] });
    const pending = Array.from({ length: 402 }, (_, i) => ({ id: `pending-${i}`, code: "semantic_review_required" as const, severity: "blocking" as const, message: "This passage requires current semantic claim review.", sectionKeys: ["scope"], requirementIds: [], evidenceIds: [] }));
    const report = { ...base, blocking: true, findings: pending, summary: { ...base.summary, blocking: pending.length } };
    expect(pendingSemanticPassageCount(report)).toBe(402);
    expect(substantiveBlockingCount(report)).toBe(0);
    expect(managerQualityFindings(report)).toHaveLength(1);
    expect(managerQualityFindings(report)[0].message).toContain("402 proposal passages");
  });

  it("hides stored provisional claim findings while a v1.1 review is incomplete", () => {
    const base = evaluateProposalQuality({ requirements: [], proposal: {}, evidence: [] });
    const report = { ...base, policyVersion: CLAIM_POLICY_VERSION, claimReview: { policyVersion: CLAIM_POLICY_VERSION, passages: [], incomplete: true }, findings: [
      { id: "provisional", code: "unsupported_claim" as const, severity: "blocking" as const, message: "Provisional", sectionKeys: ["scope"], requirementIds: [], evidenceIds: [] },
      { id: "pending", code: "semantic_review_required" as const, severity: "blocking" as const, message: "Semantic review is incomplete for 10 proposal passages.", sectionKeys: ["scope"], requirementIds: [], evidenceIds: [] },
    ] };
    expect(substantiveBlockingCount(report)).toBe(0);
    expect(managerQualityFindings(report).map(f => f.id)).toEqual(["pending"]);
  });

  it("bounds failed semantic assessments and escalates without leaking provider text", async () => {
    const proposal = draft("Unreviewed material.");
    const reviewer = vi.fn(async () => { throw new Error("Confidential provider payload"); });
    let review: ClaimReview | undefined;
    for (let i = 0; i < 4; i++) review = await reviewClaims(proposal, [], reviewer, review);
    expect(reviewer).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(review)).not.toContain("Confidential");
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [], semanticReview: review });
    expect(reviewEscalation(report, {})).toMatchObject({ owner: "proposal_manager" });
  });

  it("does not offset a new risk with a resolved issue", () => {
    const empty = evaluateProposalQuality({ requirements: [], proposal: {}, evidence: [] });
    const before = { ...empty, findings: [{ id: "old", semanticKey: "old", severity: "blocking" as const, code: "unsupported_claim" as const, message: "Old risk", evidenceIds: [], sectionKeys: [], requirementIds: [] }] };
    const after = { ...before, findings: [{ ...before.findings[0], id: "new", semanticKey: "new" }] };
    expect(introducesRisk(before, after)).toBe(true);
    expect(introducesRisk(before, empty)).toBe(false);
    expect(introducesRisk(before, before)).toBe(false);
  });

  it("protects an exact replacement from a legacy checkpoint during final preparation", () => {
    const text = "The RFP describes the client's existing systems.";
    const proposal = draft(text);
    const result = finalizeProposalDraft(proposal, { OLD: { action: "revise", note: text } });
    expect(result.scope.authoritativeText).toBe(true);
    expect(result.scope.blocks).toEqual(proposal.scope.blocks);
  });

  it("retains all 13 incident blocks and refuses to clear unclassified source prose", () => {
    const incident = JSON.parse(readFileSync(resolve("tests/fixtures/release3-incident-13-blockers.json"), "utf8"));
    expect(incident.findings).toHaveLength(13);
    for (const entry of incident.findings) {
      const proposal: ProposalDraft = { scope: { title: entry.finding.sectionKeys[0], blocks: [entry.block], evidence: entry.evidence } };
      const before = signature(proposal);
      const report = evaluateProposalQuality({ requirements: [], proposal, evidence: entry.evidence });
      expect(report.findings.some(f => f.code === "semantic_review_required")).toBe(true);
      expect(signature(proposal)).toBe(before);
    }
  });

  it("deterministically classifies bare structural labels as neutral while sending material cells to the LLM", async () => {
    expect(isBareStructuralLabel("M1 Discovery")).toBe(true);
    expect(isBareStructuralLabel("Approval Turnaround")).toBe(true);
    expect(isBareStructuralLabel("Phase 1: Discovery")).toBe(true);

    // Must NEVER auto-clear cells with numbers, currency/%, durations, guarantees, certifications, or obligations
    expect(isBareStructuralLabel("Phase 1 takes 4 weeks")).toBe(false);
    expect(isBareStructuralLabel("15%")).toBe(false);
    expect(isBareStructuralLabel("$28,920")).toBe(false);
    expect(isBareStructuralLabel("99.9% uptime")).toBe(false);
    expect(isBareStructuralLabel("ISO 27001 certified")).toBe(false);
    expect(isBareStructuralLabel("We guarantee delivery")).toBe(false);

    const proposal: ProposalDraft = {
      timeline: {
        title: "Timeline",
        blocks: [
          {
            type: "milestones",
            items: [{ phase: "M1 Discovery", timing: "Week 4", deliverables: ["Architecture Blueprint"], dependencies: [], evidenceIds: [] }],
          },
          {
            type: "table",
            title: "KPIs",
            headers: ["KPI", "Target"],
            rows: [
              ["Approval Turnaround", "99.9% uptime"],
              ["ISO 27001 certified", "15%"],
            ],
            evidenceIds: [],
            requirementIds: [],
          },
        ],
        evidence: [],
      },
    };
    const seenByLlm: string[] = [];
    const mockReviewer = vi.fn(async (passage: { text: string }) => {
      seenByLlm.push(passage.text);
      return {
        claims: [{
          classification: "proposed_response",
          obligationOwner: "supplier",
          actor: "supplier",
          subject: "item",
          predicate: "states item",
          modality: "proposed",
          material: true,
          materialTerms: [],
          supportedEvidenceIds: [],
          sourceEntailsClaim: false,
          proposalFidelity: "unsupported",
          materiallyStrengthened: false,
          confidence: 0.9,
          explanation: "mocked",
          previousClaimId: null,
        }],
      };
    });

    await reviewClaims(proposal, [], mockReviewer as never, undefined, 20);
    // Bare structural labels resolved deterministically without LLM calls
    expect(seenByLlm).not.toContain("M1 Discovery");
    expect(seenByLlm).not.toContain("Approval Turnaround");
    // Material cells MUST still be evaluated by the LLM
    expect(seenByLlm).toContain("Week 4");
    expect(seenByLlm).toContain("99.9% uptime");
    expect(seenByLlm).toContain("ISO 27001 certified");
    expect(seenByLlm).toContain("15%");
  });

  it("does not recursively split batches on provider_unavailable and fails fast after consecutive outages", async () => {
    const proposal: ProposalDraft = {
      understanding: {
        title: "Understanding",
        blocks: Array.from({ length: 12 }, (_, idx) => ({
          type: "paragraph" as const,
          text: `The supplier commits to delivering milestone ${idx + 1} with 99.9% availability.`,
          requirementIds: [],
          evidenceIds: [],
        })),
      },
    };
    const batchCalls: number[] = [];
    const mockReviewer = Object.assign(
      vi.fn(async () => {
        throw new Error("should not fall back to individual calls during provider outage");
      }),
      {
        batch: vi.fn(async (inputs: unknown[]) => {
          batchCalls.push(inputs.length);
          const err = Object.assign(new Error("503 Service Unavailable"), { status: 503 });
          throw err;
        }),
      },
    );

    const result = await reviewClaims(proposal, [], mockReviewer as never, undefined, 20);
    // Should stop after 2 consecutive provider_unavailable batches without splitting them into smaller calls
    expect(batchCalls.length).toBe(2);
    expect(mockReviewer).not.toHaveBeenCalled();
    expect(result.incomplete).toBe(true);
    expect(Object.values(result.failureKinds ?? {})).toContain("provider_error");
  });
});
