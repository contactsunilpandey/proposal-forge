import { describe, expect, it } from "vitest";
import { zodResponseFormat } from "openai/helpers/zod";
import { costingToCommercialBlock, countVisibleSectionWords, generatedProposalSectionSchema, materializeAuthoritativeEvidence, normalizeAndValidateSection } from "./structured-content";

const evidence = {
  sourceId: "E1", version: 1, documentId: null, fileName: "rfp.docx", documentType: "client_rfp",
  sectionTitle: null, chunkIndex: 1, pageNumber: null, paragraphIndex: null, worksheetName: null,
  tableId: null, cellRange: null, rowIndex: null, requirementIds: ["R-1"], excerpt: "Requirement",
};

describe("structured proposal content", () => {
  it("uses an API-compatible generation schema without model-authored source text", () => {
    const format = zodResponseFormat(generatedProposalSectionSchema, "generate_proposal_section");
    expect(format.json_schema.schema).toBeDefined();
    expect(generatedProposalSectionSchema.shape.evidence.element.shape).not.toHaveProperty("sourceText");
    expect(generatedProposalSectionSchema.parse({
      title: "Scope", summary: null,
      blocks: [{ type: "paragraph", text: "A grounded response.", evidenceIds: ["E1"], requirementIds: ["R-1"] }],
      evidence: [evidence],
    }).evidence).toEqual([evidence]);
  });

  it("preserves table rows and valid evidence references", () => {
    const section = normalizeAndValidateSection({
      title: "Scope",
      summary: null,
      blocks: [{ type: "table", title: null, headers: ["Requirement", "Response"], rows: [["R-1", "Line one\nLine two"]], evidenceIds: ["E1"], requirementIds: ["R-1"] }],
      evidence: [{ ...evidence, chunkIndex: null, excerpt: null }],
    });
    expect(section.blocks[0]).toMatchObject({ rows: [["R-1", "Line one\nLine two"]] });
  });

  it("rejects invented evidence identifiers", () => {
    expect(() => normalizeAndValidateSection({
      title: "Summary",
      summary: null,
      blocks: [{ type: "paragraph", text: "Claim", evidenceIds: ["missing"], requirementIds: [] }],
      evidence: [],
    })).toThrow(/Unknown evidence reference/);
  });

  it("maps commercial values without recalculation", () => {
    const block = costingToCommercialBlock("commercial.xlsx", [{
      tableId: "t1", sheetName: "Pricing", sheetIndex: 0, tableName: "Fees", range: "A1:B2",
      headers: ["Item", "Amount"], rows: [["Implementation", "1,250.00"]],
    }]);
    expect(block).toMatchObject({ type: "commercial", tables: [{ rows: [["Implementation", "1,250.00"]] }] });
  });

  it("materializes authoritative evidence for nested citations", () => {
    const catalog = [evidence];
    const result = materializeAuthoritativeEvidence({
      title: "Risks", summary: null, evidence: [],
      blocks: [{ type: "risks", items: [{ risk: "API limit", impact: "Delay", mitigation: "Validate", owner: null, evidenceIds: ["E1"] }] }],
    }, catalog);
    expect(result.evidence).toEqual(catalog);
  });

  it("drops invented citation labels while preserving valid authoritative citations", () => {
    const catalog = [evidence];
    const result = materializeAuthoritativeEvidence({
      title: "Constraints", summary: null, evidence: [],
      blocks: [
        { type: "paragraph", text: "Constraint", evidenceIds: ["constraints", "E1"], requirementIds: ["R-1"] },
        { type: "assumptions", items: [{ statement: "Assumption", category: "assumption", evidenceIds: ["constraints"] }] },
      ],
    }, catalog);
    expect(result.blocks[0]).toMatchObject({ evidenceIds: ["E1"] });
    expect(result.blocks[1]).toMatchObject({ items: [{ evidenceIds: [] }] });
    expect(result.evidence).toEqual(catalog);
  });

  it("validates every generated non-commercial block variant", () => {
    const sectionEvidence = [{ ...evidence, sectionTitle: "Requirements" }];
    const section = normalizeAndValidateSection({
      title: "Complete section",
      summary: null,
      evidence: sectionEvidence,
      blocks: [
        { type: "paragraph", text: "Grounded paragraph", evidenceIds: ["E1"], requirementIds: ["R-1"] },
        { type: "bullets", items: ["Grounded bullet"], evidenceIds: ["E1"], requirementIds: ["R-1"] },
        { type: "table", title: null, headers: ["A"], rows: [["B"]], evidenceIds: ["E1"], requirementIds: ["R-1"] },
        { type: "requirements", items: [{ id: "R-1", requirement: "Need", response: "Response", status: "confirmed", evidenceIds: ["E1"] }] },
        { type: "risks", items: [{ risk: "Risk", impact: "Impact", mitigation: "Mitigation", owner: null, evidenceIds: ["E1"] }] },
        { type: "milestones", items: [{ phase: "Phase", timing: "Week 1", deliverables: ["Output"], dependencies: [], evidenceIds: ["E1"] }] },
        { type: "assumptions", items: [{ statement: "Assumption", category: "assumption", evidenceIds: ["E1"] }] },
      ],
    });
    expect(section.blocks).toHaveLength(7);
  });

  it("compacts complete blocks deterministically instead of stopping the workflow", () => {
    const blocks = Array.from({ length: 5 }, (_, index) => ({
      type: "paragraph" as const,
      text: [`part${index}`, ...Array.from({ length: 180 }, () => "word")].join(" "),
      evidenceIds: [],
      requirementIds: [],
    }));
    const section = normalizeAndValidateSection({
      title: "Long section", summary: null, evidence: [],
      blocks,
    }, { maxWords: 900 });
    expect(countVisibleSectionWords(section)).toBeLessThanOrEqual(900);
    expect(section.blocks.length).toBe(4);
  });

  it("rejects an indivisible structured block larger than the complete section budget", () => {
    expect(() => normalizeAndValidateSection({
      title: "Oversized table", summary: null, evidence: [],
      blocks: [{ type: "table", title: null, headers: ["A"], rows: Array.from({ length: 10 }, () => [Array.from({ length: 120 }, () => "word").join(" ")]), evidenceIds: [], requirementIds: [] }],
    }, { maxWords: 900 })).toThrow(/cannot fit/);
  });
});
