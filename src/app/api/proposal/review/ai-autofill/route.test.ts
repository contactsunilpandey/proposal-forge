import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), getState: vi.fn() }));
vi.mock("@/lib/workflow/graph", () => ({ getCompiledGraph: async () => ({ getState: mocks.getState }) }));
vi.mock("@langchain/openai", () => ({ ChatOpenAI: class { withStructuredOutput() { return { invoke: mocks.invoke }; } } }));
import { POST } from "./route";

const request = (extra: object) => POST(new Request("http://localhost/api/proposal/review/ai-autofill", { method: "POST", body: JSON.stringify({ proposalId: "p1", kind: "clarification", ...extra }) }));

describe("development AI review auto-fill", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    mocks.invoke.mockReset(); mocks.getState.mockReset();
    mocks.getState.mockResolvedValue({ values: { clarificationQuestions: ["What timeline applies?"], gapAnalysis: { gaps: [] }, requirementAnalysis: {}, requirementEvidence: {} } });
  });

  it("refuses to call the model without explicit paid-call confirmation", async () => {
    const response = await request({});
    expect(response.status).toBe(400);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("returns structured source-grounded drafts and a rupee cost estimate", async () => {
    mocks.invoke.mockResolvedValue({ answers: [{ question: "What timeline applies?", answer: "The source states 12 weeks." }, { question: "invented", answer: "ignore" }], gaps: [] });
    const response = await request({ confirmPaidCall: true });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.answers).toEqual([{ question: "What timeline applies?", answer: "The source states 12 weeks." }]);
    expect(data.usage.estimatedCostInr).toBeGreaterThanOrEqual(0);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
});
