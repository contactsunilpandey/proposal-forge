import type { ProposalDraft } from "@/lib/workflow/state";
import type { ProposalQualityReport, QualityFinding, QualityFindingResolution } from "./quality-gate";
import type { ProposalBlock } from "./structured-content";
import { assertClientFacingReplacement } from "./editorial-resolution";
import { signature } from "./claim-review";

export const QUALITY_RESOLUTION_ACTIONS = [
  "unresolved", "revise", "remove_claim", "convert_to_assumption", "manager_authorize", "acknowledge_warning",
] as const;

export function advanceQualityRevalidationAttempts(current: Record<string, number> | undefined, findingIds: string[], maximum = 2) {
  const limit = Math.max(1, Math.floor(maximum));
  const next = { ...(current || {}) };
  for (const findingId of new Set(findingIds)) {
    if ((next[findingId] || 0) >= limit) throw new Error(`Quality evaluator could not converge after ${limit} correction cycles. This finding requires manual review.`);
    next[findingId] = (next[findingId] || 0) + 1;
  }
  return next;
}

export function resolutionInstruction(action: QualityFindingResolution["action"], message: string, note: string): string | null {
  const context = note.trim() ? ` Reviewer note: ${note.trim()}` : "";
  if (action === "revise") return `Revise to resolve this quality finding using authorized evidence only: ${message}.${context}`;
  if (action === "remove_claim") return `Remove the unsupported claim identified by this finding: ${message}.${context}`;
  if (action === "convert_to_assumption") return `Rewrite the identified statement as an explicit, qualified assumption rather than a fact or supplier commitment: ${message}.${context}`;
  return null;
}

function targetedInstruction(finding: QualityFinding, resolution: QualityFindingResolution): string | null {
  const instruction = resolutionInstruction(resolution.action, finding.message, resolution.note);
  if (!instruction) return null;
  return [
    instruction,
    finding.blockLocation ? `Edit only ${finding.blockLocation}; preserve every other proposal block.` : null,
    finding.offendingExcerpt ? `Exact offending excerpt: "${finding.offendingExcerpt}"` : null,
    finding.evidenceRejectionReason ? `Evidence rejection reason: ${finding.evidenceRejectionReason}` : null,
  ].filter(Boolean).join(" ");
}

export function buildConsolidatedQualityFeedback(
  report: ProposalQualityReport,
  resolutions: Record<string, QualityFindingResolution>,
): Record<string, string> {
  const bySection: Record<string, string[]> = {};
  for (const finding of report.findings) {
    const resolution = resolutions[finding.id];
    if (!resolution) continue;
    const instruction = targetedInstruction(finding, resolution);
    if (!instruction) continue;
    const targets = finding.blockLocation ? [finding.blockLocation] : finding.sectionKeys;
    for (const target of targets) (bySection[target] ??= []).push(instruction);
  }
  return Object.fromEntries(Object.entries(bySection).map(([key, instructions]) => [key, [...new Set(instructions)].join("\n") ]));
}

function qualifiedAssumption(text: string): string {
  const original = text.replace(/^\s*explicit assumption\s*:\s*/i, "").trim();
  const qualified = original
    .replace(/\b(?:we|the supplier)\s+guarantee(?:s|d)?\s+/gi, "The proposed solution is expected to support ")
    .replace(/\b(?:we|the supplier)\s+ensure(?:s|d)?\s+/gi, "The proposed solution is expected to provide ")
    .replace(/\b(?:we|the supplier)\s+commit(?:s|ted)?\s+to\s+/gi, "The proposed solution is expected to ")
    .replace(/\b(?:we|the supplier)\s+certif(?:y|ies|ied)\s+/gi, "The proposed solution is assumed to satisfy ")
    .replace(/\b(?:we|the supplier)\s+has delivered\b/gi, "The supplier is assumed to have relevant delivery experience")
    .replace(/\b(?:we|the supplier)\s+(?:shall|will)\s+ensure\s+/gi, "The proposed solution is expected to provide ")
    .replace(/\b(?:we|the supplier)\s+(?:shall|will)\s+guarantee\s+/gi, "The proposed solution is expected to support ")
    .replace(/\b(?:we|the supplier)\s+(?:shall|will)\s+/gi, "The proposed solution is expected to ")
    .replace(/\bproven\b/gi, "anticipated")
    .replace(/\bto\s+is expected to\b/gi, "to")
    .replace(/\bis expected to\s+to\b/gi, "is expected to")
    .replace(/\s+/g, " ")
    .trim();
  return `Explicit assumption: ${qualified}`;
}

