import { describe, expect, it } from "vitest";
import { StateGraph, MemorySaver, START, END } from "@langchain/langgraph";
import { WorkflowStateAnnotation } from "./state";
import { emptyReviewDraft } from "./review-draft";
describe("review workspace checkpoint compatibility", () => {
  it("retains partial drafts at the existing interrupt across graph instances", async () => {
    const saver = new MemorySaver();
    const build = () =>
      new StateGraph(WorkflowStateAnnotation)
        .addNode("clarificationQuestionsNode", () => ({}))
        .addNode("retrieveCompanyKnowledgeNode", () => ({}))
        .addEdge(START, "clarificationQuestionsNode")
        .addEdge("clarificationQuestionsNode", "retrieveCompanyKnowledgeNode")
        .addEdge("retrieveCompanyKnowledgeNode", END)
        .compile({
          checkpointer: saver,
          interruptBefore: ["retrieveCompanyKnowledgeNode"],
        });
    const config = { configurable: { thread_id: "partial-review-fixture" } },
      graph = build();
    await graph.invoke(
      {
        proposalId: "partial-review-fixture",
        userAnswers: {},
        qualityFindingResolutions: {
          keep: { action: "acknowledge_warning", note: "preserve" },
        },
        requirementSectionOverrides: {},
      },
      config,
    );
    const draft = {
      ...emptyReviewDraft(),
      answers: { Q1: "One answer" },
      position: "Q10",
      revisit: ["Q1"],
    };
    await graph.updateState(config, {
      reviewWorkspace: {
        clarification: { draft, savedAt: "2026-09-07T12:00:00Z" },
      },
    });
    const restored = await build().getState(config);
    expect(restored.next).toEqual(["retrieveCompanyKnowledgeNode"]);
    expect(restored.values.reviewWorkspace.clarification?.draft).toEqual(draft);
    expect(restored.values.qualityFindingResolutions.keep.note).toBe(
      "preserve",
    );
    expect(restored.values.userAnswers).toEqual({});
  });
});
