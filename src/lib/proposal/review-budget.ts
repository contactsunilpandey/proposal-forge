import { priceForModel } from '../observability/pricing';
import type { UsageMetadata } from '@langchain/core/messages';

/** Conservative application reservations, not a provider billing/account cap. */
export function createReviewBudget(model: string, outputTokens: number, limitUsd = Number(process.env.CLAIM_REVIEW_BUDGET_USD ?? '1'), localOnly = false) {
  const price = priceForModel(model);
  if (localOnly) {
    let requests = 0;
    const maximumRequests = Number.parseInt(process.env.LOCAL_CLAIM_REVIEW_MAX_REQUESTS || '1000', 10);
    let stopped = false;
    return {
      reserve() {
        if (stopped || requests >= maximumRequests) { stopped = true; throw new Error('Local semantic review request limit reached.'); }
        requests += 1;
        return () => {};
      },
      snapshot: () => ({ limitUsd: 0, reservedUsd: 0, settledUsd: 0, settledRequests: requests, unsettledRequests: 0, requests, stopped, accounting: 'local_no_provider_charge' as const }),
    };
  }
  if (!price || ![price.inputUsdPerMillion, price.outputUsdPerMillion, outputTokens, limitUsd].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('Semantic review requires valid pricing, output-token limit and a positive spending limit. No API request was sent.');
  }
  let reservedUsd = 0;
  let requests = 0;
  let settledUsd = 0;
  let settledRequests = 0;
  let stopped = false;
  return {
    reserve(serializedInput: string) {
      // UTF-8 byte count overestimates ordinary text tokens. Include a framing
      // allowance; do not claim this bounds undisclosed provider-side overhead.
      const inputBound = Buffer.byteLength(serializedInput, 'utf8') + 8192;
      const amount = (inputBound * price.inputUsdPerMillion + outputTokens * price.outputUsdPerMillion) / 1_000_000;
      if (stopped || reservedUsd + amount > limitUsd) {
        stopped = true;
        throw new Error('Semantic review spending limit reached. Saved progress is retained; further API requests are stopped.');
      }
      // Synchronous reservation before awaiting prevents concurrent overspend.
      // Failed/uncertain calls keep their reservation; no optimistic refunds.
      reservedUsd += amount;
      requests += 1;
      let settled = false;
      return (usage?: UsageMetadata) => {
        if (settled || !usage || ![usage.input_tokens, usage.output_tokens].every(n => Number.isFinite(n) && n >= 0)) return;
        // Use uncached rates conservatively; missing/error usage retains the
        // entire reservation. A response may settle only its own reservation.
        const actual = (usage.input_tokens * price.inputUsdPerMillion + usage.output_tokens * price.outputUsdPerMillion) / 1_000_000;
        settled = true;
        settledRequests += 1;
        settledUsd += actual;
        reservedUsd = Math.max(0, reservedUsd - amount + actual);
        if (reservedUsd > limitUsd) stopped = true;
      };
    },
    snapshot: () => ({ limitUsd, reservedUsd, settledUsd, settledRequests, unsettledRequests: requests - settledRequests, requests, stopped, accounting: 'reported_usage_plus_outstanding_reservations' as const }),
  };
}
