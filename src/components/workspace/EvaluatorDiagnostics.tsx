"use client";

import { claimSegmentationDiagnostics } from "@/lib/proposal/claim-review";
import type { ProposalQualityReport } from "@/lib/proposal/quality-gate";

export function EvaluatorDiagnostics({ report }: { report: ProposalQualityReport | null }) {
  const review = report?.claimReview;
  const status = report?.semanticReviewStatus;
  if (!review && !status) return null;

  const total = status?.total ?? review?.totalPassages ?? 0;
  const reviewed = status?.reviewed ?? review?.reviewedPassages ?? review?.passages.length ?? 0;
  const pending = status?.pending ?? review?.pendingPassages ?? Math.max(0, total - reviewed);
  const failed = status?.failed ?? review?.exhaustedLocations?.length ?? 0;
  const progress = total ? Math.min(100, Math.round((reviewed / total) * 100)) : 0;
  const segmentation = review ? claimSegmentationDiagnostics(review) : null;
  const batches = review?.batchDiagnostics;

  return <section className="evaluator-diagnostics" aria-label="Semantic evaluator progress">
    <header>
      <div><strong>Semantic evaluator</strong><span>{status?.status?.replaceAll("_", " ") ?? (review?.incomplete ? "in progress" : "complete")}</span></div>
      <strong>{progress}%</strong>
    </header>
    <progress max="100" value={progress} aria-label="Semantic passages reviewed" />
    <div className="evaluator-metrics">
      <span><strong>{reviewed}</strong> reviewed</span>
      <span><strong>{pending}</strong> pending</span>
      <span><strong>{failed}</strong> failed</span>
      <span><strong>{status?.rounds ?? 0}</strong> rounds</span>
    </div>
    {status?.message && <p className="ui-muted">{status.message}</p>}
    {review && <details>
      <summary>Technical diagnostics</summary>
      <dl className="diagnostic-grid">
        <div><dt>Unit-ID passages</dt><dd>{segmentation?.modes.unit_ids ?? 0}</dd></div>
        <div><dt>Raw-offset fallbacks</dt><dd>{segmentation?.rawOffsetPassages ?? 0}</dd></div>
        <div><dt>Whole-passage decisions</dt><dd>{segmentation?.modes.whole_passage ?? 0}</dd></div>
        <div><dt>Legacy/unrecorded</dt><dd>{(segmentation?.modes.legacy_quotes ?? 0) + (segmentation?.modes.unrecorded ?? 0)}</dd></div>
        <div><dt>Schema failures</dt><dd>{batches?.schemaFailures ?? 0}</dd></div>
        <div><dt>Invalid passages</dt><dd>{batches?.invalidPassages ?? 0}</dd></div>
        <div><dt>Missing batch locations</dt><dd>{batches?.missingLocations ?? 0}</dd></div>
        <div><dt>Duplicate batch locations</dt><dd>{batches?.duplicateLocations ?? 0}</dd></div>
      </dl>
    </details>}
  </section>;
}
