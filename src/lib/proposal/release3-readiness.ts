import { evaluateProposalQuality } from "./quality-gate";
import type { ClaimReview } from "./claim-review";
import type { ProposalDraft } from "@/lib/workflow/state";
import type { EvidenceReference, ProposalBlock } from "./structured-content";

export type ReadinessSeverity = "blocking" | "warning";
export type ReadinessDimension = "requirementCompliance" | "evidenceIntegrity" | "solutionQuality" | "deliveryFeasibility" | "commercialCompleteness" | "documentUsability";

export interface LocatedFinding {
  id: string;
  severity: ReadinessSeverity;
  code: "unsupported_claim" | "semantic_review_required" | "ambiguous_wording" | "raw_markdown" | "missing_client_metadata";
  message: string;
  sectionKey: string;
  blockIndex: number;
  excerpt: string;
  evidenceIds: string[];
  reason: string;
}

export interface ReadinessScore {
  version: "release3-v1";
  total: number;
  dimensions: Record<ReadinessDimension, number>;
}

export type FindingResolutionAction = "unresolved" | "revise" | "remove_claim" | "convert_to_assumption" | "manager_authorize" | "acknowledge_warning";
export interface FindingResolution { action: FindingResolutionAction; note: string; decidedAt?: string }
export type FindingResolutions = Record<string, FindingResolution>;

const weights: Record<ReadinessDimension, number> = {
  requirementCompliance: 25,
  evidenceIntegrity: 20,
  solutionQuality: 20,
  deliveryFeasibility: 15,
  commercialCompleteness: 10,
  documentUsability: 10,
};

const ambiguity = /\b(tbd|tbc|to be confirmed|to be agreed|subject to clarification|as appropriate|where possible)\b/i;
const markdownTable = /^\s*\|.+\|\s*$/m;

function blockText(block: ProposalBlock): string {
  if (block.type === "paragraph") return block.text;
  if (block.type === "bullets") return block.items.join(" ");
  if (block.type === "table") return [block.title ?? "", ...block.headers, ...block.rows.flat()].join(" ");
  if (block.type === "requirements") return block.items.map((item) => `${item.requirement} ${item.response}`).join(" ");
  if (block.type === "risks") return block.items.map((item) => `${item.risk} ${item.impact} ${item.mitigation}`).join(" ");
  if (block.type === "milestones") return block.items.flatMap((item) => [item.phase, item.timing, ...item.deliverables, ...item.dependencies]).join(" ");
  if (block.type === "assumptions") return block.items.map((item) => item.statement).join(" ");
  return block.pendingReason ?? block.tables.map((table) => table.title).join(" ");
}

function blockEvidenceIds(block: ProposalBlock): string[] {
  if ("evidenceIds" in block && Array.isArray(block.evidenceIds)) return [...new Set(block.evidenceIds)];
  if ("items" in block && Array.isArray(block.items)) return [...new Set(block.items.flatMap((item) => typeof item === "object" && item !== null && "evidenceIds" in item && Array.isArray(item.evidenceIds) ? item.evidenceIds : []))];
  return [];
}

