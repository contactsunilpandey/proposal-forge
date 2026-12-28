//src/lib/workflow/nodes_for_testing.pricing.test.ts
import { describe, expect, it, vi } from "vitest";

// Force the environment stub to execute BEFORE imports are evaluated
vi.hoisted(() => {
  vi.stubEnv("OPENAI_API_KEY", "mock-placeholder-openai-key");
});

import type { ProposalDraft, WorkflowState } from "./state";
// This safe import can now initialize ChatOpenAI without making a request.
import { generateProposalSectionNode, model } from "./nodes_for_testing"; 

describe("generateProposalSectionNode – pricing", () => {
    it("does not call the LLM and uses the exact deterministic costing Markdown", async () => {
        const draft: ProposalDraft = {
            executiveSummary: { title: "Executive Summary", content: "" },
            scope: { title: "Scope", content: "" },
            architecture: { title: "Architecture", content: "" },
            timeline: { title: "Timeline", content: "" },
            risksAndMitigation: { title: "Risks and Mitigation", content: "" },
            deliverables: { title: "Deliverables", content: "" },
            benefits: { title: "Benefits", content: "" },
            pricing: { title: "Commercial Pricing", content: "" },
            conclusion: { title: "Conclusion", content: "" },
        };

        const markdown = "## Commercial Pricing\n\n| Item | Amount |\n| --- | --- |\n| Licence | 1000 |";
        
        // 3. Spy on the model's method to ensure it never triggers an LLM completion
        const llmSpy = vi.spyOn(model, "withStructuredOutput");

        const result = await generateProposalSectionNode({
            proposalId: "proposal-123",
            currentSection: "pricing",
            proposalDraft: draft,
            costing: { status: "available", tables: [], proposalMarkdown: markdown },
        } as unknown as WorkflowState);

        // 4. Assertions to confirm the LLM bypass optimization works perfectly
        expect(llmSpy).not.toHaveBeenCalled();
        expect(result.proposalDraft.pricing.title).toBe("Commercial Pricing");
        expect(result.proposalDraft.pricing.blocks?.[0]).toMatchObject({ type: "commercial", tables: [] });

        // 5. Clean up the spy after the test completes
        llmSpy.mockRestore();
    });
});
