import { expect, it, vi } from 'vitest';
import { claimDecision, claimPassages, claimSegmentationDiagnostics, completeClaimReview, reviewClaims, validatePassageReview } from './claim-review';
import { evaluateProposalQuality } from './quality-gate';
import { groupManagerFindings } from './quality-actions';
import { claimUnits } from './claim-units';
import { buildReviewPayload } from './review-payload';
import type { EvidenceReference } from './structured-content';

const evidence: EvidenceReference[] = [{ sourceId: 'EV-1', version: 1, documentId: null, documentType: 'client_rfp', fileName: 'rfp.txt', sectionTitle: null, chunkIndex: null, pageNumber: null, paragraphIndex: null, worksheetName: null, tableId: null, cellRange: null, rowIndex: null, excerpt: 'Interface design is agreed during Discovery. Mobile access is a future consideration.', requirementIds: [] }];
const text = 'Interface details will be agreed during Discovery. Mobile access is excluded from the contract.';
const proposal = { scope: { title: 'Scope', evidence, blocks: [{ type: 'paragraph' as const, text, evidenceIds: ['EV-1'], requirementIds: [] }] } };
const passage = claimPassages(proposal)[0];
const firstEnd = text.indexOf(' Mobile');
const meaning = { classification: 'proposed_response', obligationOwner: 'supplier', actor: 'supplier', subject: 'interface design', predicate: 'propose Discovery planning', modality: 'proposed', material: true, materialTerms: [], supportedEvidenceIds: ['EV-1'], sourceEntailsClaim: false, proposalFidelity: 'faithful', materiallyStrengthened: false, confidence: 0.9, explanation: 'Bounded response to the client design requirement.', previousClaimId: null };
const claims = [
  { ...meaning, start: 0, end: firstEnd },
  { ...meaning, start: firstEnd + 1, end: text.length, classification: 'exclusion', subject: 'mobile access', predicate: 'exclude from contract', proposalFidelity: 'not_applicable', sourceEntailsClaim: false, explanation: 'Future context does not authorize a contractual exclusion.' },
];

it('evaluates the exclusion separately, preserving original text and spans', async () => {
  const review = await reviewClaims(proposal, evidence, async () => ({ claims }));
  const evaluated = evaluateProposalQuality({ requirements: [], proposal, evidence, semanticReview: review });
  const blocked = evaluated.findings.filter(f => f.code === 'unsupported_claim');
  expect(blocked).toHaveLength(1);
  expect(blocked[0]).toMatchObject({ offendingExcerpt: text.slice(firstEnd + 1), claimStart: firstEnd + 1, claimEnd: text.length });
  expect(review.passages[0].claims[0].quote).toBe(text.slice(0, firstEnd));
  expect(claimDecision(review.passages[0].claims[0], evidence).blocked).toBe(false);
});

it('rejects gaps, overlap, out-of-range and missing spans instead of publishing partial coverage', () => {
  for (const invalid of [
    [claims[0]],
    [claims[0], { ...claims[1], start: firstEnd - 3 }],
    [claims[0], { ...claims[1], start: firstEnd + 8 }],
    [claims[0], { ...claims[1], end: text.length + 1 }],
    [meaning, meaning],
  ]) expect(() => validatePassageReview(passage, evidence, { claims: invalid })).toThrow();
});

it('maps application sentence IDs to exact spans without model character counting', () => {
  const units = claimUnits(text);
  const reviewed = validatePassageReview(passage, evidence, { claims: claims.map((c, i) => ({ ...c, start: null, end: null, unitIds: [units[i].id] })) });
  expect(reviewed.claims.map(c => c.quote).join('')).toBe(text);
  expect(reviewed.claims[1].start).toBe(units[1].start);
  for (const unitIds of [['missing'], ['s0', 's0'], ['s1', 's0']]) {
    expect(() => validatePassageReview(passage, evidence, { claims: [{ ...meaning, unitIds }] })).toThrow();
  }
  expect(() => validatePassageReview(passage, evidence, { claims: [{ ...meaning, unitIds: ['s0'] }] })).toThrow('full passage');
  const unicode = '📋 Interface planning is proposed. Mobile access is excluded.';
  expect(claimUnits(unicode).map(u => unicode.slice(u.start, u.end)).join('')).toBe(unicode);
});

it('provides exact units for independently worded clauses inside one sentence', () => {
  const compound = 'Interface details will be agreed during Discovery; mobile access is excluded from the contract.';
  const units = claimUnits(compound);
  expect(units.map(unit => unit.text)).toEqual([
    'Interface details will be agreed during Discovery; ',
    'mobile access is excluded from the contract.',
  ]);
  expect(units.map(unit => compound.slice(unit.start, unit.end)).join('')).toBe(compound);

  const reviewed = validatePassageReview(
    { ...passage, text: compound },
    evidence,
    { claims: claims.map((claim, index) => ({ ...claim, start: null, end: null, unitIds: [units[index].id] })) },
  );
  expect(reviewed.claims.map(claim => claim.quote).join('')).toBe(compound);
  expect(reviewed.claims[1].classification).toBe('exclusion');

  const payload = buildReviewPayload([{ passage: { ...passage, text: compound }, evidence, prior: [] }]);
  expect(payload.passages[0]).toMatchObject({ claimUnits: units });
  expect(reviewed.segmentation).toMatchObject({ contractVersion: 'clause-units-v1', unitCount: 2, mode: 'unit_ids' });
});

