import { describe, expect, it } from "vitest";
import { buildDecisionEvidenceContext } from "./evidence";

describe("decision evidence", () => {
  it("materializes manager answers and gap decisions as proposal provenance without impersonating client authority", () => {
    const gaps = [{
      id: "G1", category: "missing_information" as const, priority: "material" as const, topic: "integration" as const,
      statement: "Interface details are missing.", question: "Which interface applies?", requirementIds: ["REQ-1"], evidenceIds: [],
      handling: "ask_client" as const, assumption: null, resolution: null,
    }];
    const first = buildDecisionEvidenceContext(
      { "Which interface applies?": "Use the client REST baseline." },
      { G1: { handling: "resolve_during_discovery", resolution: "Confirm payloads during Discovery." } },
      gaps,
    );
    const repeat = buildDecisionEvidenceContext(
      { "Which interface applies?": "Use the client REST baseline." },
      { G1: { handling: "resolve_during_discovery", resolution: "Confirm payloads during Discovery." } },
      gaps,
    );
    expect(first).toEqual(repeat);
    expect(first.references).toHaveLength(2);
    expect(first.references.map(item => item.documentType)).toEqual(["proposal_decision", "proposal_decision"]);
    expect(first.references.map(item => item.fileName)).toEqual(["Recorded manager clarification responses", "Recorded proposal gap decisions"]);
    expect(first.references.every(item => item.requirementIds.includes("REQ-1"))).toBe(true);
    expect(JSON.stringify(first.references)).not.toContain("approval");
    expect(first.text).toContain("Use the client REST baseline.");
    expect(first.text).toContain("Confirm payloads during Discovery.");
  });
});
