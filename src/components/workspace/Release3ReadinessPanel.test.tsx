import React from 'react';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Release3ReadinessPanel } from './Release3ReadinessPanel';
import { RELEASE3_REQUIRED_EVALUATOR_CATEGORIES } from '@/lib/proposal/evaluator-readiness';

afterEach(cleanup);

it('imports readiness evidence locally and shows failed gates', async () => {
  render(<Release3ReadinessPanel />);
  const evidence = {
    rubricVersion: 'test', evaluatorRunId: 'run-1', execution: { totalPassages: 1, pendingPassages: 1, invalidOutputs: 0 },
    examples: RELEASE3_REQUIRED_EVALUATOR_CATEGORIES.map((category, index) => ({
      id: `e-${index}`, category, sourceSetId: 'only-one', reviewedBy: 'reviewer', independentReview: true, evidenceReference: 'review.json',
      expected: { blocked: false, classification: 'proposed_response', reasonCode: 'supported' },
      actual: { outcome: 'allow', classification: 'proposed_response', reasonCode: 'supported', explanationAccurate: true },
    })),
  };
  const file = { name: 'evidence.json', text: async () => JSON.stringify(evidence) } as File;
  fireEvent.change(screen.getByLabelText('Evaluator evidence JSON'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText('Release 3 evidence is incomplete')).toBeTruthy());
  expect(screen.getByText('source set diversity')).toBeTruthy();
  expect(screen.getByText('complete execution')).toBeTruthy();
});
