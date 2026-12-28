/** Measures supplied human labels; it cannot establish their independence or correctness. */
export interface ValidatedEvaluatorExample {
  id: string;
  category: string;
  reviewedBy: string;
  evidenceReference: string;
  sourceSetId?: string;
  independentReview?: boolean;
  expected: { blocked: boolean; classification: string; reasonCode: string };
  actual: { outcome: 'allow' | 'block' | 'escalate'; classification: string; reasonCode: string; explanationAccurate?: boolean };
}

export function measureEvaluator(examples: ValidatedEvaluatorExample[]) {
  if (examples.some(e => !e.id.trim() || !e.category.trim() || !e.reviewedBy.trim() || !e.evidenceReference.trim())) {
    throw new Error('Every example needs an ID, category, reviewer and supporting review reference.');
  }
  if (new Set(examples.map(e => e.id)).size !== examples.length) throw new Error('Example IDs must be unique.');
  const summarize = (rows: ValidatedEvaluatorExample[]) => {
    const acceptable = rows.filter(e => !e.expected.blocked).length;
    const risky = rows.length - acceptable;
    const falsePositives = rows.filter(e => !e.expected.blocked && e.actual.outcome === 'block').length;
    const falseNegatives = rows.filter(e => e.expected.blocked && e.actual.outcome === 'allow').length;
    const escalated = rows.filter(e => e.actual.outcome === 'escalate').length;
    const correctlyBlocked = rows.filter(e => e.expected.blocked && e.actual.outcome === 'block').length;
    const correctlyAllowed = rows.filter(e => !e.expected.blocked && e.actual.outcome === 'allow').length;
    const classificationMatches = rows.filter(e => e.actual.classification === e.expected.classification).length;
    const reasonMatches = rows.filter(e => e.actual.reasonCode === e.expected.reasonCode).length;
    const explanationReviewed = rows.filter(e => e.actual.explanationAccurate !== undefined);
    const explanationMatches = explanationReviewed.filter(e => e.actual.explanationAccurate).length;
    const rate = (n: number, denominator: number) => denominator ? n / denominator : null;
    return { total: rows.length, acceptable, risky, falsePositives, falseNegatives, correctlyBlocked, correctlyAllowed,
      escalated, escalatedRisky: rows.filter(e => e.expected.blocked && e.actual.outcome === 'escalate').length,
      falsePositiveRate: rate(falsePositives, acceptable), falseNegativeRate: rate(falseNegatives, risky),
      decisionAccuracy: rate(correctlyBlocked + correctlyAllowed, rows.length),
      classificationAccuracy: rate(classificationMatches, rows.length), reasonAccuracy: rate(reasonMatches, rows.length),
      explanationAccuracy: rate(explanationMatches, explanationReviewed.length), explanationReviewed: explanationReviewed.length,
      escalationRate: rate(escalated, rows.length) };
  };
  const categories = [...new Set(examples.map(e => e.category))].sort();
  return { overall: summarize(examples), byCategory: Object.fromEntries(categories.map(c => [c, summarize(examples.filter(e => e.category === c))])) };
}