const qualifiableClaim = /\b(?:shall|will|guarantee(?:s|d)?|commit(?:s|ted)?|ensure(?:s|d)?|certif(?:y|ies|ied)|has delivered|proven)\b|\b\d+(?:\.\d+)?\s*%/i;

function qualifyIfNeeded(text: string): string {
  return qualifiableClaim.test(text) ? qualifiedAssumption(text) : text;
}

/** Qualifies claim text without discarding structured requirement/evidence metadata. */
function convertBlockToAssumption(block: ProposalBlock): ProposalBlock {
  switch (block.type) {
    case "paragraph": return { ...block, text: qualifiedAssumption(block.text) };
    case "bullets": return { ...block, items: block.items.map(qualifyIfNeeded) };
    case "table": return { ...block, rows: block.rows.map((row) => row.map(qualifyIfNeeded)) };
    case "requirements": return {
      ...block,
      items: block.items.map((item) => ({ ...item, response: qualifyIfNeeded(item.response), status: qualifiableClaim.test(item.response) ? "assumption" : item.status })),
    };
    case "risks": return { ...block, items: block.items.map((item) => ({ ...item, mitigation: qualifyIfNeeded(item.mitigation) })) };
    case "milestones": return { ...block, items: block.items.map((item) => ({ ...item, timing: qualifyIfNeeded(item.timing), deliverables: item.deliverables.map(qualifyIfNeeded), dependencies: item.dependencies.map(qualifyIfNeeded) })) };
    case "assumptions": return { ...block, items: block.items.map((item) => ({ ...item, statement: qualifiedAssumption(item.statement), category: "assumption" as const })) };
    case "commercial": return block;
  }
}

function locationParts(location: string | null | undefined): { sectionKey: string; blockIndex: number | null; legacyContent: boolean } | null {
  if (!location) return null;
  const block = location.match(/^(.+)\.blocks\[(\d+)]$/);
  if (block) return { sectionKey: block[1], blockIndex: Number(block[2]), legacyContent: false };
  const legacy = location.match(/^(.+)\.content$/);
  if (legacy) return { sectionKey: legacy[1], blockIndex: null, legacyContent: true };
  return null;
}

