import type { ProposalGap } from "@/lib/workflow/gap-analysis";
import type { NormalizedRequirement } from "@/lib/proposal/quality-gate";
import type { EvidenceReference } from "@/lib/proposal/structured-content";

type RankedValue<T> = { value: T; index: number; score: number };

const WORD = /[a-z0-9][a-z0-9_-]{2,}/g;
const STOP_WORDS = new Set([
  "and", "are", "client", "for", "from", "into", "proposal", "section",
  "that", "the", "their", "this", "using", "with", "will",
]);

function terms(value: string): Set<string> {
  return new Set((value.toLowerCase().match(WORD) ?? []).filter((term) => !STOP_WORDS.has(term)));
}

function relevance(value: unknown, query: Set<string>): number {
  const text = JSON.stringify(value ?? "").toLowerCase();
  let score = 0;
  for (const term of query) if (text.includes(term)) score += 1;
  return score;
}

function ranked<T>(values: T[], query: Set<string>, pinned: (value: T) => boolean = () => false): T[] {
  return values
    .map((value, index): RankedValue<T> => ({ value, index, score: relevance(value, query) + (pinned(value) ? 1000 : 0) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.value);
}

function fitJson<T>(values: T[], maximumCharacters: number): T[] {
  const kept: T[] = [];
  for (const value of values) {
    const candidate = [...kept, value];
    if (JSON.stringify(candidate).length > maximumCharacters) continue;
    kept.push(value);
  }
  return kept;
}

function evidenceBlock(reference: EvidenceReference): string {
  const location = [reference.worksheetName, reference.tableId, reference.cellRange, reference.pageNumber ? `page ${reference.pageNumber}` : null, reference.sectionTitle]
    .filter(Boolean)
    .join(" | ");
  const text = reference.sourceText ?? reference.excerpt ?? "";
  return `[${reference.sourceId}] ${reference.fileName} | ${location || "Document-level source"}\n${text}`;
}

function fitEvidence(references: EvidenceReference[], maximumCharacters: number): { text: string; references: EvidenceReference[] } {
  const blocks: string[] = [];
  const kept: EvidenceReference[] = [];
  let length = 0;
  for (const reference of references) {
    const block = evidenceBlock(reference);
    if (!block.trim() || length + block.length > maximumCharacters) continue;
    blocks.push(block);
    kept.push(reference);
    length += block.length;
  }
  return { text: blocks.join("\n\n"), references: kept };
}

export interface LocalSectionPromptInput {
  sectionKey: string;
  sectionName: string;
  sectionInstructions: string;
  requirements: NormalizedRequirement[];
  gaps: ProposalGap[];
  userAnswers: Record<string, string>;
  gapDecisions: Record<string, unknown>;
  evidence: EvidenceReference[];
  similarProposals: unknown[];
}

export interface LocalSectionPromptBudget {
  maximumCharacters: number;
  requirements: NormalizedRequirement[];
  gaps: ProposalGap[];
  userAnswers: Record<string, string>;
  gapDecisions: Record<string, unknown>;
  evidenceText: string;
  evidence: EvidenceReference[];
  similarProposals: unknown[];
}

/**
 * Deterministically selects section-relevant material for a small local model.
 * Remote providers never use this function. Requirement-linked evidence is
 * pinned ahead of lexical matches so mandatory traceability survives trimming.
 */
export function buildLocalSectionPrompt(input: LocalSectionPromptInput, maximumCharacters = 12_000): LocalSectionPromptBudget {
  const limit = Math.max(6_000, maximumCharacters);
  const query = terms(`${input.sectionKey} ${input.sectionName} ${input.sectionInstructions}`);
  const requirements = fitJson(ranked(input.requirements, query), Math.round(limit * 0.22));
  const requirementIds = new Set(requirements.flatMap((item) => [item.id, ...item.sourceRequirementIds]));
  const gaps = fitJson(ranked(input.gaps, query, (gap) => gap.requirementIds.some((id) => requirementIds.has(id))), Math.round(limit * 0.12));
  const selectedGapIds = new Set(gaps.map((gap) => gap.id));
  const answerEntries = ranked(Object.entries(input.userAnswers), query);
  const decisionEntries = ranked(Object.entries(input.gapDecisions), query, ([id]) => selectedGapIds.has(id));
  const userAnswers = Object.fromEntries(fitJson(answerEntries, Math.round(limit * 0.08)));
  const gapDecisions = Object.fromEntries(fitJson(decisionEntries, Math.round(limit * 0.08)));
  const evidenceRanked = ranked(input.evidence, query, (reference) => reference.requirementIds.some((id) => requirementIds.has(id)));
  const evidence = fitEvidence(evidenceRanked, Math.round(limit * 0.36));
  const similarProposals = fitJson(ranked(input.similarProposals, query), Math.round(limit * 0.06));
  return {
    maximumCharacters: limit,
    requirements,
    gaps,
    userAnswers,
    gapDecisions,
    evidenceText: evidence.text,
    evidence: evidence.references,
    similarProposals,
  };
}
