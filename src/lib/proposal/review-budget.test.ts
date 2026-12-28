import { afterEach, expect, it, vi } from 'vitest';
import { createReviewBudget } from './review-budget';
afterEach(() => vi.unstubAllEnvs());
it('releases only a completed request reservation using valid usage, once', () => {
  const budget = createReviewBudget('gpt-4.1-mini',12000,1);
  const settle = budget.reserve('first');
  budget.reserve('second');
  const before = budget.snapshot().reservedUsd;
  settle({input_tokens:100,output_tokens:20,total_tokens:120});
  const after = budget.snapshot();
  expect(after.reservedUsd).toBeLessThan(before);
  expect(after.reservedUsd).toBeGreaterThan(after.settledUsd);
  expect(after).toMatchObject({settledRequests:1,unsettledRequests:1});
  settle({input_tokens:0,output_tokens:0,total_tokens:0});
  expect(budget.snapshot()).toEqual(after);
});
it('retains the reservation for absent or invalid usage and stops on underestimated usage', () => {
  const budget = createReviewBudget('gpt-4.1-mini',12000,0.05);
  const settle = budget.reserve('first');
  const before = budget.snapshot();
  settle(undefined);
  settle({input_tokens:NaN,output_tokens:0,total_tokens:0});
  expect(budget.snapshot()).toEqual(before);
  settle({input_tokens:1000000,output_tokens:0,total_tokens:1000000});
  expect(budget.snapshot().stopped).toBe(true);
  expect(() => budget.reserve('next')).toThrow();
});
it('reserves before concurrent work and never exceeds the configured reservation limit', async () => {
  vi.stubEnv('OPENAI_PRICING_JSON', '');
  const budget = createReviewBudget('gpt-4.1-mini', 12000, 0.05);
  const results = await Promise.allSettled(Array.from({length: 10}, async () => budget.reserve('payload')));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(2);
  expect(budget.snapshot()).toMatchObject({ requests: 2, stopped: true, limitUsd: 0.05 });
  expect(budget.snapshot().reservedUsd).toBeLessThanOrEqual(0.05);
  expect(() => budget.reserve('')).toThrow('spending limit');
});
it('fails closed for unknown models and invalid limits', () => {
  vi.stubEnv('OPENAI_PRICING_JSON', '');
  expect(() => createReviewBudget('unknown', 12000)).toThrow();
  for (const limit of [NaN, Infinity, -1, 0]) expect(() => createReviewBudget('gpt-4.1-mini',12000,limit)).toThrow();
});
it('keeps reservations after failed requests and measures Unicode bytes', () => {
  const budget = createReviewBudget('gpt-4.1-mini',12000,1);
  budget.reserve('a');
  const first = budget.snapshot().reservedUsd;
  budget.reserve('界');
  expect(budget.snapshot().reservedUsd - first).toBeGreaterThan(first);
  expect(budget.snapshot().requests).toBe(2);
});
