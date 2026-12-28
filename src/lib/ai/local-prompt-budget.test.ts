import { describe, expect, it } from "vitest";
import { buildLocalSectionPrompt } from "./local-prompt-budget";
import type { EvidenceReference } from "@/lib/proposal/structured-content";

const requirement = (id: string, statement: string) => ({
  id, version: 1, classification: "mandatory" as const, statement,
  authoritativeEvidenceIds: [`E-${id}`], sourceRequirementIds: [id],
  lineage: { supersedesId: null, mergedFromIds: [] },
});

const evidence = (id: string, requirementId: string, sourceText: string): EvidenceReference => ({
  sourceId: id, version: 1, documentId: "doc", fileName: "RFP.docx", documentType: "client_rfp",
  sectionTitle: null, chunkIndex: 0, pageNumber: 1, paragraphIndex: 0, worksheetName: null,
  tableId: null, cellRange: null, rowIndex: null, requirementIds: [requirementId], excerpt: sourceText.slice(0, 100), sourceText,
});

describe("local section prompt budget", () => {
  it("selects section-relevant and requirement-linked material within a hard budget", () => {
    const result = buildLocalSectionPrompt({
      sectionKey: "architecture", sectionName: "Architecture",
      sectionInstructions: "Describe identity, security, integration, and data flows.",
      requirements: [
        requirement("SEC-1", "Identity access must use role-based permissions."),
        requirement("TRN-1", "Training material must be supplied."),
      ],
      gaps: [
        { id: "G1", category: "missing_information", priority: "material", topic: "security", statement: "Identity roles are undefined.", question: null, assumption: null, resolution: null, handling: "resolve_during_discovery", requirementIds: ["SEC-1"], evidenceIds: [] },
      ],
      userAnswers: { identity: "Roles will be confirmed during Discovery." },
      gapDecisions: { G1: { handling: "resolve_during_discovery", resolution: "Confirm roles during Discovery." } },
      evidence: [
        evidence("E-SEC-1", "SEC-1", "Role-based access is required for operating zones."),
        evidence("E-TRN-1", "TRN-1", "Training material must be supplied."),
      ],
      similarProposals: [{ title: "Identity delivery", summary: "Role design structure." }],
    }, 6000);
    expect(result.requirements[0].id).toBe("SEC-1");
    expect(result.evidence[0].sourceId).toBe("E-SEC-1");
    expect(JSON.stringify(result).length).toBeLessThan(6000);
  });

  it("is deterministic", () => {
    const input = {
      sectionKey: "scope", sectionName: "Scope", sectionInstructions: "Define scope and exclusions.",
      requirements: [requirement("S1", "Offline operations are in scope.")], gaps: [], userAnswers: {}, gapDecisions: {},
      evidence: [evidence("E-S1", "S1", "Offline operations are required.")], similarProposals: [],
    };
    expect(buildLocalSectionPrompt(input)).toEqual(buildLocalSectionPrompt(input));
  });
});
