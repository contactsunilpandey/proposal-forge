import type { ProposalDraft, ProposalSection } from "@/lib/workflow/state";
import type { EvidenceReference, ProposalBlock } from "./structured-content";

const STATUS_PRIORITY = {
  clarification: 5,
  excluded: 4,
  assumption: 3,
  proposed: 2,
  confirmed: 1,
} as const;

type RequirementStatus = keyof typeof STATUS_PRIORITY;

function trustedCapabilityEvidence(ids: string[], evidence: EvidenceReference[]): boolean {
  const byId = new Map(evidence.map((item) => [item.sourceId, item]));
  return ids.some((id) => {
    const type = byId.get(id)?.documentType.toLowerCase() ?? "";
    return type.includes("knowledge") || type.includes("company") || type.includes("commercial");
  });
}

function requirementItems(section: ProposalSection) {
  return (section.blocks ?? []).flatMap((block) => block.type === "requirements" ? block.items : []);
}

/**
 * Produces one cautious status per requirement across the complete proposal.
 * A client RFP proves that a requirement exists; it does not prove the supplier
 * already has the capability, so unsupported `confirmed` responses are downgraded.
 */
export function reconcileRequirementStatuses(draft: ProposalDraft): ProposalDraft {
  const canonical = new Map<string, RequirementStatus>();
  for (const section of Object.values(draft)) {
    for (const item of requirementItems(section)) {
      const candidate = item.status === "confirmed" && !trustedCapabilityEvidence(item.evidenceIds, section.evidence ?? [])
        ? "proposed"
        : item.status;
      const current = canonical.get(item.id);
      if (!current || STATUS_PRIORITY[candidate] > STATUS_PRIORITY[current]) canonical.set(item.id, candidate);
    }
  }

  return Object.fromEntries(Object.entries(draft).map(([key, section]) => [key, {
    ...section,
    blocks: section.blocks?.map((block) => block.type !== "requirements" ? block : {
      ...block,
      items: block.items.map((item) => ({ ...item, status: canonical.get(item.id) ?? item.status })),
    }),
  }]));
}

function normalizedWords(block: ProposalBlock): Set<string> | null {
  let text = "";
  if (block.type === "paragraph") text = block.text;
  if (block.type === "bullets") text = block.items.join(" ");
  if (!text) return null;
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((word) => word.length > 2);
  return words.length >= 12 ? new Set(words) : null;
}

function similarity(left: Set<string>, right: Set<string>): number {
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.max(1, Math.min(left.size, right.size));
}

const ASSUMPTION_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "client", "for", "from",
  "in", "is", "it", "of", "on", "or", "supplier", "that", "the", "their",
  "this", "to", "will", "with",
]);

function assumptionWords(statement: string): Set<string> {
  return new Set(statement
    .toLowerCase()
    .replace(/^explicit assumption\s*:\s*/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/(?:ing|ed|es|s)$/i, ""))
    .filter((word) => word.length > 2 && !ASSUMPTION_STOP_WORDS.has(word)));
}

function mergeAssumption(
  existing: Extract<ProposalBlock, { type: "assumptions" }>["items"][number],
  candidate: Extract<ProposalBlock, { type: "assumptions" }>["items"][number],
) {
  const preferred = candidate.statement.length > existing.statement.length ? candidate : existing;
  return { ...preferred, evidenceIds: [...new Set([...existing.evidenceIds, ...candidate.evidenceIds])] };
}

/** Removes near-duplicate narrative blocks while preserving all typed registers and tables. */
export function removeCrossSectionRepetition(draft: ProposalDraft, threshold = 0.86): ProposalDraft {
  const seen: Set<string>[] = [];
  const output: ProposalDraft = {};
  for (const [key, section] of Object.entries(draft)) {
    const blocks = (section.blocks ?? []).filter((block) => {
      const words = normalizedWords(block);
      if (!words) return true;
      if (seen.some((prior) => similarity(words, prior) >= threshold)) return false;
      seen.push(words);
      return true;
    });
    output[key] = { ...section, blocks };
  }
  return output;
}

function consolidateRegisters(draft: ProposalDraft): ProposalDraft {
  const requirements = new Map<string, Extract<ProposalBlock, { type: "requirements" }>["items"][number]>();
  const assumptions = new Map<string, Extract<ProposalBlock, { type: "assumptions" }>["items"][number]>();
  for (const section of Object.values(draft)) {
    for (const block of section.blocks ?? []) {
      if (block.type === "requirements") {
        for (const item of block.items) {
          const current = requirements.get(item.id);
          if (!current || item.response.length > current.response.length) requirements.set(item.id, item);
        }
      }
      if (block.type === "assumptions") {
        for (const item of block.items) {
          const words = assumptionWords(item.statement);
          const duplicate = [...assumptions.entries()].find(([key, existing]) => {
            if (!key.startsWith(`${item.category}:`)) return false;
            const existingWords = assumptionWords(existing.statement);
            return words.size >= 4 && existingWords.size >= 4 && similarity(words, existingWords) >= 0.78;
          });
          if (duplicate) assumptions.set(duplicate[0], mergeAssumption(duplicate[1], item));
          else assumptions.set(`${item.category}:${item.statement.toLowerCase().replace(/\s+/g, " ")}`, item);
        }
      }
    }
  }

  const output: ProposalDraft = Object.fromEntries(Object.entries(draft).map(([key, section]) => [key, {
    ...section,
    blocks: (section.blocks ?? []).filter((block) => block.type !== "requirements" && block.type !== "assumptions"),
  }]));
  const fallbackTarget = Object.values(output)[0];
  const requirementTarget = output.understanding ?? output.scope ?? fallbackTarget;
  if (requirementTarget && requirements.size > 0) {
    requirementTarget.blocks = [{ type: "requirements", items: [...requirements.values()] }, ...(requirementTarget.blocks ?? [])];
  }
  const assumptionTarget = output.assumptions ?? output.scope ?? fallbackTarget;
  if (assumptionTarget && assumptions.size > 0) {
    assumptionTarget.blocks = [...(assumptionTarget.blocks ?? []), { type: "assumptions", items: [...assumptions.values()] }];
  }
  return output;
}

export function finalizeProposalDraft(draft: ProposalDraft, decisions: Record<string, { action: string; note: string; replacementText?: string }> = {}): ProposalDraft {
  const recorded = Object.values(decisions).filter(d => d.action === "revise").map(d => d.replacementText ?? d.note).filter(t => t.trim());
  // Conservatively protect exact legacy manager replacements already present.
  draft = Object.fromEntries(Object.entries(draft).map(([key, section]) => [key,
    recorded.some(t => JSON.stringify(section).includes(JSON.stringify(t).slice(1, -1))) ? { ...section, authoritativeText: true } : section]));
  // Protected text is already final client-facing content. Do not move its
  // registers, remove its paragraphs, or reword it during final preparation.
  const editable = Object.fromEntries(Object.entries(draft).filter(([, section]) => !section.authoritativeText));
  const prepared = removeCrossSectionRepetition(consolidateRegisters(reconcileRequirementStatuses(editable)));
  return Object.fromEntries(Object.entries(draft).map(([key, section]) => [key, section.authoritativeText ? section : prepared[key]]));
}

export function collectProposalEvidence(draft: ProposalDraft): EvidenceReference[] {
  const unique = new Map<string, EvidenceReference>();
  for (const section of Object.values(draft)) {
    for (const evidence of section.evidence ?? []) unique.set(evidence.sourceId, evidence);
  }
  return [...unique.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId, undefined, { numeric: true }));
}
