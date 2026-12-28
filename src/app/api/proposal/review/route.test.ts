import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  getState: vi.fn(),
  updateState: vi.fn(),
  invoke: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));
vi.mock("@/lib/workflow/graph", () => ({ getCompiledGraph: async () => m }));
vi.mock("@/lib/db", () => ({
  pool: { connect: async () => ({ query: m.query, release: m.release }) },
}));
vi.mock("../workflow/route", () => ({ POST: vi.fn() }));
vi.mock("@/lib/proposal/quality-gate", () => ({
  evaluateProposalQuality: () => ({ blocking: false }),
}));
vi.mock("@/lib/proposal/editorial-review", () => ({
  evaluateEditorialQuality: () => ({ blocking: false }),
}));
import { POST } from "./route";
import { emptyReviewDraft } from "@/lib/workflow/review-draft";
let values: Record<string, unknown>, next: string[];
const request = async (action: string, extra: object = {}) =>
  POST(
    new Request("http://localhost/api/proposal/review", {
      method: "POST",
      body: JSON.stringify({
        proposalId: "p1",
        kind: "clarification",
        action,
        ...extra,
      }),
    }),
  );
beforeEach(() => {
  vi.clearAllMocks();
  values = {
    clarificationQuestions: Array.from(
      { length: 70 },
      (_, i) => "Question " + (i + 1),
    ),
    proposalDraft: {},
  };
  next = ["retrieveCompanyKnowledgeNode"];
  m.getState.mockImplementation(async () => ({ values, next }));
  m.updateState.mockImplementation(async (_c, update) => {
    values = { ...values, ...update };
  });
});
describe("durable human review", () => {
  it("saves 10 of 70 answers and position without resuming; reload restores them", async () => {
    const { basis } = await (await request("load")).json();
    const draft = {
      ...emptyReviewDraft(),
      answers: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [
          "Question " + (i + 1),
          "Answer " + i,
        ]),
      ),
      position: "question:Question 10",
      revisit: ["question:Question 4"],
    };
    expect((await request("save", { basis, draft })).status).toBe(200);
    const recovered = await (await request("load")).json();
    expect(recovered.saved.draft).toEqual(draft);
    expect(m.invoke).not.toHaveBeenCalled();
    expect(next).toEqual(["retrieveCompanyKnowledgeNode"]);
  });
  it("rejects stale saves without changing the newer draft", async () => {
    const { basis } = await (await request("load")).json();
    await request("save", { basis, draft: emptyReviewDraft() });
    expect(
      (await request("save", { basis, draft: emptyReviewDraft() })).status,
    ).toBe(409);
    expect(m.updateState).toHaveBeenCalledTimes(1);
  });
  it("validates submit, keeps workflow paused, then requires separate continue", async () => {
    let { basis } = await (await request("load")).json();
    expect(
      (await request("submit", { basis, draft: emptyReviewDraft() })).status,
    ).toBe(422);
    const draft = {
      ...emptyReviewDraft(),
      answers: Object.fromEntries(
        (values.clarificationQuestions as string[]).map((q) => [q, "Answered"]),
      ),
    };
    expect((await request("submit", { basis, draft })).status).toBe(200);
    expect(m.invoke).not.toHaveBeenCalled();
    ({ basis } = await (await request("load")).json());
    expect((await request("continue", { basis })).status).toBe(200);
    expect(m.invoke).toHaveBeenCalledTimes(1);
  });
  it("invalidates submission after saving an edit and rejects writes after approval", async () => {
    values.clarificationQuestions = [];
    let { basis } = await (await request("load")).json();
    await request("submit", { basis, draft: emptyReviewDraft() });
    ({ basis } = await (await request("load")).json());
    await request("save", { basis, draft: emptyReviewDraft() });
    ({ basis } = await (await request("load")).json());
    expect((await request("continue", { basis })).status).toBe(409);
    next = [];
    expect(
      (await request("save", { basis, draft: emptyReviewDraft() })).status,
    ).toBe(409);
    expect(m.invoke).not.toHaveBeenCalled();
  });
  it("saves an incomplete manager review without approval or regeneration", async () => {
    next = ["managerReviewGateNode"];
    values = {
      proposalDraft: {},
      qualityFindingResolutions: {},
      requirementSectionOverrides: {},
      editorialResolutions: {},
    };
    const loaded = await (await request("load", { kind: "manager" })).json();
    const draft = {
      ...emptyReviewDraft(),
      feedback: { architecture: "Review this section tomorrow" },
      position: "finding-12",
      revisit: ["finding-12"],
    };
    expect(
      (
        await request("save", {
          kind: "manager",
          basis: loaded.basis,
          draft,
        })
      ).status,
    ).toBe(200);
    expect(m.invoke).not.toHaveBeenCalled();
    const workspace = values.reviewWorkspace as {
      manager: { draft: typeof draft };
    };
    expect(workspace.manager.draft).toEqual(draft);
  });
});
