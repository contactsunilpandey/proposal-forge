import rawPrompts from "./prompts/proposalPrompts.json";
import { runtimeProfile } from "@/lib/ai/runtime-profile";

const REQUIRED_PROMPT_KEYS = [
  "generateTitleNode", "requirementAnalysisNodeSystem", "requirementAnalysisNodeUser",
  "gapAnalysisNodeSystem", "gapAnalysisNodeUser", "generateProposalSectionNodeSystem",
  "generateProposalSectionNodeUser", "aiReviewNodeSystem", "aiReviewNodeUser",
  "regenerateSectionsNodeSystem", "regenerateSectionsNodeUser",
] as const;

const REQUIRED_PLACEHOLDERS: Record<string, string[]> = {
  generateTitleNode: ["firstMessage"],
  requirementAnalysisNodeUser: ["context"],
  gapAnalysisNodeUser: ["requirements"],
  generateProposalSectionNodeSystem: ["sectionInstructions"],
  generateProposalSectionNodeUser: ["sectionName", "requirements", "gaps", "userAnswers", "companyKnowledge", "evidenceCatalog", "similarProposals"],
  aiReviewNodeUser: ["draft", "requirements"],
  regenerateSectionsNodeUser: ["sectionName", "content", "instruction", "context"],
};

export type PromptConfig = typeof rawPrompts;

export function validatePromptConfig(config: Record<string, unknown>): asserts config is PromptConfig {
  for (const key of REQUIRED_PROMPT_KEYS) {
    if (typeof config[key] !== "string" || !(config[key] as string).trim()) throw new Error(`Prompt configuration is missing non-empty key: ${key}`);
  }
  for (const [key, placeholders] of Object.entries(REQUIRED_PLACEHOLDERS)) {
    const value = String(config[key] || "");
    for (const placeholder of placeholders) {
      if (!value.includes(`{${placeholder}}`)) throw new Error(`Prompt ${key} is missing required placeholder {${placeholder}}`);
    }
  }
}

validatePromptConfig(rawPrompts);
export const prompts = rawPrompts;

const SMALL_LOCAL_SYSTEM_SUFFIX = `\n\nLOCAL MODEL CONTRACT:\nFollow the requested JSON schema exactly. Keep each field concise. Use only supplied context. Do not repeat the instructions, emit markdown fences, or add fields. If evidence is absent, state uncertainty in the schema instead of inventing content.`;

/** Preserve one business prompt while applying small, explicit provider adaptations. */
export function systemPrompt(value: string): string {
  return runtimeProfile().promptProfile === "small-local" ? `${value}${SMALL_LOCAL_SYSTEM_SUFFIX}` : value;
}
