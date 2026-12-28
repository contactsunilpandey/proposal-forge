export const REOPEN_MANAGER_REVIEW_AS_NODE = "aiReviewNode";

export type ReopenHistorySnapshot = {
  values?: Record<string, unknown>;
  next?: readonly string[];
};

export function isPreResolutionManagerReview(snapshot: ReopenHistorySnapshot): boolean {
  const values = snapshot.values || {};
  const report = values.qualityReport as { summary?: { blocking?: number }; findings?: unknown[] } | undefined;
  return Boolean(
    snapshot.next?.includes("managerReviewGateNode")
    && (values.proposalDraft || values.finalProposal)
    && report
    && ((report.summary?.blocking ?? 0) > 0 || (report.findings?.length ?? 0) > 0)
    && values.managerApproved !== true,
  );
}

export function managerReviewCoverageScore(snapshot: ReopenHistorySnapshot): number {
  const report = snapshot.values?.qualityReport as { summary?: { addressed?: number } } | undefined;
  return report?.summary?.addressed ?? -1;
}

export function buildReopenManagerReviewUpdate(qualityReport: unknown) {
  return {
    qualityReport,
    qualityFindingResolutions: {},
    managerApproved: false,
    exportUrl: "",
    workflowStatus: "running",
    workflowError: null,
  } as const;
}
