import type { BaseMessage } from "@langchain/core/messages";
import type { UsageMetadata } from "@langchain/core/messages";
import type { Runnable } from "@langchain/core/runnables";
import { recordUsageEvent } from "./repository";
import { errorTelemetryCode } from './error-category';
import { logEvent, withLogContext } from "./logger";
import { enforceConfiguredGuardrails } from "@/lib/ai/guardrails";
import { isLocalAiProvider, providerSchema } from "@/lib/ai/runtime-profile";

export interface InstrumentationContext { workflowId: string; node: string; section?: string | null; model: string; provider?: string }

export async function invokeInstrumentedStructured<T>(
  runnable: Runnable<Record<string, unknown>, { raw: BaseMessage; parsed: T }>,
  input: Record<string, unknown>,
  context: InstrumentationContext,
  onUsage?: (usage?: UsageMetadata) => void,
): Promise<T> {
  const started = Date.now();
  const activity = (level: "info"|"warn", event: string, metadata: Record<string,unknown>) => withLogContext({ proposalId: context.workflowId }, () => logEvent(level, event, { node: context.node, section: context.section || undefined, provider: context.provider || "unknown", model: context.model, durationMs: Date.now() - started, ...metadata }));
  activity("info", "model.invocation.started", { status: "started" });
  let result: { raw: BaseMessage; parsed: T; parsingError?: unknown };
  try {
    const parsedProvider = providerSchema.safeParse(context.provider);
    if (!parsedProvider.success || !isLocalAiProvider(parsedProvider.data)) {
      await enforceConfiguredGuardrails("external_transmission", JSON.stringify(input), { workflowId: context.workflowId, node: context.node });
    }
    result = await runnable.invoke(input);
    await enforceConfiguredGuardrails("output", JSON.stringify(result.parsed), { workflowId: context.workflowId, node: context.node });
  } catch (error) {
    const errorCode = errorTelemetryCode(error);
    await recordUsageEvent({ ...context, status: "failed", errorCode });
    activity("warn", "model.invocation.failed", { status: "failed", errorCode });
    throw error;
  }
  const metadata = result.raw.response_metadata as Record<string, unknown>;
  const usage = (result.raw as BaseMessage & { usage_metadata?: UsageMetadata }).usage_metadata;
  onUsage?.(usage);
  const valid = result.parsed !== null && result.parsed !== undefined;
  const rawErr = result.parsingError;
  const zodIssues = rawErr && typeof rawErr === "object" && "issues" in rawErr && Array.isArray((rawErr as { issues?: unknown[] }).issues)
    ? (rawErr as { issues: Array<{ code?: string; path?: unknown[] }> }).issues
    : rawErr && typeof rawErr === "object" && "cause" in rawErr && (rawErr as { cause?: { issues?: unknown[] } }).cause?.issues
      ? (rawErr as { cause: { issues: Array<{ code?: string; path?: unknown[] }> } }).cause.issues
      : null;
  const parseReason = !valid && zodIssues
    ? zodIssues.slice(0, 6).map((issue) => `${(issue.path || []).join(".") || "root"}:${issue.code || "invalid"}`).join("; ")
    : !valid && rawErr instanceof Error
      ? rawErr.name
      : undefined;
  await recordUsageEvent({ ...context, providerRequestId: String(metadata?.id ?? metadata?.response_id ?? "") || null, usage, status: valid ? 'succeeded' : 'failed', ...(!valid ? {errorCode:'invalid_output'} : {}) });
  activity(valid ? "info" : "warn", valid ? "model.invocation.succeeded" : "model.invocation.failed", { status: valid ? "succeeded" : "failed", inputTokens: usage?.input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0, ...(!valid ? { errorCode: "invalid_output", ...(parseReason ? { reason: parseReason } : {}) } : {}) });
  if (!valid) {
    const error = new Error('Structured output was unavailable.');
    error.name = 'OutputParserException';
    throw error;
  }
  return result.parsed;
}
