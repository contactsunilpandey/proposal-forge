import { beforeEach, describe, expect, it, vi } from "vitest";

const graph = vi.hoisted(() => ({
  getState: vi.fn(),
  getStateHistory: vi.fn(),
  updateState: vi.fn(),
  invoke: vi.fn(),
}));
const persistQualityReport = vi.hoisted(() => vi.fn());
const persistQualityDecision = vi.hoisted(() => vi.fn());
const semanticReviewer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/proposal/claim-review-model", () => ({ createClaimReviewer: () => semanticReviewer }));
vi.mock("@/lib/workflow/nodes", () => ({ fastModel: {} }));

vi.mock("@/lib/db", () => ({ pool: { connect: vi.fn(async () => ({ query: vi.fn(), release: vi.fn() })) } }));
vi.mock("@/lib/workflow/graph", () => ({ getCompiledGraph: vi.fn(async () => graph) }));
vi.mock("@/lib/proposal/quality-repository", () => ({ persistQualityReport, persistQualityDecision }));

import { POST } from "./route";
import {pool as actionPool} from '@/lib/db';

it("resumes a saved LangGraph task error without requiring a separate workflowError update", async () => {
  vi.clearAllMocks();
  const failed = {
    values: { proposalId: "proposal-1", workflowStatus: "running", workflowError: null },
    next: ["generateProposalSectionNode"],
    tasks: [{ name: "generateProposalSectionNode", error: { message: "Invalid structured output schema" } }],
  };
  graph.getState.mockResolvedValueOnce(failed).mockResolvedValueOnce({
    values: { proposalId: "proposal-1", workflowError: null },
    next: ["generateProposalSectionNode"], tasks: [{ name: "generateProposalSectionNode" }],
  });
  const response = await POST(new Request("http://localhost/api/proposal/workflow", {
    method: "POST", body: JSON.stringify({ proposalId: "proposal-1", action: "RETRY" }),
  }));
  expect(response.status).toBe(200);
  expect(graph.updateState).not.toHaveBeenCalled();
  expect(graph.invoke).toHaveBeenCalledWith(null, expect.objectContaining({ configurable: { thread_id: "proposal-1" } }));
});

it('preserves the JSON action response when the database disconnects during lock cleanup',async()=>{
  vi.clearAllMocks();
  const release=vi.fn();
  vi.mocked(actionPool.connect).mockResolvedValueOnce({query:vi.fn(async(sql:string)=>{if(sql.includes('pg_advisory_unlock'))throw new Error('Disconnected');}),release} as never);
  graph.getState.mockResolvedValue({values:{},next:[]});
  const response=await POST(new Request('http://localhost/api/proposal/workflow',{method:'POST',body:JSON.stringify({proposalId:'test',action:'INVALID'})}));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({error:'Invalid action.'});
  expect(release).toHaveBeenCalledWith(true);
  expect(semanticReviewer).not.toHaveBeenCalled();
});

