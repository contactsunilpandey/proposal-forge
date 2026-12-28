import type { PoolClient } from "pg";
import { pool } from "@/lib/db";

const OWNED_TABLE_DELETES = [
  ["proposal_quality_findings", "proposal_id"],
  ["proposal_requirement_section_map", "proposal_id"],
  ["proposal_evidence_versions", "proposal_id"],
  ["proposal_requirements", "proposal_id"],
  ["proposal_claim_review_events", "proposal_id"],
  ["llm_usage_events", "workflow_id"],
  ["langchain_chat_histories", "session_id"],
] as const;

async function tableExists(
  client: Pick<PoolClient, "query">,
  table: string,
) {
  const result = await client.query("SELECT to_regclass($1) AS name", [
    `public.${table}`,
  ]);
  return Boolean(result.rows[0]?.name);
}

export async function permanentlyDeleteThread(id: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [id]);
    for (const [table, column] of OWNED_TABLE_DELETES) {
      if (await tableExists(client, table))
        await client.query(`DELETE FROM ${table} WHERE ${column} = $1`, [id]);
    }
    if (await tableExists(client, "langchain_chunks"))
      await client.query(
        "DELETE FROM langchain_chunks WHERE metadata ->> 'proposalId' = $1",
        [id],
      );
    if (await tableExists(client, "documents"))
      await client.query(
        "DELETE FROM documents WHERE metadata ->> 'proposalId' = $1",
        [id],
      );
    else if (await tableExists(client, "document_chunks"))
      await client.query("DELETE FROM document_chunks WHERE proposal_id = $1", [id]);
    for (const table of ["checkpoint_writes", "checkpoint_blobs", "checkpoints"])
      if (await tableExists(client, table))
        await client.query(`DELETE FROM ${table} WHERE thread_id = $1`, [id]);
    if (await tableExists(client, "workflow_audit_events"))
      await client.query("DELETE FROM workflow_audit_events WHERE job_id IN (SELECT id FROM workflow_jobs WHERE proposal_id=$1)", [id]);
    if (await tableExists(client, "workflow_jobs"))
      await client.query("DELETE FROM workflow_jobs WHERE proposal_id=$1", [id]);
    await client.query("DELETE FROM threads WHERE id = $1", [id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
