import type { ProposalDraft } from "@/lib/workflow/state";
import { proposalBlockSchema } from "./structured-content";
import { advanceEditorialCycle, canRunEditorialCorrection, evaluateEditorialQuality, type EditorialCycleState, type EditorialFinding, type EditorialReviewReport } from "./editorial-review";

export interface EditorialPatch { location: string; before: string; after: string }
export interface EditorialDecision { action: "accept" | "apply" | "manual" | "reopen"; fingerprint: string; patches?: EditorialPatch[] }
export interface EditorialResolution extends EditorialDecision { resolvedAt: string; previousAction?: Exclude<EditorialDecision["action"], "reopen"> }
export type EditorialResolutions = Record<string, EditorialResolution>;

const EDITORIAL_COMMAND = /^\s*(?:keep|remove|rewrite|revise|replace|move|consolidate|shorten|expand|do not|don't|ensure that)\b/i;

/** Reviewer directions belong in instruction fields, never in client-facing proposal text. */
export function assertClientFacingReplacement(text: string): void {
  const value = text.trim();
  if (/^[\[{]/.test(value) && /"(?:type|items|blocks|RevisedContent)"\s*:/.test(value)) {
    throw new Error("The replacement contains structured JSON rather than client-facing proposal text. Regenerate or enter the final readable wording.");
  }
  if (EDITORIAL_COMMAND.test(value) || /\b(?:this|the) (?:section|passage|paragraph)\b.{0,60}\b(?:rewrite|revise|remove|keep|replace)\b/i.test(value)) {
    throw new Error("This looks like an instruction to the editor, not replacement client-facing text. Enter the final wording that should appear in the proposal.");
  }
}

export function paragraphAt(draft: ProposalDraft, location: string) {
  const match = /^(.*)\.blocks\[(\d+)\]$/.exec(location);
  if (!match) return null;
  const section = draft[match[1]];
  const index = Number(match[2]);
  const block = section?.blocks?.[index];
  // Structured/commercial material has its own authoring and validation path.
  if (!section || /commercial|pricing|cost/i.test(match[1] + " " + section.title) || section.blocks?.some(b => b.type === "commercial") || block?.type !== "paragraph") return null;
  return { sectionKey: match[1], index, section, block };
}

export function suggestedEditorialPatches(draft: ProposalDraft, finding: EditorialFinding): EditorialPatch[] {
  const locations = finding.blockLocations;
  if (finding.code === "generic_language") {
    return locations.flatMap(location => {
      const target = paragraphAt(draft, location);
      if (!target) return [];
      const before = target.block.text;
      const after = before.replace(/\b(?:world[- ]class|best[- ]in[- ]class|state[- ]of[- ]the[- ]art|seamless(?:ly)?)\s*/gi, "").replace(/ {2,}/g, " ").trim();
      return after && after !== before ? [{ location, before, after }] : [];
    });
  }
  if (finding.code === "repetition") {
    // Consolidating repeated passages requires editorial judgment. A generic
    // cross-reference can remove requirements or weaken a standalone section.
    return [];
  }
  return [];
}

export function applyEditorialDecision(input: {
  draft: ProposalDraft; report: EditorialReviewReport; resolutions?: EditorialResolutions;
  cycle?: EditorialCycleState; maximum?: number; findingId: string; decision: EditorialDecision;
}) {
  const { draft, report, decision } = input;
  const finding = report.findings.find(f => f.id === input.findingId);
  if (!finding || !finding.fingerprint || decision.fingerprint !== finding.fingerprint) throw new Error("This finding has changed. Refresh Manager Review before applying a decision.");
  if (!["accept", "apply", "manual", "reopen"].includes(decision.action)) throw new Error("Invalid editorial action.");
  if (decision.action === "accept" && finding.severity === "blocking") throw new Error("A material conflict must be corrected before final approval.");
  const resolutions = { ...(input.resolutions || {}) };
  if (decision.action === "reopen") {
    const current = resolutions[finding.id];
    if (!current || current.action !== "accept") throw new Error("Only an accepted finding can be reopened.");
    resolutions[finding.id] = { action: "reopen", fingerprint: finding.fingerprint, patches: [], resolvedAt: new Date().toISOString(), previousAction: "accept" };
    return { proposalDraft: draft, finalProposal: draft, editorialReview: report, editorialResolutions: resolutions, editorialCycle: input.cycle };
  }
  if (resolutions[finding.id]?.fingerprint === finding.fingerprint && resolutions[finding.id]?.action === decision.action && decision.action === "accept") return { proposalDraft: draft, finalProposal: draft, editorialReview: report, editorialResolutions: resolutions, editorialCycle: input.cycle };
  let patches: EditorialPatch[] = [];
  let proposal = draft;
  if (decision.action !== "accept") {
    if (decision.action === "apply" && !canRunEditorialCorrection(input.cycle, input.maximum)) throw new Error("Suggested correction limit reached. Review or edit the remaining passages manually.");
    patches = decision.action === "apply" ? suggestedEditorialPatches(draft, finding) : decision.patches || [];
    if (!patches.length || patches.length > finding.blockLocations.length) throw new Error("No safe suggested edit is available. Review the affected passages manually.");
    const seen = new Set<string>();
    proposal = { ...draft };
    for (const patch of patches) {
      const target = paragraphAt(draft, patch.location);
      if (!target || !finding.blockLocations.includes(patch.location) || seen.has(patch.location) || patch.before !== target.block.text || typeof patch.after !== "string" || patch.after === patch.before) throw new Error("Invalid, duplicate, or stale passage edit.");
      seen.add(patch.location);
      assertClientFacingReplacement(patch.after);
      const block = { ...target.block, text: patch.after };
      proposalBlockSchema.parse(block);
      const section = proposal[target.sectionKey];
      proposal[target.sectionKey] = { ...section, authoritativeText: decision.action === "manual" || section.authoritativeText, content: undefined, blocks: section.blocks!.map((b, i) => i === target.index ? block : b) };
    }
  }
  resolutions[finding.id] = { action: decision.action, fingerprint: finding.fingerprint, patches, resolvedAt: new Date().toISOString() };
  const changed = [...new Set(patches.map(p => paragraphAt(draft, p.location)!.sectionKey))];
  return {
    proposalDraft: proposal, finalProposal: proposal,
    editorialReview: changed.length ? evaluateEditorialQuality(proposal, { sectionKeys: changed, previous: report }) : report,
    editorialResolutions: resolutions,
    editorialCycle: decision.action === "apply" ? advanceEditorialCycle(input.cycle, input.maximum) : input.cycle,
  };
}