describe("Roadmap v1.1 current-state revalidation", () => {
  beforeEach(() => { vi.clearAllMocks(); delete (semanticReviewer as { batch?: unknown }).batch; graph.getState.mockReset(); graph.updateState.mockReset(); });
  const request = (action: string, extra: object = {}) => new Request("http://localhost/api/proposal/workflow", { method: "POST", body: JSON.stringify({ proposalId: "proposal-1", action, ...extra }) });
  const neutral = (text: string) => ({ claims: [{ quote: text, classification: "neutral", obligationOwner: "none", actor: "narrator", subject: "overview", predicate: "introduce", modality: "narrative", material: false, materialTerms: [], supportedEvidenceIds: [], sourceEntailsClaim: false, materiallyStrengthened: false, confidence: 1, explanation: "Non-material heading.", previousClaimId: null }] });

  it("reviews current text, retains decisions and checkpoints only the assessment without invoking generation", async () => {
    const proposalDraft = { scope: { title: "Scope", blocks: [{ type: "paragraph", text: "Overview.", evidenceIds: [], requirementIds: [] }] } };
    let values = { proposalDraft, qualityFindingResolutions: { OLD: { action: "revise", note: "Keep me" } }, qualityRevalidationAttempts: { OLD: 1 } } as Record<string, unknown>;
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    semanticReviewer.mockImplementation(async p => neutral(p.text));
    const response = await POST(request("REVALIDATE_QUALITY"));
    expect(response.status).toBe(200);
    expect(values.proposalDraft).toBe(proposalDraft);
    expect(values.qualityFindingResolutions).toEqual({ OLD: { action: "revise", note: "Keep me" } });
    expect(values.qualityRevalidationAttempts).toEqual({ OLD: 1 });
    expect(values.qualityReport).toMatchObject({ blocking: false, policyVersion: "roadmap-v1.1" });
    expect(graph.invoke).not.toHaveBeenCalled();
    await POST(request("REVALIDATE_QUALITY"));
    expect(semanticReviewer).toHaveBeenCalledTimes(1);
  });

  it("repairs lettered requirement identifiers in a saved proposal during revalidation", async () => {
    const source = { sourceId: "EV-RFP", version: 1, documentId: "rfp", fileName: "rfp.docx", documentType: "client_rfp", sectionTitle: "Requirements", chunkIndex: 1, pageNumber: 2, paragraphIndex: 3, worksheetName: null, tableId: null, cellRange: null, rowIndex: null, requirementIds: ["REQ-N002"], excerpt: "REQ-N002 requires controlled access." };
    const proposalDraft = { solution: { title: "Solution", evidence: [source], blocks: [{ type: "paragraph", text: "The proposed response addresses controlled access.", evidenceIds: ["EV-RFP"], requirementIds: ["REQ-N002"] }] } };
    let values = { proposalDraft, requirementAnalysis: { nonFunctionalRequirements: ["REQ-N002 requires controlled access."] }, requirementEvidence: { text: "", references: [source] }, normalizedRequirements: [{ id: "REQ-OLD-HASH" }] } as Record<string, unknown>;
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    semanticReviewer.mockImplementation(async p => neutral(p.text));

    expect((await POST(request("REVALIDATE_QUALITY"))).status).toBe(200);
    expect(values.normalizedRequirements).toEqual([expect.objectContaining({ id: "REQ-N002", sourceRequirementIds: ["REQ-N002"] })]);
    expect(values.qualityReport).toMatchObject({ coverage: [expect.objectContaining({ requirementId: "REQ-N002", resolution: "addressed" })] });
  });

  it("does not overwrite a proposal changed during assessment", async () => {
    const first = { scope: { title: "Scope", content: "Overview." } };
    graph.getState.mockResolvedValueOnce({ values: { proposalDraft: first }, next: ["managerReviewGateNode"] }).mockResolvedValueOnce({ values: { proposalDraft: { scope: { title: "Scope", content: "Human edit." } } }, next: ["managerReviewGateNode"] });
    semanticReviewer.mockImplementation(async p => neutral(p.text));
    expect((await POST(request("REVALIDATE_QUALITY"))).status).toBe(409);
    expect(graph.updateState).not.toHaveBeenCalled();
  });

  it("recovers saved source text through the workflow without rewriting manager text and reuses the resulting assessment", async () => {
    const full = 'Requirement context. '.repeat(20) + 'Delivery in week 23.';
    const source = { sourceId: 'EV-SAVED', version: 1, documentId: 'rfp', fileName: 'rfp.xlsx', documentType: 'client_rfp', sectionTitle: null, chunkIndex: null, pageNumber: null, paragraphIndex: null, worksheetName: null, tableId: null, cellRange: null, rowIndex: null, requirementIds: [], excerpt: full.slice(0, 300) };
    const proposalDraft = { scope: { title: 'Scope', authoritativeText: true, content: 'Manager exact wording.', evidence: [source] } };
    let values: Record<string, unknown> = { proposalDraft, requirementEvidence: { text: `[EV-SAVED] rfp.xlsx | Document-level source\n${full}`, references: [source] } };
    graph.getState.mockImplementation(async () => ({ values, next: ['managerReviewGateNode'] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    semanticReviewer.mockImplementation(async (p, evidence) => { expect(evidence[0].sourceText).toBe(full); return neutral(p.text); });
    expect((await POST(request('REVALIDATE_QUALITY'))).status).toBe(200);
    expect(values.proposalDraft).toMatchObject({ scope: { content: 'Manager exact wording.', authoritativeText: true, evidence: [{ sourceText: full }] } });
    expect(proposalDraft.scope.evidence[0]).not.toHaveProperty('sourceText');
    const calls = semanticReviewer.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    expect((await POST(request('REVALIDATE_QUALITY'))).status).toBe(200);
    expect(semanticReviewer).toHaveBeenCalledTimes(calls);
  });

  it("preserves saved requirements when legacy state has no analysis to rebuild", async () => {
    const requirements = [{ id: "REQ-1", version: 1, classification: "mandatory", statement: "Audit history", authoritativeEvidenceIds: [], sourceRequirementIds: [], lineage: { supersedesId: null, mergedFromIds: [] } }];
    let values: Record<string, unknown> = { proposalDraft: {}, normalizedRequirements: requirements };
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    expect((await POST(request("REVALIDATE_QUALITY"))).status).toBe(200);
    expect(values.normalizedRequirements).toEqual(requirements);
    expect(values.qualityReport).toMatchObject({ summary: { requirements: 1, addressed: 0 }, blocking: true });
  });

  it("returns one explicit evaluator failure without publishing partial claim blockers", async () => {
    const proposalDraft = { scope: { title: "Scope", content: "Unparseable passage." } };
    let values = { proposalDraft } as Record<string, unknown>;
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    semanticReviewer.mockRejectedValue(new Error("Malformed structured output"));
    const response = await POST(request("REVALIDATE_QUALITY"));
    const body = await response.json();
    expect(body.revalidation).toMatchObject({ status: "failed", pending: 1, failed: 1 });
    expect(values.qualityReport).toMatchObject({ semanticReviewStatus: { status: "failed" } });
    expect((values.qualityReport as { findings: Array<{ code: string }> }).findings.filter(f => f.code === "unsupported_claim")).toHaveLength(0);
  });

  it("freezes historical blockers until revalidated", async () => {
    graph.getState.mockResolvedValue({ values: { qualityReport: { findings: [] } }, next: ["managerReviewGateNode"] });
    expect((await POST(request("APPLY_QUALITY_RESOLUTIONS", { qualityFindingResolutions: {} }))).status).toBe(409);
    expect(graph.updateState).not.toHaveBeenCalled();
    expect(semanticReviewer).not.toHaveBeenCalled();
  });

  it("saves an explicit budget-stop message while retaining proposal text and withholding partial findings", async () => {
    const proposalDraft = { scope: { title: "Scope", content: "Pending assessment." } };
    let values: Record<string, unknown> = { proposalDraft };
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    const spending = { stopped: true, requests: 2, reservedUsd: 0.04, limitUsd: 0.05, accounting: "conservative_reservations" };
    Object.assign(semanticReviewer, { diagnostics: () => spending });
    semanticReviewer.mockRejectedValue(new Error("Spending limit reached"));
    try {
      const response = await POST(request("REVALIDATE_QUALITY"));
      const body = await response.json();
      expect(body.revalidation.spending).toEqual(spending);
      expect(values.proposalDraft).toBe(proposalDraft);
      expect(persistQualityReport).toHaveBeenCalledWith("proposal-1", expect.objectContaining({ semanticReviewStatus: expect.objectContaining({ message: expect.stringContaining("spending limit") }) }));
      expect(body.revalidation.status).toBe("failed");
      expect(body.revalidation.pending).toBe(1);
    } finally { delete (semanticReviewer as { diagnostics?: unknown }).diagnostics; }
  });

  it("locks manager edits while semantic review is incomplete", async () => {
    graph.getState.mockResolvedValue({ values: { qualityReport: { policyVersion: "roadmap-v1.1", claimReview: { incomplete: true }, semanticReviewStatus: { status: "running" }, findings: [] } }, next: ["managerReviewGateNode"] });
    expect((await POST(request("APPLY_QUALITY_RESOLUTIONS", { qualityFindingResolutions: { any: { action: "revise", note: "Text" } } }))).status).toBe(409);
    expect(graph.updateState).not.toHaveBeenCalled();
  });

  it("allows exact replacement of an explicit classifier issue before other findings", async () => {
    const { reviewClaims } = await import("@/lib/proposal/claim-review");
    const { evaluateProposalQuality } = await import("@/lib/proposal/quality-gate");
    const proposalDraft = { scope: { title: "Scope", content: "Ambiguous material passage." } };
    const semanticReview = await reviewClaims(proposalDraft, [], async p => ({ claims: [{ ...neutral(p.text).claims[0], classification: "unknown", material: true, confidence: 0 }] }));
    const qualityReport = evaluateProposalQuality({ requirements: [], proposal: proposalDraft, evidence: [], semanticReview });
    const finding = qualityReport.findings.find(item => item.code === "semantic_classification_required")!;
    let values: Record<string, unknown> = { proposalDraft, qualityReport };
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    const response = await POST(request("APPLY_QUALITY_RESOLUTIONS", { qualityFindingResolutions: { [finding.id]: { action: "revise", replacementText: "The client will confirm this requirement during Discovery.", findingFingerprint: finding.fingerprint } } }));
    expect(response.status).toBe(200);
    expect(values.proposalDraft).toMatchObject({ scope: { content: "The client will confirm this requirement during Discovery.", authoritativeText: true } });
  });

  it("applies exact signed text without a model call and keeps immutable decision ancestry", async () => {
    const { reviewClaims } = await import("@/lib/proposal/claim-review");
    const { evaluateProposalQuality } = await import("@/lib/proposal/quality-gate");
    const proposalDraft = { scope: { title: "Scope", content: "We guarantee availability." } };
    const semanticReview = await reviewClaims(proposalDraft, [], async p => ({ claims: [{ ...neutral(p.text).claims[0], classification: "legal_contractual_commitment", material: true }] }));
    const qualityReport = evaluateProposalQuality({ requirements: [], proposal: proposalDraft, evidence: [], semanticReview });
    const finding = qualityReport.findings[0];
    let values: Record<string, unknown> = { proposalDraft, qualityReport };
    graph.getState.mockImplementation(async () => ({ values, next: ["managerReviewGateNode"] }));
    graph.updateState.mockImplementation(async (_config, patch) => { values = { ...values, ...patch }; });
    const payload = { qualityFindingResolutions: { [finding.id]: { action: "revise", note: "", replacementText: "Availability remains subject to review.  Exact spacing.", findingFingerprint: finding.fingerprint } } };
    expect((await POST(request("APPLY_QUALITY_RESOLUTIONS", payload))).status).toBe(200);
    expect(values.proposalDraft).toMatchObject({ scope: { content: "Availability remains subject to review.  Exact spacing.", authoritativeText: true } });
    expect(values.qualityDecisionHistory).toHaveLength(1);
    expect(persistQualityDecision).toHaveBeenCalledTimes(2);
    expect(semanticReviewer).not.toHaveBeenCalled();
    expect(graph.invoke).not.toHaveBeenCalled();
    await POST(request("APPLY_QUALITY_RESOLUTIONS", payload));
    expect(values.qualityDecisionHistory).toHaveLength(1);
    expect(persistQualityDecision).toHaveBeenCalledTimes(4);
    expect(graph.updateState).toHaveBeenCalledTimes(2);
  });
});

describe("REOPEN_MANAGER_REVIEW", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    graph.getStateHistory.mockReturnValue((async function* () {})());
  });

  it("creates a descendant Manager Review checkpoint without running workflow nodes", async () => {
    const savedProposal = { summary: { title: "Saved proposal", blocks: [], evidence: [] } };
    const savedQualityReport = { blocking: false, findings: [], coverage: [], summary: { blocking: 0, warning: 0, suggestion: 0, requirements: 0, addressed: 0, excluded: 0 } };
    graph.getState
      .mockResolvedValueOnce({
        values: {
          proposalDraft: savedProposal,
          finalProposal: savedProposal,
          qualityReport: savedQualityReport,
          qualityFindingResolutions: { "QF-1": { action: "acknowledge_warning", note: "Previously resolved" } },
          managerApproved: true,
          exportUrl: "/api/proposal/proposal-1/export?mode=final",
          workflowStatus: "completed",
        },
        next: [],
      })
      .mockResolvedValueOnce({
        values: {
          proposalDraft: savedProposal,
          finalProposal: savedProposal,
          qualityReport: savedQualityReport,
          qualityFindingResolutions: {},
          managerApproved: false,
          exportUrl: "",
          workflowStatus: "running",
        },
        next: ["managerReviewGateNode"],
      });

    const response = await POST(new Request("http://localhost/api/proposal/workflow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proposalId: "proposal-1", action: "REOPEN_MANAGER_REVIEW" }),
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(graph.updateState).toHaveBeenCalledWith(
      expect.objectContaining({ configurable: { thread_id: "proposal-1" } }),
      expect.objectContaining({
        qualityReport: expect.objectContaining({ blocking: false, findings: [] }),
        qualityFindingResolutions: {},
        managerApproved: false,
        exportUrl: "",
        workflowStatus: "running",
        workflowError: null,
        proposalDraft: savedProposal,
        finalProposal: savedProposal,
      }),
      "aiReviewNode",
    );
    expect(persistQualityReport).toHaveBeenCalledWith("proposal-1", expect.objectContaining({ blocking: false, findings: [] }));
    expect(graph.invoke).not.toHaveBeenCalled();
    expect(body.state.proposalDraft).toStrictEqual(savedProposal);
    expect(body.state.qualityReport).toStrictEqual(savedQualityReport);
    expect(body.workflow).toMatchObject({ status: "waiting_for_input", waitingFor: "manager_review" });
  });
});

describe("SAVE_QUALITY_RESOLUTIONS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("checkpoints valid manager decisions without invoking workflow or model nodes", async () => {
    const finding = {
      id: "QF-1", fingerprint: "QFF-1", severity: "blocking", code: "unsupported_claim",
      message: "Unsupported commitment", requirementIds: [], evidenceIds: [], sectionKeys: ["summary"],
    };
    graph.getState
      .mockResolvedValueOnce({ values: { qualityReport: { findings: [finding] }, qualityFindingResolutions: {} }, next: ["managerReviewGateNode"] })
      .mockResolvedValueOnce({
        values: { qualityReport: { findings: [finding] }, qualityFindingResolutions: { "QF-1": { action: "manager_authorize", note: "Approved", findingFingerprint: "QFF-1" } }, managerApproved: false, exportUrl: "" },
        next: ["managerReviewGateNode"],
      });

    const response = await POST(new Request("http://localhost/api/proposal/workflow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proposalId: "proposal-1", action: "SAVE_QUALITY_RESOLUTIONS", qualityFindingResolutions: { "QF-1": { action: "manager_authorize", note: "Approved" } } }),
    }));

    expect(response.status).toBe(200);
    expect(graph.updateState).toHaveBeenCalledWith(expect.anything(), {
      qualityFindingResolutions: { "QF-1": { action: "manager_authorize", note: "Approved", findingFingerprint: "QFF-1" } },
      managerApproved: false,
      exportUrl: "",
    });
    expect(graph.invoke).not.toHaveBeenCalled();
  });
});

