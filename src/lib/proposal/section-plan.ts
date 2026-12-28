import type { ProposalDraft, RequirementAnalysis } from "@/lib/workflow/state";

export interface ProposalSectionDefinition {
  key: string;
  title: string;
  instructionKey:
    | "proposalSectionExecutiveSummary"
    | "proposalSectionUnderstanding"
    | "proposalSectionSolution"
    | "proposalSectionScope"
    | "proposalSectionFunctionalModules"
    | "proposalSectionArchitecture"
    | "proposalSectionTimeline"
    | "proposalSectionRisksAndMitigation"
    | "proposalSectionDeliverables"
    | "proposalSectionAssumptions"
    | "proposalSectionBenefits"
    | "proposalSectionSuccessCriteria"
    | "proposalSectionConclusion"
    | "proposalSectionPricing";
}

const STANDARD_SECTIONS: ProposalSectionDefinition[] = [
  { key: "executiveSummary", title: "Executive Summary", instructionKey: "proposalSectionExecutiveSummary" },
  { key: "understanding", title: "Understanding of Client Requirements", instructionKey: "proposalSectionUnderstanding" },
  { key: "proposedSolution", title: "Proposed Solution", instructionKey: "proposalSectionSolution" },
  { key: "scope", title: "Scope of Work", instructionKey: "proposalSectionScope" },
  { key: "functionalModules", title: "Functional Modules", instructionKey: "proposalSectionFunctionalModules" },
  { key: "architecture", title: "Solution Architecture", instructionKey: "proposalSectionArchitecture" },
  { key: "timeline", title: "Implementation Methodology and Timeline", instructionKey: "proposalSectionTimeline" },
  { key: "deliverables", title: "Deliverables", instructionKey: "proposalSectionDeliverables" },
  { key: "risksAndMitigation", title: "Risks and Mitigation", instructionKey: "proposalSectionRisksAndMitigation" },
  { key: "assumptions", title: "Assumptions, Dependencies and Exclusions", instructionKey: "proposalSectionAssumptions" },
  { key: "benefits", title: "Business Benefits", instructionKey: "proposalSectionBenefits" },
  { key: "successCriteria", title: "Success Criteria", instructionKey: "proposalSectionSuccessCriteria" },
  { key: "conclusion", title: "Conclusion", instructionKey: "proposalSectionConclusion" },
];

function containsAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

/** Deterministic section selection; no model call or additional cost. */
export function buildProposalSectionPlan(options: {
  initialPrompt?: string;
  requirementAnalysis?: RequirementAnalysis;
  hasCommercials?: boolean;
}): ProposalSectionDefinition[] {
  const requirements = options.requirementAnalysis;
  const corpus = [
    options.initialPrompt ?? "",
    ...(requirements?.functionalRequirements ?? []),
    ...(requirements?.nonFunctionalRequirements ?? []),
    ...(requirements?.constraints ?? []),
  ].join(" ").toLowerCase();

  const explicitlyRequestsFullProposal = containsAny(corpus, [
    "comprehensive", "business proposal", "rfp", "request for proposal",
  ]);
  const requested = (definition: ProposalSectionDefinition): boolean => {
    if (explicitlyRequestsFullProposal) return true;
    switch (definition.key) {
      case "functionalModules": return containsAny(corpus, ["functional", "module", "capabilit"]);
      case "architecture": return containsAny(corpus, ["architecture", "technical", "integration", "security"]);
      case "timeline": return containsAny(corpus, ["timeline", "schedule", "milestone", "implementation"]);
      case "risksAndMitigation": return containsAny(corpus, ["risk", "mitigation"]);
      case "successCriteria": return containsAny(corpus, ["success criteria", "acceptance", "outcome", "kpi"]);
      default: return true;
    }
  };

  const plan = STANDARD_SECTIONS.filter(requested);
  if (options.hasCommercials || containsAny(corpus, ["commercial", "pricing", "quotation", "cost"])) {
    plan.splice(plan.length - 1, 0, {
      key: "pricing",
      title: "Commercial Proposal",
      instructionKey: "proposalSectionPricing",
    });
  }
  return plan;
}

export function createDraftFromPlan(plan: ProposalSectionDefinition[]): ProposalDraft {
  return Object.fromEntries(plan.map((section) => [section.key, {
    title: section.title,
    blocks: [],
    evidence: [],
  }]));
}

export function findSectionDefinition(key: string): ProposalSectionDefinition | undefined {
  return STANDARD_SECTIONS.find((section) => section.key === key)
    ?? (key === "pricing" ? { key, title: "Commercial Proposal", instructionKey: "proposalSectionPricing" } : undefined);
}
