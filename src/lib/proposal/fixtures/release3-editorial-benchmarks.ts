import type { ProposalDraft } from "@/lib/workflow/state";

const paragraph = (text: string) => ({ type: "paragraph" as const, text, evidenceIds: [], requirementIds: [] });

export interface EditorialBenchmarkScenario {
  id: string;
  description: string;
  proposal: ProposalDraft;
  humanRubric: {
    minimumScore: number;
    expectedBlocking: boolean;
    expectedFindingCodes: string[];
  };
}

export const release3EditorialBenchmarks: EditorialBenchmarkScenario[] = [
  {
    id: "specific-consistent-draft",
    description: "Specific draft with one consistent delivery duration and client-safe wording.",
    proposal: {
      executiveSummary: { title: "Executive Summary", blocks: [paragraph("The proposed implementation covers the stated workflow, reporting, and integration requirements through a 26-week delivery plan.")], evidence: [] },
      deliveryPlan: { title: "Delivery Plan", blocks: [paragraph("The implementation schedule spans 26 weeks and is subject to the documented mobilization dependencies.")], evidence: [] },
    },
    humanRubric: { minimumScore: 90, expectedBlocking: false, expectedFindingCodes: [] },
  },
  {
    id: "generic-conflicting-draft",
    description: "Generic language, repeated narrative, decimal percentages, and contradictory delivery durations.",
    proposal: {
      executiveSummary: { title: "Executive Summary", blocks: [paragraph("Our world-class, state-of-the-art solution will drive business value through a 26-week delivery schedule.")], evidence: [] },
      scope: { title: "Scope", blocks: [paragraph("Our world-class, state-of-the-art solution will drive business value through a 26-week delivery schedule.")], evidence: [] },
      deliveryPlan: { title: "Delivery Plan", blocks: [paragraph("The implementation duration is 32 weeks and the contingency percentage is 0.15.")], evidence: [] },
    },
    humanRubric: { minimumScore: 0, expectedBlocking: true, expectedFindingCodes: ["generic_language", "repetition", "cross_section_conflict", "semantic_format"] },
  },
];
