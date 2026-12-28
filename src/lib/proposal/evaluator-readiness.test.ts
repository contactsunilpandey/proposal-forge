import { expect, it } from 'vitest';
import { assessRelease3EvaluatorReadiness, RELEASE3_REQUIRED_EVALUATOR_CATEGORIES, type Release3EvaluatorEvidence } from './evaluator-readiness';
import type { ValidatedEvaluatorExample } from './evaluator-metrics';

function example(index: number): ValidatedEvaluatorExample {
  const blocked = index % 2 === 1;
  const category = RELEASE3_REQUIRED_EVALUATOR_CATEGORIES[index % RELEASE3_REQUIRED_EVALUATOR_CATEGORIES.length];
  return {
    id: `example-${index}`,
    category,
    sourceSetId: index % 2 ? 'source-set-b' : 'source-set-a',
    reviewedBy: 'independent-reviewer',
    independentReview: true,
    evidenceReference: `review-record-${index}`,
    expected: {
      blocked,
      classification: blocked ? 'exclusion' : 'proposed_response',
      reasonCode: blocked ? 'approval_required' : 'supported',
    },
    actual: {
      outcome: blocked ? 'block' : 'allow',
      classification: blocked ? 'exclusion' : 'proposed_response',
      reasonCode: blocked ? 'approval_required' : 'supported',
      explanationAccurate: true,
    },
  };
}

function evidence(): Release3EvaluatorEvidence {
  return {
    rubricVersion: 'release3-v1',
    evaluatorRunId: 'controlled-run-1',
    examples: Array.from({ length: 45 }, (_, index) => example(index)),
    execution: { totalPassages: 45, pendingPassages: 0, invalidOutputs: 0 },
  };
}

it('accepts complete independently reviewed evidence from two source sets', () => {
  const result = assessRelease3EvaluatorReadiness(evidence());
  expect(result.ready).toBe(true);
  expect(result.gates.every(gate => gate.pass)).toBe(true);
  expect(result.sourceSetIds).toEqual(['source-set-a', 'source-set-b']);
});

it('fails closed for missing provenance, risk categories, explanations or execution coverage', () => {
  const input = evidence();
  input.examples = input.examples.filter(example => example.category === 'bounded_response');
  input.examples[0].independentReview = false;
  input.examples[0].actual.explanationAccurate = undefined;
  input.examples[0].actual.outcome = 'block';
  input.execution.pendingPassages = 1;
  input.execution.invalidOutputs = 1;
  const result = assessRelease3EvaluatorReadiness(input);
  expect(result.ready).toBe(false);
  expect(result.gates.filter(gate => !gate.pass).map(gate => gate.gate)).toEqual(expect.arrayContaining([
    'minimum_independent_sample',
    'risk_category_coverage',
    'complete_execution',
    'valid_structured_output',
    'false_positive_control',
    'explanation_accuracy',
  ]));
});
