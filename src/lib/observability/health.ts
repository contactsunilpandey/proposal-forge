export const REQUIRED_HEALTH_TABLES = [
  "checkpoints",
  "llm_usage_events",
  "workflow_jobs",
] as const;

export interface HealthRuntimeSummary {
  ok: boolean;
  provider?: string;
  model?: string;
  localOnly?: boolean;
  error?: string;
}

export interface SystemHealthReport {
  status: "ok" | "degraded";
  timestamp: string;
  checks: {
    database: {
      ok: boolean;
      latencyMs: number;
      error?: string;
    };
    schema: {
      ok: boolean;
      missingTables: string[];
    };
  };
  runtime: HealthRuntimeSummary;
}

export interface HealthCheckDeps {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
  getRuntimeProfile: () => { provider: string; model: string; localOnly: boolean };
  now?: () => Date;
}

export async function checkSystemHealth(deps: HealthCheckDeps): Promise<{
  httpStatus: 200 | 503;
  body: SystemHealthReport;
}> {
  const now = deps.now ?? (() => new Date());
  const timestamp = now().toISOString();

  // 1. Database connectivity check (SELECT 1)
  const dbStart = Date.now();
  let dbOk = false;
  let dbError: string | undefined;
  try {
    await deps.query("SELECT 1 AS ok");
    dbOk = true;
  } catch {
    dbOk = false;
    dbError = "Database connectivity check failed.";
  }
  const latencyMs = Math.max(0, Date.now() - dbStart);

  // 2. Core schema table check (only when DB is reachable)
  let missingTables: string[] = [...REQUIRED_HEALTH_TABLES];
  let schemaOk = false;
  if (dbOk) {
    try {
      const checks = REQUIRED_HEALTH_TABLES.map((table) => `to_regclass($${REQUIRED_HEALTH_TABLES.indexOf(table) + 1}) AS "${table}"`);
      const result = await deps.query(
        `SELECT ${checks.join(", ")}`,
        REQUIRED_HEALTH_TABLES.map((table) => `public.${table}`),
      );
      const row = result.rows[0] ?? {};
      missingTables = REQUIRED_HEALTH_TABLES.filter((table) => !row[table]);
      schemaOk = missingTables.length === 0;
    } catch {
      schemaOk = false;
      missingTables = [...REQUIRED_HEALTH_TABLES];
    }
  }

  // 3. Non-sensitive AI runtime summary (zero LLM calls, zero secrets)
  let runtime: HealthRuntimeSummary;
  try {
    const profile = deps.getRuntimeProfile();
    runtime = {
      ok: true,
      provider: profile.provider,
      model: profile.model,
      localOnly: profile.localOnly,
    };
  } catch {
    runtime = {
      ok: false,
      error: "AI runtime profile configuration is invalid.",
    };
  }

  const healthy = dbOk && schemaOk;

  return {
    httpStatus: healthy ? 200 : 503,
    body: {
      status: healthy ? "ok" : "degraded",
      timestamp,
      checks: {
        database: dbOk ? { ok: true, latencyMs } : { ok: false, latencyMs, error: dbError },
        schema: { ok: schemaOk, missingTables },
      },
      runtime,
    },
  };
}