describe("UPDATE_REQUIREMENT_MAPPINGS", () => {
  it('retains earlier mappings and current manager text when a partial mapping is saved', async () => {
    vi.clearAllMocks();
    const req=(id:string)=>({id,version:1,classification:'mandatory',statement:'Interface specification',authoritativeEvidenceIds:[],sourceRequirementIds:[],lineage:{supersedesId:null,mergedFromIds:[]}});
    const proposalDraft={scope:{title:'Scope',authoritativeText:true,content:'Exact current manager wording.'}};
    let values:Record<string,unknown>={normalizedRequirements:[req('REQ-1'),req('REQ-2')],proposalDraft,finalProposal:{scope:{title:'Scope',content:'Old text.'}},requirementSectionOverrides:{'REQ-1':{sectionKey:'scope',resolution:'addressed'}}};
    graph.getState.mockImplementation(async()=>({values,next:['managerReviewGateNode']}));
    graph.updateState.mockImplementation(async(_config,patch)=>{values={...values,...patch};});
    const response=await POST(new Request('http://localhost/api/proposal/workflow',{method:'POST',body:JSON.stringify({proposalId:'proposal-1',action:'UPDATE_REQUIREMENT_MAPPINGS',requirementSectionOverrides:{'REQ-2':{sectionKey:'scope',resolution:'addressed'}}})}));
    expect(response.status).toBe(200);
    expect(values.requirementSectionOverrides).toEqual({'REQ-1':{sectionKey:'scope',resolution:'addressed'},'REQ-2':{sectionKey:'scope',resolution:'addressed'}});
    expect(values.proposalDraft).toMatchObject({scope:{content:'Exact current manager wording.'}});
    expect(semanticReviewer).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("persists a reconciled proposal and clears approval/export state without invoking the graph", async () => {
    const requirement = { id: "REQ-NORMALIZED", version: 1, classification: "mandatory", statement: "Task association", authoritativeEvidenceIds: [], sourceRequirementIds: ["REQ-F002"], lineage: { supersedesId: null, mergedFromIds: [] } };
    const proposal = { understanding: { title: "Understanding", evidence: [], blocks: [{ type: "requirements", items: [{ id: "REQ-F002", requirement: "Task association", response: "Proposed task association", status: "excluded", evidenceIds: [] }] }] } };
    graph.getState
      .mockResolvedValueOnce({ values: { normalizedRequirements: [requirement], proposalDraft: proposal, qualityFindingResolutions: {}, managerApproved: true, exportUrl: "/old" }, next: ["managerReviewGateNode"] })
      .mockResolvedValueOnce({ values: { normalizedRequirements: [requirement], proposalDraft: proposal, requirementSectionOverrides: { "REQ-NORMALIZED": { sectionKey: "understanding", resolution: "addressed" } } }, next: ["managerReviewGateNode"] });

    const response = await POST(new Request("http://localhost/api/proposal/workflow", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proposalId: "proposal-1", action: "UPDATE_REQUIREMENT_MAPPINGS", requirementSectionOverrides: { "REQ-NORMALIZED": { sectionKey: "understanding", resolution: "addressed" } } }),
    }));

    expect(response.status).toBe(200);
    expect(graph.updateState).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      proposalDraft: expect.objectContaining({ understanding: expect.objectContaining({ blocks: [expect.objectContaining({ items: [expect.objectContaining({ id: "REQ-F002", status: "proposed" })] })] }) }),
      finalProposal: expect.any(Object), managerApproved: false, exportUrl: "",
    }));
    expect(graph.invoke).not.toHaveBeenCalled();
  });
});