/** Applies non-generative reviewer decisions to the exact finding target. */
export function applyDeterministicQualityResolutions(
  draft: ProposalDraft,
  report: ProposalQualityReport,
  resolutions: Record<string, QualityFindingResolution>,
): ProposalDraft {
  const output = structuredClone(draft);
  // Versioned claim findings address an exact string field and an exact span.
  const semantic = report.findings.filter(f => f.targetFingerprint && resolutions[f.id] && ["revise", "remove_claim", "convert_to_assumption"].includes(resolutions[f.id].action));
  const patches = new Map<string, Array<{ start: number; end: number; text: string; fingerprint: string }>>();
  for (const f of semantic) {
    const resolution = resolutions[f.id];
    if (resolution.action === "convert_to_assumption") throw new Error("Enter an explicit final replacement; assumptions cannot automatically qualify material claims.");
    if (resolution.findingFingerprint && resolution.findingFingerprint !== f.fingerprint) throw new Error("The finding changed. Reload before editing.");
    const text = resolution.action === "remove_claim" ? "" : resolution.replacementText ?? resolution.note;
    if (resolution.action === "revise") assertClientFacingReplacement(text);
    const key = f.blockLocation!;
    const patch = { start: f.claimStart ?? 0, end: f.claimEnd ?? f.targetText!.length, text, fingerprint: f.targetFingerprint! };
    const list = patches.get(key) ?? [];
    if (list.some(p => p.start === patch.start && p.end === patch.end && p.text === patch.text)) continue;
    if (list.some(p => patch.start < p.end && p.start < patch.end)) throw new Error("Conflicting replacements target the same passage.");
    list.push(patch); patches.set(key, list);
  }
  for (const [location, list] of patches) {
    const parts = location.replace(/\[(\d+)\]/g, ".$1").split(".");
    if (parts.some(p => ["__proto__", "prototype", "constructor"].includes(p))) throw new Error("Invalid replacement target.");
    let parent: unknown = output;
    for (const part of parts.slice(0, -1)) {
      if (!parent || typeof parent !== "object") throw new Error("Replacement target no longer exists.");
      parent = (parent as Record<string, unknown>)[part];
    }
    if (!parent || typeof parent !== "object") throw new Error("Replacement target no longer exists.");
    const record = parent as Record<string, unknown>, key = parts[parts.length - 1];
    const currentText = record[key];
    if (typeof currentText !== "string" || list.some(p => signature(currentText) !== p.fingerprint)) throw new Error("Replacement target changed. Reload before editing.");
    let text: string = currentText;
    for (const p of list.sort((a, b) => b.start - a.start)) text = text.slice(0, p.start) + p.text + text.slice(p.end);
    record[key] = text;
    const section = output[parts[0]];
    if (section) section.authoritativeText = true;
  }
  const edits = report.findings
    .filter(f => !f.targetFingerprint)
    .map((finding) => ({ finding, resolution: resolutions[finding.id], location: locationParts(finding.blockLocation) }))
    .filter((item) => item.location && item.resolution && ["revise", "remove_claim", "convert_to_assumption"].includes(item.resolution.action))
    .sort((a, b) => (b.location?.blockIndex ?? -1) - (a.location?.blockIndex ?? -1));

  for (const { finding, resolution, location } of edits) {
    if (!location || !resolution) continue;
    const section = output[location.sectionKey];
    if (!section) continue;
    if (location.legacyContent) {
      if (resolution.action === "remove_claim") section.content = undefined;
      else if (resolution.action === "convert_to_assumption") section.content = qualifiedAssumption(finding.offendingExcerpt || section.content || "The stated condition is subject to validation.");
      else {
        assertClientFacingReplacement(resolution.note);
        section.content = resolution.note.trim();
      }
      continue;
    }
    const blocks = [...(section.blocks ?? [])];
    if (location.blockIndex === null || !blocks[location.blockIndex]) continue;
    if (resolution.action === "remove_claim") blocks.splice(location.blockIndex, 1);
    else if (resolution.action === "convert_to_assumption") blocks[location.blockIndex] = convertBlockToAssumption(blocks[location.blockIndex]);
    else {
      assertClientFacingReplacement(resolution.note);
      const original = blocks[location.blockIndex];
      const requirementIds = "requirementIds" in original ? original.requirementIds : [];
      const evidenceIds = "evidenceIds" in original ? original.evidenceIds : [];
      blocks[location.blockIndex] = { type: "paragraph", text: resolution.note.trim(), requirementIds, evidenceIds };
      section.authoritativeText = true;
    }
    section.blocks = blocks;
  }
  return output;
}

export function resolveAllEligible(report: ProposalQualityReport): Record<string, QualityFindingResolution> {
  return Object.fromEntries(report.findings
    .filter((finding) => finding.severity !== "blocking")
    .map((finding) => [finding.id, { action: "acknowledge_warning" as const, note: "Reviewed in consolidated manager review." }]));
}
