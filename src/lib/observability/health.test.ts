import { describe, expect, it, vi } from "vitest";
import { checkSystemHealth, REQUIRED_HEALTH_TABLES } from "./health";

describe("checkSystemHealth", () => {
  it("returns 200 ok when database, required tables, and runtime profile are healthy", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT 1")) return { rows: [{ ok: 1 }] };
      return {
        rows: [
          Object.fromEntries(REQUIRED_HEALTH_TABLES.map((t) => [t, t])),
        ],
      };
    });

    const result = await checkSystemHealth({
      query,
      getRuntimeProfile: () => ({ provider: "gemini", model: "gemini-3.5-flash", localOnly: false }),
      now: () => new Date("2026-12-28T08:00:00.000Z"),
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body.status).toBe("ok");
    expect(result.body.checks.database.ok).toBe(true);
    expect(result.body.checks.schema).toEqual({ ok: true, missingTables: [] });
    expect(result.body.runtime).toEqual({
      ok: true,
      provider: "gemini",
      model: "gemini-3.5-flash",
      localOnly: false,
    });
  });

  it("returns 503 degraded and lists missing tables when schema is incomplete", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT 1")) return { rows: [{ ok: 1 }] };
      return {
        rows: [{ checkpoints: "checkpoints", llm_usage_events: null, workflow_jobs: "workflow_jobs" }],
      };
    });

    const result = await checkSystemHealth({
      query,
      getRuntimeProfile: () => ({ provider: "gemini", model: "gemini-3.5-flash", localOnly: false }),
    });

    expect(result.httpStatus).toBe(503);
    expect(result.body.status).toBe("degraded");
    expect(result.body.checks.database.ok).toBe(true);
    expect(result.body.checks.schema).toEqual({
      ok: false,
      missingTables: ["llm_usage_events"],
    });
  });

  it("returns 503 degraded on DB error without leaking connection secrets", async () => {
    const query = vi.fn(async () => {
      throw new Error("password authentication failed for postgres://user:supersecret@db.internal:5432/ai_app");
    });

    const result = await checkSystemHealth({
      query,
      getRuntimeProfile: () => {
        throw new Error("GEMINI_API_KEY=AIzaSecretKey123 is invalid");
      },
    });

    expect(result.httpStatus).toBe(503);
    expect(result.body.status).toBe("degraded");
    expect(result.body.checks.database.ok).toBe(false);
    expect(result.body.runtime.ok).toBe(false);
    const serialized = JSON.stringify(result.body);
    expect(serialized).not.toContain("supersecret");
    expect(serialized).not.toContain("AIzaSecretKey123");
    expect(serialized).not.toContain("db.internal");
  });
});
