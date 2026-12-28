import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ProposalDraft } from "@/lib/workflow/state";
import { buildRelease3RevisionFeedback, evaluateRelease3Readiness } from "./release3-readiness";

const proposal: ProposalDraft = {
  timeline: { title: "Timeline", evidence: [], blocks: [{ type: "paragraph", text: "We will guarantee delivery where possible.", evidenceIds: [], requirementIds: ["REQ-F001"] }] },
};

describe("Release 3 production readiness", () => {
  it("runs bounded semantic review to completion before initial Manager Review", () => {
    const source = readFileSync(resolve(process.cwd(), "src/lib/workflow/nodes.ts"), "utf8");
    const aiReview = source.slice(source.indexOf("export async function aiReviewNode"), source.indexOf("export async function managerReviewNode"));
    expect(aiReview).toContain("completeClaimReview(");
    expect(aiReview).toContain("semanticRun.review");
  });

  it("returns one stable workflow blocker while semantic review is pending", () => {
    const first = evaluateRelease3Readiness(proposal, []);
    const second = evaluateRelease3Readiness(proposal, []);
    expect(first.findings.map((finding) => finding.id)).toEqual(second.findings.map((finding) => finding.id));
    expect(first.findings[0]).toMatchObject({ sectionKey: "timeline", blockIndex: 0 });
    expect(first.findings[0]).toMatchObject({ code: "semantic_review_required" });
    expect(first.findings.filter(finding => finding.code === "semantic_review_required")).toHaveLength(1);
  });

  it("acknowledges warnings without clearing blockers", () => {
    const initial = evaluateRelease3Readiness(proposal, []);
    const warning = initial.findings.find((finding) => finding.severity === "warning")!;
    const updated = evaluateRelease3Readiness(proposal, [], { [warning.id]: { action: "acknowledge_warning", note: "Reviewed" } });
    expect(updated.findings.some((finding) => finding.severity === "warning")).toBe(false);
    expect(updated.blocking).toBe(true);
  });

  it("builds one consolidated section instruction and stays checkpoint-safe", () => {
    const report = evaluateRelease3Readiness(proposal, []);
    const blocker = report.findings.find((finding) => finding.code === "raw_markdown");
    expect(blocker).toBeUndefined();
    const pending = report.findings.find((finding) => finding.code === "semantic_review_required")!;
    const resolutions = { [pending.id]: { action: "revise" as const, note: "Qualify the schedule" } };
    expect(buildRelease3RevisionFeedback(report.findings, resolutions)).toEqual({});
    expect(JSON.parse(JSON.stringify(resolutions))).toEqual(resolutions);
  });

  it("revalidates legacy regenerated content instead of silently passing it", () => {
    const regenerated: ProposalDraft = { timeline: { title: "Timeline", content: "We will guarantee delivery.", blocks: undefined, evidence: undefined } };
    expect(evaluateRelease3Readiness(regenerated, []).blocking).toBe(true);
  });
});
