import type { Pool } from "pg";

// Only requests constructed by the in-process review handler can carry this mark.
// No HTTP header or user-controlled field can bypass the advisory lock.
const held = new WeakSet<Request>();
export function alreadyLocked(request: Request): boolean { return held.has(request); }
export function markAlreadyLocked(request: Request): Request { held.add(request); return request; }

/**
 * Checks PostgreSQL's pg_locks to determine whether any live server process
 * currently holds the session advisory lock for a proposal's direct workflow
 * execution. PostgreSQL automatically releases session advisory locks when a
 * process crashes or disconnects, making this a reliable cross-process liveness
 * check with zero lock contention.
 */
export async function isProposalExecutionLocked(pool: Pool, proposalId: string): Promise<boolean> {
  try {
    const result = await pool.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_locks
         WHERE locktype = 'advisory'
           AND objsubid = 1
           AND ((classid::bigint << 32) | (objid::bigint & x'ffffffff'::bigint)) = hashtextextended($1, 0)
       ) AS locked`,
      [proposalId],
    );
    return Boolean(result.rows[0]?.locked);
  } catch {
    return false;
  }
}

/** Batch version of isProposalExecutionLocked for dashboard views. */
export async function activeLockedProposalIds(pool: Pool, proposalIds: readonly string[]): Promise<Set<string>> {
  if (!proposalIds.length) return new Set();
  try {
    const result = await pool.query(
      `SELECT id FROM unnest($1::text[]) AS id
       WHERE EXISTS (
         SELECT 1 FROM pg_locks
         WHERE locktype = 'advisory'
           AND objsubid = 1
           AND ((classid::bigint << 32) | (objid::bigint & x'ffffffff'::bigint)) = hashtextextended(id, 0)
       )`,
      [proposalIds],
    );
    return new Set(result.rows.map((row: { id: string }) => row.id));
  } catch {
    return new Set();
  }
}
