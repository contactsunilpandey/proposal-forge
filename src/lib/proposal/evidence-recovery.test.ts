import { describe, it, expect } from 'vitest';
import { buildEvidenceContext, recoverEvaluationEvidence } from './evidence';
import { stableId } from './quality-gate';
import { materialNumericValues } from './numeric-evidence';
import { claimDecision, validatePassageReview, claimPassages, passageBasis } from './claim-review';

describe('evaluation source recovery', () => {
  const text = 'Functional requirements. '.repeat(20) + 'M5: Week 23; migrate 250k customers and 12m records.';
  const context = buildEvidenceContext([{ pageContent: text, metadata: { fileName: 'rfp.xlsx', docType: 'client_rfp' } }]);
  it('retains the full source beyond the display excerpt and restores historical saved context', () => {
    const { sourceText: _, ...old } = context.references[0];
    const recovered = recoverEvaluationEvidence([old], { ...context, references: [old] });
    expect(recovered[0].sourceText).toBe(text);
    expect(recovered[0].sourceId).toBe(old.sourceId);
    expect(old).not.toHaveProperty('sourceText');
    expect(recoverEvaluationEvidence([old], { text: context.text.replace('Functional', 'Different'), references: [old] })[0]).not.toHaveProperty('sourceText');
  });
  it('repairs only verifiably recorded manager provenance and is idempotent', () => {
    const answer = 'Confirm the interface during discovery.';
    const old = { ...context.references[0], sourceId: stableId('EVH', 'client_clarification', 'Interface?', answer), documentId: null, fileName: 'Recorded client clarifications', documentType: 'client_clarification' };
    const recovered = recoverEvaluationEvidence([old], undefined, { 'Interface?': answer });
    expect(recovered[0]).toMatchObject({ sourceId: old.sourceId, version: 2, documentType: 'proposal_decision', sourceText: answer });
    expect(recoverEvaluationEvidence(recovered, undefined, { 'Interface?': answer })).toEqual(recovered);
    expect(recoverEvaluationEvidence([{ ...old, documentId: 'client-upload' }], undefined, { 'Interface?': answer })[0].documentType).toBe('client_clarification');
  });
  it('supports equivalent magnitudes and milestone references but blocks invented values', () => {
    const evidence = context.references;
    for (const [quote, blocked] of [['M5: Week 23; migrate 250,000 customers and 12 million records.', false], ['M5: Week 24; migrate 250,000 customers.', true]] as const) {
      const passage = claimPassages({ scope: { title: 'Scope', blocks: [{ type: 'paragraph', text: quote, evidenceIds: [evidence[0].sourceId], requirementIds: [] }] } })[0];
      const review = validatePassageReview(passage, evidence, { claims: [{ quote, classification: 'proposed_response', obligationOwner: 'supplier', actor: 'supplier', subject: 'migration', predicate: 'propose', modality: 'proposed', material: true, materialTerms: [], supportedEvidenceIds: [evidence[0].sourceId], sourceEntailsClaim: true, materiallyStrengthened: false, confidence: 0.99, explanation: 'Mock semantic assessment.', previousClaimId: null }] });
      expect(claimDecision(review.claims[0], evidence).blocked).toBe(blocked);
      expect(passageBasis(passage, evidence)).not.toBe(passageBasis(passage, evidence.map(({ sourceText: _, ...old }) => old)));
    }
  });
  it('does not treat gap IDs as quantities and retains real prices, percentages and dates', () => {
    expect(materialNumericValues('G1 G12 M5 REQ-N002 250k 80,000 2.5m')).toEqual(['250000', '80000', '2500000']);
    expect(materialNumericValues('$500 on 2026-09-11 with 99.99% availability')).toEqual(['500', '2026', '9', '11', '99.99']);
  });
});
