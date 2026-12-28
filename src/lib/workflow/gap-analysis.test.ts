import { describe, expect, it } from "vitest";
import { normalizeAndRankGaps, selectPriorityClarifications, validateGapContinuation, type ProposalGap } from "./gap-analysis";

const gap = (overrides: Partial<ProposalGap>): ProposalGap => ({
  id: "temporary", category: "missing_information", priority: "material", topic: "other",
  statement: "Missing detail", question: "Please clarify?", requirementIds: [], evidenceIds: [],
  handling: "ask_client", assumption: null, resolution: null, ...overrides,
});

describe("classified gap register", () => {
  it("ranks blocking commercial gaps first and assigns stable IDs", () => {
    const ranked = normalizeAndRankGaps([
      gap({ priority: "editorial", topic: "other" }),
      gap({ priority: "blocking", topic: "scope" }),
      gap({ priority: "blocking", topic: "commercial" }),
    ]);
    expect(ranked.map((item) => [item.id, item.priority, item.topic])).toEqual([
      ["G1", "blocking", "commercial"], ["G2", "blocking", "scope"], ["G3", "editorial", "other"],
    ]);
  });

  it("shows no more than five questions while retaining every gap", () => {
    const gaps = Array.from({ length: 8 }, (_, index) => gap({ id: `temp-${index}`, statement: `Gap ${index}`, question: `Question ${index}?` }));
    const selected = selectPriorityClarifications(gaps);
    expect(selected.clarificationQuestions).toHaveLength(5);
    expect(gaps).toHaveLength(8);
  });

  it("blocks continuation when a non-displayed blocking gap has no explicit resolution", () => {
    const gaps = normalizeAndRankGaps(Array.from({ length: 6 }, (_, index) => gap({ id: `temp-${index}`, priority: "blocking", topic: "scope", question: `Question ${index}?` })));
    const selected = selectPriorityClarifications(gaps);
    const answers = Object.fromEntries(selected.clarificationQuestions.map((question) => [question, "Confirmed"]));
    expect(validateGapContinuation({ gaps, selectedGapIds: selected.clarificationGapIds, userAnswers: answers, decisions: {} })).toEqual([
      "G6 is blocking and requires an explicit handling decision.",
    ]);
    expect(validateGapContinuation({
      gaps, selectedGapIds: selected.clarificationGapIds, userAnswers: answers,
      decisions: { G6: { handling: "proceed_with_assumption", resolution: "Use the documented planning assumption." } },
    })).toEqual([]);
  });

  it("accepts a documented direct answer for a non-displayed blocking gap", () => {
    const gaps = normalizeAndRankGaps([gap({ priority: "blocking", question: "Confirm scope?" })]);
    expect(validateGapContinuation({
      gaps, selectedGapIds: [], userAnswers: {},
      decisions: { G1: { handling: "provide_answer", resolution: "The client confirmed the stated scope." } },
    })).toEqual([]);
  });
});
