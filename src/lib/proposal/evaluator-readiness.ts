import { measureEvaluator, type ValidatedEvaluatorExample } from './evaluator-metrics';

export const RELEASE3_REQUIRED_EVALUATOR_CATEGORIES = [
  'bounded_response',
  'scope_exclusion',
  'customer_obligation',
  'commercial_condition',
  'contractual_dependency',
  'experience_claim',
  'mixed_statement',
] as const;

export interface Release3EvaluatorEvidence {
  rubricVersion: string;
  evaluatorRunId: string;
  examples: ValidatedEvaluatorExample[];
  execution: {
    totalPassages: number;
    pendingPassages: number;
    invalidOutputs: number;
  };
}

export interface Release3EvaluatorCriteria {
  minimumExamples: number;
  minimumSourceSets: number;
  requiredCategories: readonly string[];
  maximumFalsePositives: number;
  maximumFalseNegatives: number;
  maximumInvalidOutputs: number;
  minimumClassificationAccuracy: number;
  minimumReasonAccuracy: number;
  minimumExplanationAccuracy: number;
}

export const RELEASE3_EVALUATOR_CRITERIA: Release3EvaluatorCriteria = {
  minimumExamples: 45,
  minimumSourceSets: 2,
  requiredCategories: RELEASE3_REQUIRED_EVALUATOR_CATEGORIES,
  maximumFalsePositives: 0,
  maximumFalseNegatives: 0,
  maximumInvalidOutputs: 0,
  minimumClassificationAccuracy: 1,
  minimumReasonAccuracy: 1,
  minimumExplanationAccuracy: 1,
};

export interface EvaluatorReadinessGate {
  gate: string;
  pass: boolean;
  evidence: string;
}

/**
 * Evaluates submitted evidence only. A true result does not independently
 * prove that reviewer identity, labels, or source material are authentic.
 */
export function assessRelease3EvaluatorReadiness(
  input: Release3EvaluatorEvidence,
  criteria: Release3EvaluatorCriteria = RELEASE3_EVALUATOR_CRITERIA,
) {
  if (!input.rubricVersion?.trim() || !input.evaluatorRunId?.trim()) {
    throw new Error('Rubric version and evaluator run ID are required.');
  }
  if (!Number.isInteger(input.execution.totalPassages) || input.execution.totalPassages < 0
    || !Number.isInteger(input.execution.pendingPassages) || input.execution.pendingPassages < 0
    || !Number.isInteger(input.execution.invalidOutputs) || input.execution.invalidOutputs < 0) {
    throw new Error('Execution counts must be non-negative integers.');
  }

  const metrics = measureEvaluator(input.examples);
  const sourceSets = new Set(input.examples.map(example => example.sourceSetId?.trim()).filter(Boolean));
  const categories = new Set(input.examples.map(example => example.category));
  const missingCategories = criteria.requiredCategories.filter(category => !categories.has(category));
  const independentlyReviewed = input.examples.filter(example => example.independentReview === true).length;
  const explanationsReviewed = input.examples.filter(example => example.actual.explanationAccurate !== undefined).length;
  const overall = metrics.overall;
  const gates: EvaluatorReadinessGate[] = [
    {
      gate: 'minimum_independent_sample',
      pass: input.examples.length >= criteria.minimumExamples && independentlyReviewed === input.examples.length,
      evidence: `${input.examples.length}/${criteria.minimumExamples} examples; ${independentlyReviewed}/${input.examples.length} marked independently reviewed`,
    },
    {
      gate: 'source_set_diversity',
      pass: sourceSets.size >= criteria.minimumSourceSets,
      evidence: `${sourceSets.size}/${criteria.minimumSourceSets} source sets`,
    },
    {
      gate: 'risk_category_coverage',
      pass: missingCategories.length === 0,
      evidence: missingCategories.length ? `Missing: ${missingCategories.join(', ')}` : 'All required categories represented',
    },
    {
      gate: 'complete_execution',
      pass: input.execution.totalPassages > 0 && input.execution.pendingPassages === 0,
      evidence: `${input.execution.totalPassages} total; ${input.execution.pendingPassages} pending`,
    },
    {
      gate: 'valid_structured_output',
      pass: input.execution.invalidOutputs <= criteria.maximumInvalidOutputs,
      evidence: `${input.execution.invalidOutputs} invalid outputs; maximum ${criteria.maximumInvalidOutputs}`,
    },
    {
      gate: 'false_positive_control',
      pass: overall.falsePositives <= criteria.maximumFalsePositives,
      evidence: `${overall.falsePositives} false positives; maximum ${criteria.maximumFalsePositives}`,
    },
    {
      gate: 'false_negative_control',
      pass: overall.falseNegatives <= criteria.maximumFalseNegatives,
      evidence: `${overall.falseNegatives} false negatives; maximum ${criteria.maximumFalseNegatives}`,
    },
    {
      gate: 'classification_accuracy',
      pass: overall.classificationAccuracy !== null && overall.classificationAccuracy >= criteria.minimumClassificationAccuracy,
      evidence: `${overall.classificationAccuracy ?? 'unavailable'}; minimum ${criteria.minimumClassificationAccuracy}`,
    },
    {
      gate: 'reason_accuracy',
      pass: overall.reasonAccuracy !== null && overall.reasonAccuracy >= criteria.minimumReasonAccuracy,
      evidence: `${overall.reasonAccuracy ?? 'unavailable'}; minimum ${criteria.minimumReasonAccuracy}`,
    },
    {
      gate: 'explanation_accuracy',
      pass: explanationsReviewed === input.examples.length && overall.explanationAccuracy !== null
        && overall.explanationAccuracy >= criteria.minimumExplanationAccuracy,
      evidence: `${overall.explanationAccuracy ?? 'unavailable'} across ${explanationsReviewed}/${input.examples.length} reviewed explanations; minimum ${criteria.minimumExplanationAccuracy}`,
    },
  ];

  return {
    ready: gates.every(gate => gate.pass),
    gates,
    metrics,
    sourceSetIds: [...sourceSets].sort(),
    missingCategories,
    limitation: 'This result relies on the supplied human labels and provenance; the application cannot establish reviewer independence by itself.',
  };
}
