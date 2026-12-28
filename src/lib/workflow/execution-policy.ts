export type ExecutionPolicy = "automatic" | "direct" | "background";
export type ModelProvider = "openai" | "lmstudio" | "ollama" | "gemini" | "anthropic" | "grok" | "xai" | "openai_compatible";
export type Operation = "workflow" | "semantic_review" | "regeneration" | "chat" | "lookup";

/** Policy affects new operations only. Persist the resolved value on the job. */
export function resolveExecutionMode(policy: ExecutionPolicy, provider: ModelProvider, operation: Operation): "direct" | "background" {
  if (operation === "chat" || operation === "lookup") return "direct";
  if (policy !== "automatic") return policy;
  return provider === "lmstudio" || provider === "ollama" ? "background" : "direct";
}

export interface ExecutionSnapshot {
  version: 1;
  provider: ModelProvider;
  model: string;
  evaluatorModel: string;
  embeddingProfile: string;
  guardrailPolicy: string;
  executionMode: "direct" | "background";
}

/** Do not silently send a queued operation through a different provider. */
export function assertMatchingProfile(expected: ExecutionSnapshot, actual: ExecutionSnapshot): void {
  for (const key of ["version", "provider", "model", "evaluatorModel", "embeddingProfile", "guardrailPolicy"] as const) {
    if (expected[key] !== actual[key]) throw new Error(`Worker profile mismatch: ${key}. Restore the queued profile before resuming.`);
  }
}
