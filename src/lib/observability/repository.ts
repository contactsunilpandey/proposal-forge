import { createHash, randomUUID } from "crypto";
import type { UsageMetadata } from "@langchain/core/messages";
import { pool } from "@/lib/db";
import { estimateCostUsd } from "./pricing";
import type { WorkflowUsageSummary } from "./types";

export interface RecordUsageInput {
  workflowId: string;
  node: string;
  section?: string | null;
  model: string;
  provider?: string;
  providerRequestId?: string | null;
  usage?: UsageMetadata | null;
  status: "succeeded" | "failed";
  errorCode?: string | null;
}

interface UsageSummaryRow {
  node_name: string; section_name: string | null; model: string;
  input_tokens: string | number; output_tokens: string | number; total_tokens: string | number;
  cached_input_tokens: string | number; reasoning_tokens: string | number; estimated_cost_usd: string | number;
  event_count: string | number; missing_usage_events: string | number;
}

export async function recordUsageEvent(input: RecordUsageInput): Promise<void> {
  const usage = input.usage;
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  const cached = usage?.input_token_details?.cache_read ?? 0;
  const reasoning = usage?.output_token_details?.reasoning ?? 0;
  const estimated = estimateCostUsd(input.model, inputTokens, outputTokens, cached);
  const identity = [input.workflowId, input.node, input.section ?? "", input.providerRequestId ?? randomUUID(), input.status].join("|");
  const eventKey = createHash("sha256").update(identity).digest("hex");
  await pool.query(
    `INSERT INTO llm_usage_events
      (event_key, workflow_id, node_name, section_name, provider, model, provider_request_id, status,
       usage_reported, input_tokens, output_tokens, total_tokens, cached_input_tokens, reasoning_tokens,
       estimated_cost_usd, pricing_version, error_code)
     VALUES ($1,$2,$3,$4,$17,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (event_key) DO NOTHING`,
    [eventKey, input.workflowId, input.node, input.section ?? null, input.model, input.providerRequestId ?? null,
      input.status, Boolean(usage), inputTokens, outputTokens, usage?.total_tokens ?? inputTokens + outputTokens,
      cached, reasoning, estimated.cost, estimated.pricing?.version ?? null, input.errorCode ?? null, input.provider ?? 'openai']
  );
}

export async function getWorkflowUsage(workflowId: string): Promise<WorkflowUsageSummary> {
  const result = await pool.query(`SELECT * FROM llm_workflow_usage_summary WHERE workflow_id = $1`, [workflowId]);
  const events = result.rows as UsageSummaryRow[];
  const base = { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, reasoningTokens: 0, estimatedCostUsd: 0, eventCount: 0 };
  type GroupItem = typeof base & { name: string };
  const group = (key: "node_name" | "section_name" | "model") => Object.values(events.reduce((all: Record<string, GroupItem>, row) => {
    const name = row[key] || "unassigned";
    const item = all[name] ||= { ...base, name };
    item.inputTokens += Number(row.input_tokens); item.outputTokens += Number(row.output_tokens);
    item.totalTokens += Number(row.total_tokens); item.cachedInputTokens += Number(row.cached_input_tokens);
    item.reasoningTokens += Number(row.reasoning_tokens); item.estimatedCostUsd += Number(row.estimated_cost_usd);
    item.eventCount += Number(row.event_count); return all;
  }, {}));
  const total = events.reduce((sum, row) => ({
    inputTokens: sum.inputTokens + Number(row.input_tokens), outputTokens: sum.outputTokens + Number(row.output_tokens),
    totalTokens: sum.totalTokens + Number(row.total_tokens), cachedInputTokens: sum.cachedInputTokens + Number(row.cached_input_tokens),
    reasoningTokens: sum.reasoningTokens + Number(row.reasoning_tokens), estimatedCostUsd: sum.estimatedCostUsd + Number(row.estimated_cost_usd),
    eventCount: sum.eventCount + Number(row.event_count),
  }), { ...base });
  return { workflowId, ...total, missingUsageEvents: events.reduce((n, row) => n + Number(row.missing_usage_events), 0),
    byNode: group("node_name").map((x) => ({ ...x, node: x.name })),
    bySection: group("section_name").map((x) => ({ ...x, section: x.name })),
    byModel: group("model").map((x) => ({ ...x, model: x.name })) };
}
