import type { ProposalGap } from "./gap-analysis";
import type { ProposalDraft } from "./state";
import type { ProposalQualityReport } from "@/lib/proposal/quality-gate";
import type { EditorialReviewReport } from "@/lib/proposal/editorial-review";

const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim() || "—";

export function clarificationReviewPackage(questions: string[], gaps: ProposalGap[]) {
  const entries = [
    ...questions.map((question, index) => `### CQ-${String(index + 1).padStart(3, "0")}\nQuestion: ${clean(question)}\nAnswer: [Provide a concise, source-grounded answer. If unknown, identify it as a Discovery item.]`),
    ...gaps.map((gap) => `### ${gap.id}\nPriority: ${gap.priority}\nQuestion: ${clean(gap.question || gap.statement)}\nDetails: ${clean(gap.statement)}\nHandling: [provide_answer | proceed_with_assumption | include_as_risk | resolve_during_discovery | ask_client | no_action]\nResolution: [Provide a concise resolution.]`),
  ];
  return `# Clarification Review package\n\nAct as the proposal manager. Correct grammar where needed and complete every Answer, Handling, and Resolution field. Do not invent facts, prices, dates, capabilities, or commitments. Preserve every ID and heading exactly so the responses can be matched back to the application.\n\n${entries.join("\n\n")}`;
}

export function managerReviewPackage(report: ProposalQualityReport | undefined, editorial: EditorialReviewReport | undefined, draft: ProposalDraft) {
  const quality = (report?.findings || []).map((finding) => `### ${finding.id}\nType: ${finding.code}\nSeverity: ${finding.severity}\nIssue: ${clean(finding.message)}\nSections: ${finding.sectionKeys.map(key => draft[key]?.title || key).join(" ↔ ") || "—"}\nRequirements: ${finding.requirementIds.join(", ") || "—"}\nEvidence: ${finding.evidenceIds.join(", ") || "—"}\nAffected text: ${clean(finding.offendingExcerpt)}\nEvidence concern: ${clean(finding.evidenceRejectionReason)}\nDecision: [Choose an available safe action.]\nReviewer note: [Provide specific corrected guidance.]`);
  const coverage = (report?.coverage || []).map((row) => `### ${row.requirementId}\nRequirement: ${clean(row.statement)}\nClassification: ${row.classification}\nCurrent resolution: ${row.resolution}\nMapped sections: ${row.proposalSectionKeys.map(key => draft[key]?.title || key).join(", ") || "Not mapped"}\nEvidence: ${row.evidenceIds.join(", ") || "—"}\nRecommended mapping/resolution: [Use only a section that explicitly addresses this requirement.]`);
  const writing = (editorial?.findings || []).map((finding) => `### ${finding.id}\nType: ${finding.code}\nSeverity: ${finding.severity}\nSections: ${finding.sectionKeys.map(key => draft[key]?.title || key).join(" ↔ ") || "—"}\nWhy flagged: ${clean(finding.explanation)}\nAffected passages:\n${(finding.snippets || []).map(item => `- ${item.location}: ${clean(item.text)}`).join("\n") || `- ${clean(finding.excerpt)}`}\nRecommended action: ${clean(finding.suggestedAction)}\nDecision: [Apply safe fix | Edit manually | Accept as-is]\nCorrected client-facing text or rationale: [Provide final wording, not an editor command.]`);
  return `# Manager Review package\n\nAct as the accountable proposal manager. Correct grammar and provide a safe response for every item. Do not authorize or invent unsupported facts, prices, dates, capabilities, or commitments. Distinguish client requirements from supplier commitments. Preserve every ID and heading exactly. Return final client-facing replacement text where requested, never instructions such as “rewrite” or “keep”.\n\n## Submission quality\n\n${quality.join("\n\n") || "No findings."}\n\n## Requirement coverage\n\n${coverage.join("\n\n") || "No coverage rows."}\n\n## Writing improvements\n\n${writing.join("\n\n") || "No editorial findings."}`;
}
