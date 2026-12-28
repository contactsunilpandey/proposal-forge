export interface UsageBreakdown {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
}

export interface WorkflowUsageSummary extends UsageBreakdown {
  workflowId: string;
  estimatedCostUsd: number;
  missingUsageEvents: number;
  eventCount: number;
  byNode: Array<UsageBreakdown & { node: string; estimatedCostUsd: number; eventCount: number }>;
  bySection: Array<UsageBreakdown & { section: string; estimatedCostUsd: number; eventCount: number }>;
  byModel: Array<UsageBreakdown & { model: string; estimatedCostUsd: number; eventCount: number }>;
}
