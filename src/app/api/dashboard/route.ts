import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, requireUser } from "@/lib/auth/session";
import { getCompiledGraph } from "@/lib/workflow/graph";
import { deriveWorkflowStatus, resolveWorkflowError, workflowStatusMessage } from "@/lib/workflow/workflow-status";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { activeLockedProposalIds } from "@/lib/workflow/action-lock";

export async function GET() {
  try {
    const user = await requireUser();
    const result = await pool.query(`SELECT t.id,t.title,t.metadata,t.owner_id,t.ai_profile,u.display_name AS owner_name,
      CASE WHEN t.owner_id=$1 THEN 'owner' WHEN $2='admin' THEN 'admin' ELSE pa.permission END AS access,
      (SELECT count(*)::int FROM documents d WHERE d.metadata->>'proposalId'=t.id::text) AS source_count,
      (SELECT count(*)::int FROM proposal_access a WHERE a.proposal_id=t.id) AS member_count
      FROM threads t LEFT JOIN app_users u ON u.id=t.owner_id
      LEFT JOIN proposal_access pa ON pa.proposal_id=t.id AND pa.user_id=$1
      WHERE (t.owner_id=$1 OR $2='admin' OR pa.user_id=$1) AND NOT (COALESCE(t.metadata,'{}'::jsonb) ? 'removedAt')
      ORDER BY COALESCE(t.metadata->>'createdAt',t.metadata->>'created_at') DESC NULLS LAST LIMIT 50`, [user.id,user.role]);
    const graph = await getCompiledGraph();
    const proposalIds = result.rows.map((row: { id: string }) => row.id);
    const [lockedIds, activeJobsResult] = await Promise.all([
      activeLockedProposalIds(pool, proposalIds),
      proposalIds.length
        ? pool
            .query("SELECT DISTINCT proposal_id FROM workflow_jobs WHERE proposal_id = ANY($1::uuid[]) AND status IN ('queued','running')", [proposalIds])
            .catch((error: { code?: string }) => (error.code === "42P01" ? { rows: [] } : Promise.reject(error)))
        : Promise.resolve({ rows: [] }),
    ]);
    const activeJobIds = new Set(activeJobsResult.rows.map((row: { proposal_id: string }) => row.proposal_id));
    const proposals = await Promise.all(result.rows.map(async row => {
      try {
        const snapshot = await graph.getState({ configurable: { thread_id: row.id } });
        const values = snapshot.values || {};
        const error = resolveWorkflowError(values.workflowError, snapshot.tasks, snapshot.createdAt);
        const hasActiveExecution = lockedIds.has(row.id) || activeJobIds.has(row.id);
        const status = deriveWorkflowStatus({ hasState: Object.keys(values).length > 0, nextNodes: snapshot.next, exportUrl: values.exportUrl, error, hasActiveExecution });
        const findings = Array.isArray(values.qualityReport?.findings) ? values.qualityReport.findings : [];
        const unresolved = findings.filter((finding: { blocking?: boolean; status?: string }) => finding.blocking && !["resolved","accepted"].includes(finding.status || "")).length;
        return { ...row, status, stage: workflowStatusMessage(snapshot.next?.[0]), unresolved_findings: unresolved,
          requirements_addressed: values.qualityReport?.summary?.addressedRequirements ?? null,
          requirements_total: values.qualityReport?.summary?.totalRequirements ?? null };
      } catch { return { ...row, status:"not_started", stage:"Not started", unresolved_findings:0, requirements_addressed:null, requirements_total:null }; }
    }));
    const counts = proposals.reduce((all:Record<string,number>,proposal) => { all.total++; all[proposal.status]=(all[proposal.status]||0)+1; return all; }, {total:0,not_started:0,running:0,waiting_for_input:0,failed:0,completed:0});
    const profile=runtimeProfile();
    return NextResponse.json({ counts, proposals, profile:{ name:profile.name,provider:profile.provider,model:profile.model,embeddingModel:profile.embeddingModel,localOnly:profile.localOnly } });
  } catch(error) { return authErrorResponse(error) ?? NextResponse.json({error:"Could not load the dashboard."},{status:500}); }
}