describe('RESOLVE_EDITORIAL_FINDING', () => {
  beforeEach(() => vi.clearAllMocks());
  it('does not adopt an unassessed automatic editorial rewrite', async () => {
    const { evaluateEditorialQuality } = await import('@/lib/proposal/editorial-review');
    const draft = { summary: { title: 'Summary', blocks: [{ type: 'paragraph' as const, text: 'Our world-class approach.', evidenceIds: [], requirementIds: [] }] } };
    const finding = evaluateEditorialQuality(draft).findings[0];
    graph.getState.mockResolvedValue({ values: { proposalDraft: draft }, next: ['managerReviewGateNode'] });
    const response = await POST(new Request('http://localhost/api/proposal/workflow', { method: 'POST', body: JSON.stringify({ proposalId: 'proposal-1', action: 'RESOLVE_EDITORIAL_FINDING', findingId: finding.id, decision: { action: 'apply', fingerprint: finding.fingerprint } }) }));
    expect(response.status).toBe(422);
    expect(graph.updateState).not.toHaveBeenCalled();
    expect(graph.invoke).not.toHaveBeenCalled();
  });
  it.each(['completed', 'stale', 'malformed'])('rejects %s actions without modifying the checkpoint', async mode => {
    graph.getState.mockResolvedValue({ values: { proposalDraft: {} }, next: mode === 'completed' ? [] : ['managerReviewGateNode'] });
    const response = await POST(new Request('http://localhost/api/proposal/workflow', { method: 'POST', body: JSON.stringify({ proposalId: 'proposal-1', action: 'RESOLVE_EDITORIAL_FINDING', findingId: 'old', decision: mode === 'malformed' ? null : { action: 'apply', fingerprint: 'old' } }) }));
    expect(response.status).toBe(409);
    expect(graph.updateState).not.toHaveBeenCalled();
    expect(graph.invoke).not.toHaveBeenCalled();
  });
});
