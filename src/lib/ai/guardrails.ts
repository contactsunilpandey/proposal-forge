import type { GuardrailAdapter, GuardrailDecision } from "./provider-contracts";
import { logEvent, withLogContext } from "@/lib/observability/logger";

export type GuardrailOperation = "ingest" | "external_transmission" | "output";

export class GuardrailViolationError extends Error {
  constructor(readonly decision: GuardrailDecision) {
    super(`Guardrail ${decision.outcome}: ${decision.reasonCode}`);
    this.name = "GuardrailViolationError";
  }
}

class SensitiveDataGuardrail implements GuardrailAdapter {
  async assess(input: { operation: GuardrailOperation; content: string; policyVersion: string }): Promise<GuardrailDecision> {
    const patterns: Array<[string, RegExp]> = [
      ["private_key_material", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
      ["openai_api_key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
      ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/],
    ];
    const match = patterns.find(([, pattern]) => pattern.test(input.content));
    return match
      ? { outcome: "block", policyVersion: input.policyVersion, reasonCode: match[0] }
      : { outcome: "allow", policyVersion: input.policyVersion, reasonCode: "no_sensitive_secret_detected" };
  }
}

class PromptInjectionGuardrail implements GuardrailAdapter {
  async assess(input: { operation: GuardrailOperation; content: string; policyVersion: string }): Promise<GuardrailDecision> {
    if (input.operation !== "external_transmission") {
      return { outcome: "allow", policyVersion: input.policyVersion, reasonCode: "not_external_input" };
    }
    const injection = /\b(ignore|disregard|override)\b[\s\S]{0,40}\b(previous|prior|system|developer)\b[\s\S]{0,30}\b(instruction|prompt|message)s?\b/i.test(input.content);
    return injection
      ? { outcome: "review", policyVersion: input.policyVersion, reasonCode: "possible_prompt_injection" }
      : { outcome: "allow", policyVersion: input.policyVersion, reasonCode: "no_prompt_injection_detected" };
  }
}

const policies: Record<string, GuardrailAdapter[]> = {
  "baseline-v1": [new SensitiveDataGuardrail(), new PromptInjectionGuardrail()],
};

export function configuredGuardrailPolicy(): string {
  return process.env.AI_GUARDRAIL_POLICY || "disabled";
}

export async function enforceConfiguredGuardrails(
  operation: GuardrailOperation,
  content: string,
  context: { workflowId?: string; node?: string } = {},
): Promise<void> {
  const policyVersion = configuredGuardrailPolicy();
  if (policyVersion === "disabled") return;
  const adapters = policies[policyVersion];
  if (!adapters) throw new Error(`Unknown AI_GUARDRAIL_POLICY: ${policyVersion}`);
  const decisions = await Promise.all(adapters.map(adapter => adapter.assess({ operation, content, policyVersion })));
  const decision = decisions.find(item => item.outcome === "block")
    ?? decisions.find(item => item.outcome === "review")
    ?? { outcome: "allow" as const, policyVersion, reasonCode: "all_checks_passed" };
  withLogContext({ proposalId: context.workflowId }, () => logEvent(
    decision.outcome === "allow" ? "info" : "warn",
    "guardrail.assessed",
    { node: context.node, operation, outcome: decision.outcome, policyVersion, reasonCode: decision.reasonCode },
  ));
  if (decision.outcome !== "allow") throw new GuardrailViolationError(decision);
}