function stableFindingId(code: LocatedFinding["code"], sectionKey: string, blockIndex: number, excerpt: string): string {
  let hash = 0x811c9dc5;
  for (const character of `${code}|${sectionKey}|${blockIndex}|${excerpt.toLowerCase()}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `R3-${hash.toString(16).padStart(8, "0").toUpperCase()}`;
}

export function evaluateRelease3Readiness(proposal: ProposalDraft, evidence: EvidenceReference[], resolutions: FindingResolutions = {}, semanticReview?: ClaimReview): { findings: LocatedFinding[]; score: ReadinessScore; blocking: boolean } {
  const quality = evaluateProposalQuality({ requirements: [], proposal, evidence, semanticReview });
  const findings: LocatedFinding[] = quality.findings.filter(f => f.severity === "blocking").map(f => ({ id: f.id, severity: "blocking", code: f.code === "semantic_review_required" ? "semantic_review_required" : "unsupported_claim", message: f.message, sectionKey: f.sectionKeys[0] ?? "proposal", blockIndex: Number(f.blockLocation?.match(/blocks\[(\d+)\]/)?.[1] ?? 0), excerpt: f.offendingExcerpt ?? "", evidenceIds: f.evidenceIds, reason: f.evidenceRejectionReason ?? f.message }));
  for (const [sectionKey, section] of Object.entries(proposal)) {
    const blocks: ProposalBlock[] = section.blocks?.length
      ? section.blocks
      : section.content?.trim()
        ? [{ type: "paragraph", text: section.content.trim(), evidenceIds: [], requirementIds: [] }]
        : [];
    blocks.forEach((block, blockIndex) => {
      const text = blockText(block).trim();
      const excerpt = text.slice(0, 280);
      const evidenceIds = blockEvidenceIds(block);
      const add = (code: LocatedFinding["code"], severity: ReadinessSeverity, message: string, reason: string) => findings.push({ id: stableFindingId(code, sectionKey, blockIndex, excerpt), severity, code, message, sectionKey, blockIndex, excerpt, evidenceIds, reason });

      if (ambiguity.test(text)) add("ambiguous_wording", "warning", `Ambiguous wording in ${section.title}.`, "The exact block contains unresolved or qualified wording that requires review.");
      if (markdownTable.test(text)) add("raw_markdown", "blocking", `Raw Markdown table in ${section.title}.`, "Client-facing DOCX must use a native Word table.");
    });
  }
  const openFindings = findings.filter((finding) => {
    const resolution = resolutions[finding.id];
    if (!resolution) return true;
    if (finding.severity === "warning" && resolution.action === "acknowledge_warning") return false;
    return true;
  });
  const deductions: Record<ReadinessDimension, number> = { requirementCompliance: 0, evidenceIntegrity: 0, solutionQuality: 0, deliveryFeasibility: 0, commercialCompleteness: 0, documentUsability: 0 };
  for (const finding of openFindings) {
    const dimension: ReadinessDimension = ["unsupported_claim", "semantic_review_required"].includes(finding.code) ? "evidenceIntegrity" : finding.code === "raw_markdown" ? "documentUsability" : "deliveryFeasibility";
    deductions[dimension] += finding.severity === "blocking" ? 4 : 1;
  }
  const dimensions = Object.fromEntries(Object.entries(weights).map(([key, weight]) => [key, Math.max(0, weight - deductions[key as ReadinessDimension])])) as Record<ReadinessDimension, number>;
  return { findings: openFindings, score: { version: "release3-v1", total: Object.values(dimensions).reduce((sum, value) => sum + value, 0), dimensions }, blocking: openFindings.some((finding) => finding.severity === "blocking") };
}

export function buildRelease3RevisionFeedback(findings: LocatedFinding[], resolutions: FindingResolutions): Record<string, string> {
  const bySection: Record<string, string[]> = {};
  for (const finding of findings) {
    if (finding.code === "semantic_review_required") continue;
    const resolution = resolutions[finding.id];
    if (resolution?.action !== "revise") continue;
    const instruction = `Revise block ${finding.blockIndex + 1}. Exact text: "${finding.excerpt}". ${finding.reason} Replace unsupported commitments with evidence-backed or explicitly qualified language. Reviewer note: ${resolution.note.trim() || "No additional note."}`;
    (bySection[finding.sectionKey] ??= []).push(instruction);
  }
  return Object.fromEntries(Object.entries(bySection).map(([key, instructions]) => [key, [...new Set(instructions)].join("\n") ]));
}

export function applyDeterministicFindingResolutions(proposal: ProposalDraft, findings: LocatedFinding[], resolutions: FindingResolutions): ProposalDraft {
  const output = structuredClone(proposal);
  const bySection = new Map<string, Array<{ finding: LocatedFinding; resolution: FindingResolution }>>();
  for (const finding of findings) {
    if (finding.code === "semantic_review_required") continue;
    const resolution = resolutions[finding.id];
    if (resolution?.action !== "remove_claim" && resolution?.action !== "convert_to_assumption") continue;
    (bySection.get(finding.sectionKey) ?? bySection.set(finding.sectionKey, []).get(finding.sectionKey)!).push({ finding, resolution });
  }
  for (const [sectionKey, items] of bySection) {
    const section = output[sectionKey];
    if (!section?.blocks) continue;
    for (const { finding, resolution } of items.sort((left, right) => right.finding.blockIndex - left.finding.blockIndex)) {
      if (!section.blocks[finding.blockIndex]) continue;
      if (resolution.action === "remove_claim") section.blocks.splice(finding.blockIndex, 1);
      if (resolution.action === "convert_to_assumption") {
        section.blocks.splice(finding.blockIndex, 1, { type: "assumptions", items: [{ statement: `${finding.excerpt.replace(/\b(will|shall|guarantee(?:s|d)?|ensure(?:s|d)?)\b/gi, "is proposed to")} ${resolution.note.trim()}`.trim(), category: "assumption", evidenceIds: finding.evidenceIds }] });
      }
    }
  }
  return output;
}
