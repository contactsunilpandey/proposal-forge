import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { EvaluatorDiagnostics } from './EvaluatorDiagnostics';

afterEach(cleanup);

it('shows durable semantic progress and segmentation diagnostics', () => {
  render(<EvaluatorDiagnostics report={{
    policyVersion: 'roadmap-v1.1', generatedAt: '', blocking: true,
    summary: { blocking: 0, warning: 0, suggestion: 0, requirements: 0, addressed: 0, excluded: 0 },
    coverage: [], findings: [],
    semanticReviewStatus: { status: 'running', total: 10, reviewed: 6, pending: 4, failed: 1, rounds: 2, message: 'Saved after batch 3.' },
    claimReview: {
      policyVersion: 'roadmap-v1.1', contractVersion: 'atomic-claims-v5', incomplete: true,
      totalPassages: 10, reviewedPassages: 6, pendingPassages: 4,
      passages: [
        { basis: 'a', location: 'scope', claims: [], segmentation: { contractVersion: 'clause-units-v1', unitCount: 2, mode: 'unit_ids' } },
        { basis: 'b', location: 'delivery', claims: [], segmentation: { contractVersion: 'clause-units-v1', unitCount: 2, mode: 'raw_spans' } },
      ],
      batchDiagnostics: { schemaFailures: 1, missingLocations: 0, duplicateLocations: 0, invalidPassages: 1 },
    },
  }} />);
  expect(screen.getByLabelText('Semantic passages reviewed').getAttribute('value')).toBe('60');
  expect(screen.getByText('6')).toBeTruthy();
  expect(screen.getByText('4')).toBeTruthy();
  expect(screen.getByText('Saved after batch 3.')).toBeTruthy();
  expect(screen.getByText('Technical diagnostics')).toBeTruthy();
});
