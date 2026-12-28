import { describe, expect, it } from "vitest";
import { buildProposalSectionPlan, createDraftFromPlan } from "./section-plan";

describe("dynamic proposal section planning", () => {
  it("builds the complete enterprise proposal structure requested by the benchmark prompt", () => {
    const plan = buildProposalSectionPlan({
      initialPrompt: "Produce a comprehensive business proposal with functional modules, architecture, timeline, risks and success criteria.",
      hasCommercials: true,
    });
    expect(plan.map((section) => section.key)).toEqual([
      "executiveSummary", "understanding", "proposedSolution", "scope", "functionalModules",
      "architecture", "timeline", "deliverables", "risksAndMitigation", "assumptions",
      "benefits", "successCriteria", "pricing", "conclusion",
    ]);
    expect(Object.keys(createDraftFromPlan(plan))).toEqual(plan.map((section) => section.key));
  });

  it("does not force technical, risk, timeline, or pricing sections into a short non-technical response", () => {
    const plan = buildProposalSectionPlan({ initialPrompt: "Prepare a short client response describing benefits." });
    expect(plan.map((section) => section.key)).not.toContain("architecture");
    expect(plan.map((section) => section.key)).not.toContain("pricing");
  });
});
