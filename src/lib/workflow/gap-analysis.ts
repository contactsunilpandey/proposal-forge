import { z } from "zod";

export const gapCategorySchema = z.enum(["missing_information", "ambiguity", "contradiction", "risk"]);
export const gapPrioritySchema = z.enum(["blocking", "material", "editorial"]);
export const gapTopicSchema = z.enum(["scope", "commercial", "architecture", "integration", "security", "compliance", "migration", "delivery", "acceptance", "sla", "other"]);
export const gapHandlingSchema = z.enum(["ask_client", "provide_answer", "proceed_with_assumption", "include_as_risk", "resolve_during_discovery", "no_action"]);

export const proposalGapSchema = z.object({
  id: z.string().min(1),
  category: gapCategorySchema,
  priority: gapPrioritySchema,
  topic: gapTopicSchema,
  statement: z.string().min(1).max(1200),
  question: z.string().min(1).max(800).nullable(),
  requirementIds: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  handling: gapHandlingSchema,
  assumption: z.string().max(1000).nullable(),
  resolution: z.string().max(1000).nullable(),
});

export type ProposalGap = z.infer<typeof proposalGapSchema>;
export type GapHandling = z.infer<typeof gapHandlingSchema>;
export interface GapDecision { handling: GapHandling; resolution: string | null }

const priorityWeight: Record<ProposalGap["priority"], number> = { blocking: 0, material: 1, editorial: 2 };
const topicWeight: Record<ProposalGap["topic"], number> = {
  commercial: 0, compliance: 1, security: 2, scope: 3, acceptance: 4, sla: 5,
  architecture: 6, integration: 7, migration: 8, delivery: 9, other: 10,
};

export function normalizeAndRankGaps(input: ProposalGap[]): ProposalGap[] {
  return [...input]
    .sort((a, b) => priorityWeight[a.priority] - priorityWeight[b.priority]
      || topicWeight[a.topic] - topicWeight[b.topic]
      || a.id.localeCompare(b.id))
    .map((gap, index) => ({ ...gap, id: `G${index + 1}` }));
}

export function selectPriorityClarifications(gaps: ProposalGap[], limit = 5) {
  const selected = normalizeAndRankGaps(gaps)
    .filter((gap) => gap.handling === "ask_client" && gap.question)
    .slice(0, limit);
  return {
    clarificationGapIds: selected.map((gap) => gap.id),
    clarificationQuestions: selected.map((gap) => gap.question as string),
  };
}

export function validateGapContinuation(input: {
  gaps: ProposalGap[];
  selectedGapIds: string[];
  userAnswers: Record<string, string>;
  decisions: Record<string, GapDecision>;
}): string[] {
  const selected = new Set(input.selectedGapIds);
  const errors: string[] = [];
  for (const gap of input.gaps.filter((item) => item.priority === "blocking")) {
    if (selected.has(gap.id)) {
      if (!gap.question || !input.userAnswers[gap.question]?.trim()) errors.push(`${gap.id} requires a clarification answer.`);
      continue;
    }
    const decision = input.decisions[gap.id];
    if (!decision || !["provide_answer", "proceed_with_assumption", "resolve_during_discovery"].includes(decision.handling)) {
      errors.push(`${gap.id} is blocking and requires an explicit handling decision.`);
    } else if (!decision.resolution?.trim()) {
      errors.push(`${gap.id} requires a documented assumption or resolution.`);
    }
  }
  return errors;
}
