import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, release, connect, poolQuery } = vi.hoisted(() => {
  const query = vi.fn();
  const release = vi.fn();
  return {
    query,
    release,
    poolQuery: vi.fn(),
    connect: vi.fn(async () => ({ query, release })),
  };
});
vi.mock("@/lib/db", () => ({ pool: { query: poolQuery, connect } }));

import { POST } from "./route";
import { permanentlyDeleteThread } from "@/lib/workflow/thread-deletion";

describe("permanent thread deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    poolQuery.mockResolvedValue({ rowCount: 1, rows: [] });
    query.mockImplementation(async (sql: string) =>
      sql.startsWith("SELECT to_regclass")
        ? { rowCount: 1, rows: [{ name: "present" }] }
        : { rowCount: 1, rows: [] },
    );
  });

  it("keeps remove recoverable and supports restoring it", async () => {
    await POST(
      new Request("http://localhost/api/threads/manage", {
        method: "POST",
        body: JSON.stringify({ id: "proposal-1", action: "remove" }),
      }),
    );
    expect(poolQuery.mock.calls[0][0]).toContain("removedAt");
    expect(poolQuery.mock.calls[0][0]).toContain("UPDATE threads");
    await POST(
      new Request("http://localhost/api/threads/manage", {
        method: "POST",
        body: JSON.stringify({ id: "proposal-1", action: "restore" }),
      }),
    );
    expect(poolQuery.mock.calls[1][0]).toContain("- 'removedAt'");
  });

  it("deletes proposal records, chat, documents, checkpoints and thread atomically", async () => {
    await permanentlyDeleteThread("proposal-1");
    const statements = query.mock.calls.map(([sql]) => sql);
    expect(statements[0]).toBe("BEGIN");
    expect(statements).toContain(
      "DELETE FROM langchain_chat_histories WHERE session_id = $1",
    );
    expect(statements).toContain("DELETE FROM checkpoints WHERE thread_id = $1");
    expect(statements).toContain("DELETE FROM workflow_audit_events WHERE job_id IN (SELECT id FROM workflow_jobs WHERE proposal_id=$1)");
    expect(statements).toContain("DELETE FROM workflow_jobs WHERE proposal_id=$1");
    expect(statements).toContain("DELETE FROM threads WHERE id = $1");
    expect(statements.at(-1)).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rolls back the whole deletion when one record cannot be removed", async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.startsWith("SELECT to_regclass"))
        return { rowCount: 1, rows: [{ name: "present" }] };
      if (sql.includes("proposal_quality_findings")) throw new Error("db error");
      return { rowCount: 1, rows: [] };
    });
    await expect(permanentlyDeleteThread("proposal-1")).rejects.toThrow("db error");
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });
});
