import { describe, expect, it } from "vitest";
import { clarificationReviewPackage, managerReviewPackage } from "./review-export";

describe("review package export", () => {
  it("preserves clarification and gap IDs with ChatGPT response instructions", () => {
    const text = clarificationReviewPackage(["What  timeline\n applies?"], [{ id: "GAP-7", priority: "material", topic: "delivery", statement: "Timeline missing", question: "Confirm timeline", category: "missing_information", requirementIds: [], evidenceIds: [], handling: "ask_client", assumption: null, resolution: null }]);
    expect(text).toContain("### CQ-001");
    expect(text).toContain("Question: What timeline applies?");
    expect(text).toContain("### GAP-7");
    expect(text).toContain("Preserve every ID");
  });

  it("exports quality, coverage and writing details without changing state", () => {
    const text = managerReviewPackage({ generatedAt: "today", blocking: true, summary: { blocking: 1, warning: 0, suggestion: 0, requirements: 1, addressed: 0, excluded: 0 }, findings: [{ id: "QF-ABC", severity: "blocking", code: "unsupported_claim", message: "Unsupported claim", requirementIds: ["F001"], evidenceIds: ["E1"], sectionKeys: ["solution"], offendingExcerpt: "We guarantee delivery.", evidenceRejectionReason: "Client evidence only" }], coverage: [{ requirementId: "F001", classification: "mandatory", statement: "Provide workflow", resolution: "unresolved", proposalSectionKeys: [], evidenceIds: ["E1"], evidenceStatus: "client_requirement_only" }] }, undefined, { solution: { title: "Proposed Solution" } });
    expect(text).toContain("### QF-ABC");
    expect(text).toContain("### F001");
    expect(text).toContain("We guarantee delivery.");
    expect(text).toContain("final client-facing replacement text");
  });
});
