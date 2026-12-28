import type { ProposalQualityReport } from "./quality-gate";

export interface QualityEscalation { owner: "proposal_manager"; reason: string; issueIds: string[]; createdAt: string }
export interface QualityDecisionEvent { id: string; before: string; after: string; decisions: unknown; createdAt: string }

function riskKey(finding: ProposalQualityReport["findings"][number]): string {
  // Pending-review IDs include the exact remaining content basis. A changed ID
  // therefore represents new unassessed content and cannot be treated as safe.
  if (finding.code === "semantic_review_required") return finding.id;
  return `${finding.semanticKey ?? finding.id}:${finding.fingerprint ?? finding.offendingExcerpt ?? ""}`;
}

/** Risk sets do not let removal of a low-risk issue offset a new material issue. */
export function introducesRisk(before: ProposalQualityReport, after: ProposalQualityReport): boolean {
  const unresolved = new Set(before.findings.filter(f => f.severity === "blocking").map(riskKey));
  return after.findings.some(f => f.severity === "blocking" && !unresolved.has(riskKey(f)))
    || before.coverage.some(r => r.resolution === "addressed" && !after.coverage.some(n => n.requirementId === r.requirementId && n.resolution === "addressed"));
}

export function reviewEscalation(report: ProposalQualityReport, attempts: Record<string, number>, maximum = 2): QualityEscalation | undefined {
  const exhaustedReview = (report.claimReview?.exhaustedLocations?.length ?? 0) > 0;
  const issueIds = [...new Set(report.findings.filter(f => f.severity === "blocking" && ((attempts[f.semanticKey ?? f.id] ?? 0) >= maximum || (attempts.__review_cycle__ ?? 0) >= maximum || (f.code === "semantic_review_required" && exhaustedReview) || report.claimReview?.exhaustedLocations?.includes(f.blockLocation ?? ""))).map(f => f.semanticKey ?? f.id))];
  return issueIds.length ? { owner: "proposal_manager", reason: "The correction limit was reached. Review the retained final text and supporting authority; automatic correction has stopped.", issueIds, createdAt: new Date().toISOString() } : undefined;
}
