import type { ProposalDraft } from "@/lib/workflow/state";

export const REQUIREMENT_COVERAGE_MATRIX_KEY = "requirementCoverageMatrix";

export interface ManagerReviewSection {
  key: string;
  title: string;
  kind: "proposal" | "coverage";
}

export function managerReviewSections(proposal: ProposalDraft, hasCoverage: boolean): ManagerReviewSection[] {
  const sections: ManagerReviewSection[] = Object.entries(proposal).map(([key, section]) => ({ key, title: section.title || key, kind: "proposal" }));
  if (hasCoverage) sections.push({ key: REQUIREMENT_COVERAGE_MATRIX_KEY, title: "Requirement Coverage Matrix", kind: "coverage" });
  return sections;
}
