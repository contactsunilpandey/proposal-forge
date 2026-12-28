import type { ProposalQualityReport, QualityFinding, QualityFindingResolution } from "./quality-gate";

/** Group navigation only; retain every occurrence, fingerprint and edit target. */
export function groupManagerFindings(report?: ProposalQualityReport | null): Array<{ id: string; findings: QualityFinding[] }> {
  const groups = new Map<string, QualityFinding[]>();
  for (const finding of managerQualityFindings(report)) {
    const id = finding.code === 'unsupported_claim' ? `${finding.code}:${finding.issueKey ?? finding.semanticKey ?? finding.id}` : finding.id;
    const occurrences = groups.get(id) ?? [];
    occurrences.push(finding); groups.set(id, occurrences);
  }
  return [...groups].map(([id,findings])=>({id,findings}));
}

export function pendingSemanticPassageCount(report?: ProposalQualityReport | null): number {
  if (report?.semanticReviewStatus) return report.semanticReviewStatus.pending;
  const pending = report?.findings.filter(f => f.code === "semantic_review_required") ?? [];
  if (pending.length !== 1) return pending.length;
  const match = pending[0].message.match(/of (\d+) pending passages/i)
    ?? pending[0].message.match(/for (\d+) proposal passages/i);
  return match ? Number(match[1]) : 1;
}

export function substantiveBlockingCount(report?: ProposalQualityReport | null): number {
  if (report?.policyVersion === "roadmap-v1.1" && (report.claimReview?.incomplete || (report.semanticReviewStatus && !["complete", "needs_human_review"].includes(report.semanticReviewStatus.status)))) return 0;
  return report?.findings.filter(f => f.severity === "blocking" && !f.code.startsWith("semantic_")).length ?? 0;
}

export function semanticClassificationIssueCount(report?: ProposalQualityReport | null): number {
  return report?.findings.filter(f => f.code === "semantic_classification_required").length ?? 0;
}

/** Collapses legacy per-passage pending records into one workflow-status item. */
export function managerQualityFindings(report?: ProposalQualityReport | null): QualityFinding[] {
  if (!report) return [];
  if (report.policyVersion === "roadmap-v1.1" && (report.claimReview?.incomplete || (report.semanticReviewStatus && !["complete", "needs_human_review"].includes(report.semanticReviewStatus.status)))) {
    return report.findings.filter(f => f.code.startsWith("semantic_"));
  }
  const pending = report.findings.filter(f => f.code === "semantic_review_required");
  if (pending.length <= 1) return report.findings;
  const representative: QualityFinding = {
    ...pending[0],
    id: "semantic-review-pending",
    message: `Semantic review is incomplete for ${pending.length} proposal passages. Revalidate the saved proposal after the evaluator update.`,
    sectionKeys: [...new Set(pending.flatMap(f => f.sectionKeys))],
    requirementIds: [...new Set(pending.flatMap(f => f.requirementIds))],
    evidenceIds: [...new Set(pending.flatMap(f => f.evidenceIds))],
    blockLocation: undefined,
    targetText: undefined,
    targetFingerprint: undefined,
    semanticKey: "semantic-review-pending",
  };
  return [...report.findings.filter(f => f.code !== "semantic_review_required"), representative];
}

/** Browser-safe warning actions; importing this must not load the server evaluator. */
export function resolveAllEligible(report: ProposalQualityReport): Record<string, QualityFindingResolution> {
  return Object.fromEntries(report.findings.filter(f => f.severity !== "blocking" && !f.code.startsWith("semantic_")).map(f => [f.id, { action: "acknowledge_warning" as const, note: "Reviewed in consolidated manager review.", findingFingerprint: f.fingerprint }]));
}
