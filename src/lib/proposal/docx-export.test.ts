import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  buildExportFilename,
  buildProposalDocxBuffer,
  INTERNAL_DRAFT_WATERMARK,
  resolveExportMode,
  type BuildProposalDocxInput,
} from "./docx-export";
import type { ProposalQualityReport } from "./quality-gate";
import type { EditorialReviewReport } from "./editorial-review";

async function extractDocxXml(arrayBuffer: ArrayBuffer) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
  const headerXmls: string[] = [];
  const footerXmls: string[] = [];

  for (const [name, entry] of Object.entries(zip.files)) {
    if (/^word\/header\d+\.xml$/i.test(name)) {
      headerXmls.push(await entry.async("string"));
    } else if (/^word\/footer\d+\.xml$/i.test(name)) {
      footerXmls.push(await entry.async("string"));
    }
  }

  return {
    documentXml,
    headersText: headerXmls.join("\n"),
    footersText: footerXmls.join("\n"),
    allXml: [documentXml, ...headerXmls, ...footerXmls].join("\n"),
  };
}

function makeSampleInput(overrides: Partial<BuildProposalDocxInput> = {}): BuildProposalDocxInput {
  const qualityReport = {
    blocking: true,
    findings: [
      { id: "QF-1", severity: "blocking", code: "unsupported_claim", message: "Needs authority" },
      { id: "QF-2", severity: "warning", code: "warning_note", message: "Minor note" },
    ],
    coverage: [
      {
        requirementId: "REQ-1",
        statement: "Integrate ERP hourly.",
        classification: "mandatory",
        resolution: "unresolved",
        proposalSectionKeys: ["scope"],
        evidenceStatus: "client_requirement_only",
        evidenceIds: ["EV-1"],
      },
      {
        requirementId: "REQ-2",
        statement: "Provide training.",
        classification: "mandatory",
        resolution: "addressed",
        proposalSectionKeys: ["scope"],
        evidenceStatus: "supplier_evidence",
        evidenceIds: ["EV-2"],
      },
    ],
    semanticReviewStatus: { status: "needs_human_review", message: "1 blocker pending" },
  } as unknown as ProposalQualityReport;

  const editorialReview = {
    blocking: true,
    findings: [
      { id: "EF-1", severity: "blocking", code: "duplicate", message: "Duplicate text" },
    ],
  } as unknown as EditorialReviewReport;

  return {
    proposalId: "prop-123",
    proposal: {
      scope: {
        title: "Scope & Architecture",
        content: "We will deliver the scoped migration phases as outlined in the client brief.",
      },
    },
    mode: "draft",
    proposalTitle: "Northstar ERP Proposal",
    clientName: "Northstar Corp",
    supplierName: "Acme Consulting",
    version: "1.0",
    generatedDate: "25 December 2026",
    managerApproved: false,
    qualityReport,
    editorialReview,
    ...overrides,
  };
}

describe("resolveExportMode", () => {
  it("defaults omitted or empty mode to draft and rejects unknown values", () => {
    expect(resolveExportMode(null)).toBe("draft");
    expect(resolveExportMode("")).toBe("draft");
    expect(resolveExportMode("draft")).toBe("draft");
    expect(resolveExportMode("final")).toBe("final");
    expect(resolveExportMode("FINAL")).toBeNull();
    expect(resolveExportMode("preview")).toBeNull();
  });
});

describe("buildExportFilename", () => {
  it("uses unmistakable INTERNAL-DRAFT and FINAL suffixes", () => {
    expect(buildExportFilename("abc-123", "draft")).toBe("proposal-abc-123-INTERNAL-DRAFT.docx");
    expect(buildExportFilename("abc-123", "final")).toBe("proposal-abc-123-FINAL.docx");
    expect(buildExportFilename("../bad id", "draft")).toBe("proposal-bad-id-INTERNAL-DRAFT.docx");
  });
});

describe("buildProposalDocxBuffer", () => {
  it("watermarks headers, footers, cover page, and blocker summary in draft mode", async () => {
    const buffer = await buildProposalDocxBuffer(makeSampleInput({ mode: "draft" }));
    const { documentXml, headersText, footersText } = await extractDocxXml(buffer);

    expect(headersText).toContain(INTERNAL_DRAFT_WATERMARK);
    expect(footersText).toContain(INTERNAL_DRAFT_WATERMARK);
    expect(documentXml).toContain(INTERNAL_DRAFT_WATERMARK);
    expect(documentXml).toContain("Pending Manager Review approval");
    expect(documentXml).toContain("Internal review only");
    expect(documentXml).toContain("Internal Review Status");
    expect(documentXml).toContain("Blocking quality findings");
    expect(documentXml).toContain("Blocking writing findings");
    expect(documentXml).toContain("Unresolved requirements");
    expect(documentXml).not.toContain("For client review");
  });

  it("produces a clean client-facing DOCX with zero draft watermarks in final mode", async () => {
    const buffer = await buildProposalDocxBuffer(
      makeSampleInput({
        mode: "final",
        managerApproved: true,
        qualityReport: {
          blocking: false,
          findings: [],
          coverage: [],
          semanticReviewStatus: { status: "complete", message: "Clean" },
        } as unknown as ProposalQualityReport,
        editorialReview: { blocking: false, findings: [] } as unknown as EditorialReviewReport,
      }),
    );
    const { documentXml, allXml } = await extractDocxXml(buffer);

    expect(allXml).not.toContain("INTERNAL DRAFT");
    expect(allXml).not.toContain("NOT FOR CLIENT DELIVERY");
    expect(allXml).not.toContain("Internal Review Status");
    expect(documentXml).toContain("For client review");
  });
});