it('does not split ordinary coordinated verbs or noun lists', () => {
  for (const value of [
    'The platform will ingest and store authorized records.',
    'The export includes JSON, XML, and CSV formats.',
    'The service supports planning and scheduling workflows.',
  ]) {
    expect(claimUnits(value)).toHaveLength(1);
  }
});

it('lets the evaluator group adjacent units that share one meaning', () => {
  const compound = 'The platform will ingest records, and the platform will store authorized records.';
  const units = claimUnits(compound);
  expect(units).toHaveLength(2);
  const reviewed = validatePassageReview(
    { ...passage, text: compound },
    evidence,
    { claims: [{ ...meaning, start: null, end: null, unitIds: units.map(unit => unit.id) }] },
  );
  expect(reviewed.claims).toHaveLength(1);
  expect(reviewed.claims[0].quote).toBe(compound);
});

it('handles contrast clauses and hard-line bullets without corrupting source spans', () => {
  for (const value of [
    'The interface will be designed during Discovery, but mobile access is excluded from scope.',
    'The interface will be designed during Discovery.\n- Mobile access is excluded from scope.',
    'The interface will be designed during Discovery\r\n2. Mobile access is excluded from scope.',
  ]) {
    const units = claimUnits(value);
    expect(units).toHaveLength(2);
    expect(units.map(unit => value.slice(unit.start, unit.end)).join('')).toBe(value);
    expect(units[1].text).toMatch(/mobile access/i);
  }
});

it('preserves abbreviations, decimals, versions and ordinary lists', () => {
  for (const value of [
    'The U.S. service target is 99.9% per month.',
    'Version 2.1 supports JSON, XML, and CSV.',
    'The plan covers discovery; design; build; and test activities.',
  ]) expect(claimUnits(value)).toHaveLength(1);
});

it('reports whether exact units or raw model offsets were used', () => {
  const units = claimUnits(text);
  const withUnits = validatePassageReview(passage, evidence, { claims: claims.map((claim, index) => ({ ...claim, start: null, end: null, unitIds: [units[index].id] })) });
  const withOffsets = validatePassageReview(passage, evidence, { claims });
  expect(claimSegmentationDiagnostics({ passages: [withUnits, withOffsets] })).toEqual({
    passages: 2,
    modes: { whole_passage: 0, unit_ids: 1, raw_spans: 1, mixed: 0, legacy_quotes: 0, unrecorded: 0 },
    unitSelectionRate: 0.5,
    rawOffsetPassages: 1,
  });
});

it('reports missing client authority as a citation problem, never as supplier approval', () => {
  const knowledge = [{ ...evidence[0], documentType: 'knowledge_base' as const }];
  for (const classification of ['proposed_response', 'client_requirement', 'client_fact_context']) {
    const assessment = { ...meaning, classification, sourceEntailsClaim: true, proposalFidelity: classification === 'proposed_response' ? 'faithful' : 'not_applicable' };
    const reviewed = validatePassageReview(passage, knowledge, { claims: [assessment] });
    expect(claimDecision(reviewed.claims[0], knowledge)).toMatchObject({ blocked: true, reasonCode: 'client_source_required', reason: expect.stringContaining('Link the applicable client source') });
  }
});

it('allows an attributed requirement while separately blocking an unsupported experience claim', async () => {
  const mixedText = 'Northstar requires ERP integration. Our integration methodology is proven across 50 deployments.';
  const mixedEvidence: EvidenceReference[] = [{
    sourceId: 'EV-MIXED-1',
    version: 1,
    documentId: null,
    documentType: 'client_rfp',
    fileName: 'rfp.txt',
    sectionTitle: 'Integration',
    chunkIndex: 0,
    pageNumber: null,
    paragraphIndex: null,
    worksheetName: null,
    tableId: null,
    cellRange: null,
    rowIndex: null,
    excerpt: 'Northstar requires ERP integration.',
    requirementIds: [],
  }];
  const mixedProposal = { scope: { title: 'Scope', evidence: mixedEvidence, blocks: [{ type: 'paragraph' as const, text: mixedText, evidenceIds: ['EV-MIXED-1'], requirementIds: [] }] } };
  const units = claimUnits(mixedText);
  const review = await reviewClaims(mixedProposal, mixedEvidence, async () => ({ claims: [
    { ...meaning, unitIds: [units[0].id], start: null, end: null, classification: 'client_requirement', obligationOwner: 'client', actor: 'Northstar', subject: 'ERP integration', predicate: 'requires', modality: 'required', supportedEvidenceIds: ['EV-MIXED-1'], sourceEntailsClaim: true, proposalFidelity: 'not_applicable' },
    { ...meaning, unitIds: [units[1].id], start: null, end: null, classification: 'credibility_experience_claim', actor: 'supplier', subject: 'integration methodology', predicate: 'is proven across 50 deployments', modality: 'asserted', supportedEvidenceIds: [], sourceEntailsClaim: false, proposalFidelity: 'not_applicable' },
  ] }));
  const report = evaluateProposalQuality({ requirements: [], proposal: mixedProposal, evidence: mixedEvidence, semanticReview: review });
  const blocked = report.findings.filter(finding => finding.code === 'unsupported_claim');
  expect(blocked).toHaveLength(1);
  expect(blocked[0]).toMatchObject({ offendingExcerpt: 'Our integration methodology is proven across 50 deployments.', reasonCode: 'missing_citation' });
});

