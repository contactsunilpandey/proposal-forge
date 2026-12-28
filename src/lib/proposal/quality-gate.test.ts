import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProposalDraft } from "@/lib/workflow/state";
import { applyRequirementMappingDecisions, classifyProposalClaim, evaluateLegacyProposalQuality as evaluateProposalQuality, normalizeRequirements, stableId } from "./quality-gate";

const evidence = [{ sourceId: "EV-1", version: 1, documentId: "doc-1", fileName: "rfp.docx", documentType: "client_rfp", sectionTitle: "Scope", chunkIndex: 2, pageNumber: 4, paragraphIndex: 7, worksheetName: null, tableId: null, cellRange: null, rowIndex: null, requirementIds: ["REQ-1"], excerpt: "REQ-1 The supplier response must address audit history." }];

describe("Historical Release 2 keyword policy compatibility (not the current semantic gate)", () => {
  it("treats the noun commitment as commitment language", () => {
    const report = evaluateProposalQuality({
      requirements: [], evidence: [],
      proposal: { conclusion: { title: "Conclusion", blocks: [{ type: "paragraph", text: "Our commitment is to deliver a production platform.", evidenceIds: [], requirementIds: [] }], evidence: [], summary: null } },
    });
    expect(report.findings.some((finding) => finding.code === "unsupported_claim")).toBe(true);
  });
  it("creates stable requirement identifiers independent of list order", () => {
    const first = normalizeRequirements({ functionalRequirements: ["Provide audit history", "Support approvals"] }, []);
    const second = normalizeRequirements({ functionalRequirements: ["Support approvals", "Provide audit history"] }, []);
    expect(first.map((item) => item.id).sort()).toEqual(second.map((item) => item.id).sort());
    expect(stableId("REQ", "Provide audit history")).toBe(stableId("REQ", "provide  audit-history"));
  });

  it("preserves lettered source requirement identifiers during normalization", () => {
    const requirements = normalizeRequirements({
      functionalRequirements: ["REQ-F006: Support search and export."],
      nonFunctionalRequirements: ["REQ-N002 requires controlled access."],
      constraints: ["NFR-001 must remain auditable."],
    }, []);
    expect(requirements.map(item => item.id)).toEqual(["REQ-F006", "REQ-N002", "NFR-001"]);
    expect(requirements.every(item => item.sourceRequirementIds[0] === item.id)).toBe(true);
  });

  it("blocks unresolved mandatory requirements and unsupported commitments", () => {
    const requirements = [{ id: "REQ-1", version: 1, classification: "mandatory" as const, statement: "Audit history", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-1"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence, blocks: [{ type: "paragraph", text: "We will guarantee complete compliance.", evidenceIds: ["EV-1"], requirementIds: [] }] } };
    const report = evaluateProposalQuality({ requirements, proposal, evidence, generatedAt: "2026-08-30T00:00:00.000Z" });
    expect(report.blocking).toBe(true);
    expect(report.findings.map((item) => item.code)).toEqual(expect.arrayContaining(["requirement_unresolved", "unsupported_claim"]));
  });

  it("accepts addressed requirements backed by authorized supplier evidence", () => {
    const supplier = { ...evidence[0], sourceId: "EV-KB", documentType: "approved_company_knowledge", requirementIds: ["REQ-1"] };
    const requirements = [{ id: "REQ-1", version: 1, classification: "mandatory" as const, statement: "Audit history", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-1"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence: [supplier], blocks: [{ type: "requirements", items: [{ id: "REQ-1", requirement: "Audit history", response: "The proposed platform will provide audit history.", status: "proposed", evidenceIds: ["EV-KB"] }] }] } };
    const report = evaluateProposalQuality({ requirements, proposal, evidence: [supplier], generatedAt: "2026-08-30T00:00:00.000Z" });
    expect(report.blocking).toBe(false);
    expect(report.coverage[0].resolution).toBe("addressed");
  });

  it("matches source requirement identifiers to normalized requirements", () => {
    const requirements = [{ id: "REQ-NORMALIZED", version: 1, classification: "mandatory" as const, statement: "Audit history", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-1"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence, blocks: [{ type: "paragraph", text: "Proposed audit history", evidenceIds: ["EV-1"], requirementIds: ["REQ-1"] }] } };
    const report = evaluateProposalQuality({ requirements, proposal, evidence });
    expect(report.coverage[0]).toMatchObject({ resolution: "addressed", proposalSectionKeys: ["solution"] });
  });

  it("applies a reviewer-confirmed requirement-to-section mapping", () => {
    const requirements = [{ id: "REQ-1", version: 1, classification: "mandatory" as const, statement: "Audit history", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: [], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence, blocks: [{ type: "paragraph", text: "Proposed audit history", evidenceIds: ["EV-1"], requirementIds: [] }] } };
    const report = evaluateProposalQuality({ requirements, proposal, evidence, requirementSectionOverrides: { "REQ-1": { sectionKey: "solution", resolution: "addressed" } } });
    expect(report.coverage[0]).toMatchObject({ resolution: "addressed", proposalSectionKeys: ["solution"] });
    expect(report.findings.some((item) => item.code === "requirement_unresolved")).toBe(false);
  });

  it("reports invalid evidence without throwing", () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text: "Proposed response", evidenceIds: ["missing"], requirementIds: [] }] } };
    expect(() => evaluateProposalQuality({ requirements: [], proposal, evidence: [] })).not.toThrow();
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [] }).findings[0]).toMatchObject({ code: "invalid_evidence", severity: "blocking" });
  });

  it("reconciles stale generated requirement statuses with authoritative manager mappings", () => {
    const requirements = [{ id: "REQ-NORMALIZED", version: 1, classification: "mandatory" as const, statement: "Task association", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-F002"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = {
      understanding: {
        title: "Understanding", evidence,
        blocks: [{ type: "requirements", items: [{ id: "REQ-F002", requirement: "Associate every record to a task", response: "The proposed solution supports task association.", status: "excluded", evidenceIds: ["EV-1"] }] }],
      },
    };
    const addressed = applyRequirementMappingDecisions(proposal, requirements, { "REQ-NORMALIZED": { sectionKey: "understanding", resolution: "addressed" } });
    expect(addressed.understanding.blocks?.[0]).toMatchObject({ type: "requirements", items: [{ id: "REQ-F002", status: "proposed" }] });
    expect(proposal.understanding.blocks?.[0]).toMatchObject({ type: "requirements", items: [{ id: "REQ-F002", status: "excluded" }] });
    expect(evaluateProposalQuality({ requirements, proposal: addressed, evidence }).findings.some((finding) => finding.code === "contradiction")).toBe(false);

    const excluded = applyRequirementMappingDecisions(addressed, requirements, { "REQ-NORMALIZED": { sectionKey: "understanding", resolution: "excluded" } });
    expect(excluded.understanding.blocks?.[0]).toMatchObject({ type: "requirements", items: [{ id: "REQ-F002", status: "excluded" }] });
  });

  it("deduplicates requirement and evidence identifiers in findings", () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", evidence, blocks: [{ type: "paragraph", text: "We will guarantee delivery.", evidenceIds: ["EV-1", "EV-1"], requirementIds: ["REQ-1", "REQ-1"] }] } };
    const finding = evaluateProposalQuality({ requirements: [], proposal, evidence }).findings.find((item) => item.code === "unsupported_claim")!;
    expect(finding.requirementIds).toEqual(["REQ-1"]);
    expect(finding.evidenceIds).toEqual(["EV-1"]);
  });

  it("allows acknowledged warnings but keeps unresolved blockers blocking", () => {
    const proposal: ProposalDraft = { scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text: "Delivery timing is TBD, but we will guarantee delivery.", evidenceIds: [], requirementIds: [] }] } };
    const initial = evaluateProposalQuality({ requirements: [], proposal, evidence: [], generatedAt: "2026-09-01T00:00:00.000Z" });
    const warning = initial.findings.find((finding) => finding.severity === "warning")!;
    const updated = evaluateProposalQuality({ requirements: [], proposal, evidence: [], qualityFindingResolutions: { [warning.id]: { action: "acknowledge_warning", note: "Reviewed" } }, generatedAt: "2026-09-01T00:00:00.000Z" });
    expect(updated.summary.warning).toBe(0);
    expect(updated.blocking).toBe(true);
    expect(updated.findings.some((finding) => finding.severity === "blocking")).toBe(true);
  });

  it("does not treat a client-grounded requirement statement as a supplier commitment", () => {
    const proposal: ProposalDraft = { understanding: { title: "Understanding", evidence, blocks: [{ type: "paragraph", text: "The client requires that the supplier shall retain audit history.", evidenceIds: ["EV-1"], requirementIds: ["REQ-1"] }] } };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence });
    expect(report.findings.some((item) => item.code === "unsupported_claim")).toBe(false);
  });

  it("maps F001-style block references to REQ-F001 normalized coverage", () => {
    const requirements = [{ id: "REQ-F001", version: 1, classification: "mandatory" as const, statement: "Support case intake", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-F001"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = {
      solution: { title: "Proposed Solution", evidence, blocks: [{ type: "paragraph", text: "The proposed case intake workflow is described here.", evidenceIds: ["EV-1"], requirementIds: ["F001"] }] },
      modules: { title: "Functional Modules", evidence, blocks: [{ type: "paragraph", text: "Case Intake module capabilities and boundaries.", evidenceIds: ["EV-1"], requirementIds: ["F001"] }] },
    };
    const row = evaluateProposalQuality({ requirements, proposal, evidence }).coverage[0];
    expect(row).toMatchObject({ resolution: "addressed", proposalSectionKeys: ["solution", "modules"] });
    expect(row.evidenceIds).toContain("EV-1");
  });

  it("treats an identified RFP service target as a reported requirement", () => {
    const proposal: ProposalDraft = { understanding: { title: "Understanding", evidence, blocks: [{ type: "paragraph", text: "REQ-N001 specifies a 99.9% monthly availability target.", evidenceIds: ["EV-1"], requirementIds: ["REQ-N001"] }] } };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence });
    expect(report.findings.some((item) => item.code === "unsupported_claim")).toBe(false);
  });

  it("accepts the observed RFP scope and future-phase passage with client evidence", () => {
    const text = "The RFP identifies Northstar ERP and the Document Repository as existing enterprise systems and requires integration with the existing environment rather than replacement. The RFP identifies mobile capabilities, advanced analytics, AI-assisted operational search, and additional sites as potential future-phase capabilities.";
    const proposal: ProposalDraft = { scope: { title: "Scope of Work", evidence, blocks: [{ type: "paragraph", text, evidenceIds: ["EV-1"], requirementIds: ["REQ-F001"] }] } };
    expect(classifyProposalClaim(text, "Scope of Work")).toBe("client_requirement");
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence }).findings.some(item => item.code === "unsupported_claim")).toBe(false);
  });

  it("allows proposed evaluation against numeric RFP targets but blocks supplier guarantees", () => {
    const proposed: ProposalDraft = { solution: { title: "Proposed Solution", evidence, blocks: [{ type: "paragraph", text: "The proposed architecture will be evaluated against Northstar's 99.9% availability requirement and RTO target of 4 hours.", evidenceIds: ["EV-1"], requirementIds: ["REQ-N001"] }] } };
    expect(classifyProposalClaim(proposed.solution.blocks![0].type === "paragraph" ? proposed.solution.blocks![0].text : "")).toBe("proposed_approach");
    expect(evaluateProposalQuality({ requirements: [], proposal: proposed, evidence }).blocking).toBe(false);
    const guarantee: ProposalDraft = { solution: { title: "Proposed Solution", evidence, blocks: [{ type: "paragraph", text: "The supplier guarantees 99.9% availability and will deliver mobile capabilities in Phase 1.", evidenceIds: ["EV-1"], requirementIds: ["REQ-N001"] }] } };
    expect(evaluateProposalQuality({ requirements: [], proposal: guarantee, evidence }).findings).toContainEqual(expect.objectContaining({ code: "unsupported_claim", severity: "blocking" }));
  });

  it("checks a supplier-created exclusion but not an RFP-attributed future phase", () => {
    const exclusion: ProposalDraft = { scope: { title: "Scope", evidence, blocks: [{ type: "paragraph", text: "We exclude mobile development from the delivery scope.", evidenceIds: ["EV-1"], requirementIds: [] }] } };
    expect(evaluateProposalQuality({ requirements: [], proposal: exclusion, evidence }).blocking).toBe(true);
  });

  it("keeps the semantic finding ID stable across rephrasing while changing its content fingerprint", () => {
    const make = (text: string): ProposalDraft => ({ scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text, evidenceIds: [], requirementIds: ["REQ-1"] }] } });
    const first = evaluateProposalQuality({ requirements: [], proposal: make("We will guarantee delivery."), evidence: [] }).findings.find(item => item.code === "unsupported_claim")!;
    const second = evaluateProposalQuality({ requirements: [], proposal: make("The supplier will guarantee delivery."), evidence: [] }).findings.find(item => item.code === "unsupported_claim")!;
    expect(second.id).toBe(first.id);
    expect(second.fingerprint).not.toBe(first.fingerprint);
    const resolved = evaluateProposalQuality({ requirements: [], proposal: make("The RFP identifies delivery as a client requirement."), evidence: [] });
    expect(resolved.findings.some(item => item.code === "unsupported_claim")).toBe(false);
  });

  it("re-evaluates a changed warning instead of applying a stale acknowledgement", () => {
    const make = (text: string): ProposalDraft => ({ scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text, evidenceIds: [], requirementIds: [] }] } });
    const first = evaluateProposalQuality({ requirements: [], proposal: make("Delivery timing is TBD."), evidence: [] }).findings.find(item => item.code === "ambiguity")!;
    const changed = evaluateProposalQuality({ requirements: [], proposal: make("Delivery timing is to be agreed."), evidence: [], qualityFindingResolutions: { [first.id]: { action: "acknowledge_warning", note: "Reviewed", findingFingerprint: first.fingerprint } } });
    expect(changed.findings.some(item => item.code === "ambiguity")).toBe(true);
  });

  it("accepts qualified client-requirement and RFP acceptance restatements", () => {
    const requirementText: ProposalDraft = { understanding: { title: "Understanding", evidence, blocks: [{ type: "paragraph", text: "The following outlines the client requirements alongside our proposed responses, as specified in the RFP and subject to validation during discovery.", evidenceIds: ["EV-1"], requirementIds: ["REQ-1"] }] } };
    expect(evaluateProposalQuality({ requirements: [], proposal: requirementText, evidence }).blocking).toBe(false);

    const acceptanceTable: ProposalDraft = { successCriteria: { title: "Success Criteria", evidence, blocks: [{ type: "table", title: "RFP-Mandated Service Levels", headers: ["Criteria", "Target"], rows: [["Availability", "Platform must achieve 99.9% uptime"]], evidenceIds: ["EV-1"], requirementIds: ["REQ-1"] }] } };
    expect(evaluateProposalQuality({ requirements: [], proposal: acceptanceTable, evidence }).blocking).toBe(false);
  });

  it("does not reopen an explicit assumption as an unsupported commitment", () => {
    const proposal: ProposalDraft = { assumptions: { title: "Assumptions", evidence: [], blocks: [{ type: "assumptions", items: [{ statement: "Explicit assumption: the proposed solution is expected to support audit history.", category: "assumption", evidenceIds: [] }] }] } };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [] });
    expect(report.findings.some((item) => item.code === "unsupported_claim")).toBe(false);
  });

  it("checks risk descriptions separately from explicitly qualified mitigations", () => {
    const proposal: ProposalDraft = {
      risks: {
        title: "Risks and Mitigation", evidence,
        blocks: [{
          type: "risks",
          items: [{
            risk: "Incomplete acceptance criteria may delay milestone approval.",
            impact: "There is a risk of rework or delayed payments.",
            mitigation: "Explicit assumption: milestone acceptance will use documented test evidence, subject to client validation.",
            owner: "Joint", evidenceIds: ["EV-1"],
          }],
        }],
      },
    };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence });
    expect(report.findings.some((finding) => finding.code === "unsupported_claim")).toBe(false);
  });

  it("still blocks an unqualified commitment in a risk mitigation", () => {
    const proposal: ProposalDraft = {
      risks: {
        title: "Risks and Mitigation", evidence: [],
        blocks: [{
          type: "risks",
          items: [{
            risk: "Incomplete acceptance criteria may delay approval.", impact: "Schedule delay.",
            mitigation: "The supplier will guarantee approval within five days.", owner: "Supplier", evidenceIds: [],
          }],
        }],
      },
    };
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence: [] }).findings)
      .toEqual(expect.arrayContaining([expect.objectContaining({ code: "unsupported_claim", blockLocation: "risks.blocks[0]" })]));
  });

  it("blocks unsupported numeric benefit targets but allows qualified assumptions", () => {
    const proposal: ProposalDraft = { benefits: { title: "Benefits", evidence: [], blocks: [{ type: "paragraph", text: "The solution will reduce processing time by 30%.", evidenceIds: [], requirementIds: [] }] } };
    const report = evaluateProposalQuality({ requirements: [], proposal, evidence: [] });
    expect(report.findings.some((item) => item.message.includes("Measurable benefit target"))).toBe(true);
    const assumption: ProposalDraft = { benefits: { title: "Benefits", evidence: [], blocks: [{ type: "assumptions", items: [{ statement: "Explicit assumption: a 30% processing-time reduction is targeted, subject to baseline validation.", category: "assumption", evidenceIds: [] }] }] } };
    expect(evaluateProposalQuality({ requirements: [], proposal: assumption, evidence: [] }).blocking).toBe(false);
  });

  it("distinguishes client requirement evidence from supplier capability evidence", () => {
    const requirements = [{ id: "REQ-1", version: 1, classification: "mandatory" as const, statement: "Audit history", authoritativeEvidenceIds: ["EV-1"], sourceRequirementIds: ["REQ-1"], lineage: { supersedesId: null, mergedFromIds: [] } }];
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence, blocks: [{ type: "paragraph", text: "Proposed audit history", evidenceIds: ["EV-1"], requirementIds: ["REQ-1"] }] } };
    expect(evaluateProposalQuality({ requirements, proposal, evidence }).coverage[0].evidenceStatus).toBe("client_requirement_only");
  });

  it("requires a noted manager authorization and never lets warnings block approval", () => {
    const proposal: ProposalDraft = { solution: { title: "Solution", evidence, blocks: [{ type: "paragraph", text: "We will guarantee compliance where possible.", evidenceIds: ["EV-1"], requirementIds: [] }] } };
    const initial = evaluateProposalQuality({ requirements: [], proposal, evidence, generatedAt: "2026-08-30T00:00:00.000Z" });
    const blocker = initial.findings.find((item) => item.code === "unsupported_claim")!;
    expect(initial.summary.warning).toBe(1);
    expect(evaluateProposalQuality({ requirements: [], proposal, evidence, qualityFindingResolutions: { [blocker.id]: { action: "manager_authorize", note: "" } } }).blocking).toBe(true);
    const authorized = evaluateProposalQuality({ requirements: [], proposal, evidence, qualityFindingResolutions: { [blocker.id]: { action: "manager_authorize", note: "Approved by accountable manager." } } });
    expect(authorized.blocking).toBe(false);
    expect(authorized.summary.warning).toBe(1);
  });

  it("ships an idempotent versioned persistence migration", () => {
    const sql = readFileSync(resolve(process.cwd(), "db/migrations/007_evidence_quality.sql"), "utf8");
    expect(sql.match(/CREATE TABLE IF NOT EXISTS/g)?.length).toBe(4);
    expect(sql).toContain("supersedes_id");
    expect(sql).toContain("merged_from_ids");
    expect(sql).toContain("proposal_quality_findings");
  });
});
