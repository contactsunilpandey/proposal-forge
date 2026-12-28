import { expect, it } from 'vitest';
import { measureEvaluator, type ValidatedEvaluatorExample } from './evaluator-metrics';

const row = (id: string, blocked: boolean, outcome: 'allow' | 'block' | 'escalate'): ValidatedEvaluatorExample => ({
  id, category: blocked ? 'contractual' : 'bounded_response', reviewedBy: 'fixture-reviewer', evidenceReference: 'offline-test-labels',
  expected: { blocked, classification: blocked ? 'exclusion' : 'proposed_response', reasonCode: blocked ? 'approval_required' : 'supported' },
  actual: { outcome, classification: blocked ? 'exclusion' : 'proposed_response', reasonCode: blocked ? 'approval_required' : 'supported' },
});

it('uses the correct safe/risky denominators and reports escalation separately', () => {
  const result = measureEvaluator([row('safe1', false, 'allow'), row('safe2', false, 'block'), row('risk1', true, 'allow'), row('risk2', true, 'block'), row('risk3', true, 'escalate')]);
  expect(result.overall).toMatchObject({ falsePositives: 1, falseNegatives: 1, falsePositiveRate: 1/2, falseNegativeRate: 1/3, escalated: 1, escalatedRisky: 1, decisionAccuracy: 2/5 });
  expect(result.byCategory.contractual.risky).toBe(3);
});
it('measures classification and explanation separately from block/allow correctness', () => {
  const example = row('safe', false, 'allow');
  example.actual.classification = 'supplier_commitment';
  example.actual.reasonCode = 'approval_required';
  expect(measureEvaluator([example]).overall).toMatchObject({ decisionAccuracy: 1, classificationAccuracy: 0, reasonAccuracy: 0, falseNegativeRate: null });
  expect(measureEvaluator([]).overall.decisionAccuracy).toBeNull();
});
it('rejects duplicated IDs and missing review provenance', () => {
  const example = row('same', false, 'allow');
  expect(() => measureEvaluator([example, example])).toThrow('unique');
  expect(() => measureEvaluator([{ ...example, reviewedBy: '' }])).toThrow('reviewer');
});