it('keeps decision reason codes aligned with the actual failure', () => {
  const reviewed = validatePassageReview(passage, evidence, { claims: [{ ...meaning, supportedEvidenceIds: ['EV-1'], sourceEntailsClaim: true, proposalFidelity: 'faithful' }] }).claims[0];
  expect(claimDecision(reviewed, evidence).reasonCode).toBe('supported');
  expect(claimDecision({ ...reviewed, confidence: 0.1 }, evidence).reasonCode).toBe('classification_uncertain');
  expect(claimDecision({ ...reviewed, materiallyStrengthened: true, proposalFidelity: 'strengthened' }, evidence).reasonCode).toBe('material_strengthening');
  expect(claimDecision({ ...reviewed, supportedEvidenceIds: [] }, evidence).reasonCode).toBe('missing_citation');
  expect(claimDecision({ ...reviewed, supportedEvidenceIds: ['missing'] }, evidence).reasonCode).toBe('invalid_reference');
  expect(claimDecision({ ...reviewed, quote: 'The proposed response supports 99.99% availability.' }, evidence).reasonCode).toBe('numeric_mismatch');
  expect(claimDecision({ ...reviewed, sourceEntailsClaim: false, proposalFidelity: 'unsupported' }, evidence).reasonCode).toBe('unsupported_meaning');
});

it('does not reuse v4 whole-passage assessments under the atomic contract', async () => {
  const previous = await reviewClaims(proposal, evidence, async () => ({ claims: [meaning] }));
  previous.contractVersion = 'proposal-fidelity-v4';
  const reviewer = vi.fn(async () => ({ claims }));
  const run = await completeClaimReview(proposal, evidence, reviewer, previous);
  expect(reviewer).toHaveBeenCalledTimes(1);
  expect(run.review.passages[0].claims).toHaveLength(2);
  expect(run.review.lineagePassages?.[0].claims[0].id).toBe(previous.passages[0].claims[0].id);
  expect(run.status).toBe('complete');
  const directReviewer = vi.fn(async () => ({ claims }));
  const direct = await reviewClaims(proposal, evidence, directReviewer, previous);
  expect(directReviewer).toHaveBeenCalledTimes(1);
  expect(direct.passages[0].claims).toHaveLength(2);
});

it('keeps identical repeated risky claims as two edit occurrences in one group', async () => {
  const sentence = 'Mobile access is excluded from the contract.';
  const repeated = `${sentence} ${sentence}`;
  const draft = { scope: { title: 'Scope', evidence, content: repeated } };
  const exclusion = { ...claims[1], start: 0, end: sentence.length };
  const review = await reviewClaims(draft, evidence, async () => ({ claims: [exclusion, { ...exclusion, start: sentence.length + 1, end: repeated.length }] }));
  const report = evaluateProposalQuality({ requirements: [], proposal: draft, evidence, semanticReview: review });
  const groups = groupManagerFindings(report);
  expect(groups).toHaveLength(1);
  expect(groups[0].findings).toHaveLength(2);
  expect(new Set(groups[0].findings.map(f => f.id)).size).toBe(2);
  expect(groups[0].findings.map(f => f.claimStart)).toEqual([0, sentence.length + 1]);
});

it('distinguishes an added dependency decision from missing evidence or supplier approval', () => {
  const assessment = { ...meaning, classification: 'assumption_dependency', obligationOwner: 'joint', proposalFidelity: 'not_applicable', sourceEntailsClaim: true };
  const review = validatePassageReview(passage, evidence, { claims: [assessment] });
  expect(claimDecision(review.claims[0], evidence)).toMatchObject({ blocked: true, reasonCode: 'dependency_decision_required' });
  const withoutCitation = { ...review.claims[0], supportedEvidenceIds: [] };
  expect(claimDecision(withoutCitation, evidence)).toMatchObject({ blocked: true, reasonCode: 'missing_citation' });
});
