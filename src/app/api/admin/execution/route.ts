import { NextResponse } from "next/server";
import { authErrorResponse, requireAdmin } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { resolveExecutionMode, type ExecutionPolicy } from "@/lib/workflow/execution-policy";
import { jobProfile } from "@/lib/workflow/job-profile";

const policies = new Set<ExecutionPolicy>(["automatic", "direct", "background"]);

async function status() {
  const profile = jobProfile();
  const [setting, worker, jobs] = await Promise.all([
    pool.query("SELECT policy,updated_at FROM workflow_execution_settings WHERE id=1"),
    pool.query("SELECT count(*)::int AS count,max(heartbeat_at) AS last_seen FROM workflow_workers WHERE heartbeat_at>now()-interval '30 seconds' AND profile=$1::jsonb", [profile]),
    pool.query("SELECT count(*) FILTER (WHERE status='queued')::int AS queued,count(*) FILTER (WHERE status='running')::int AS running FROM workflow_jobs"),
  ]);
  const policy = (setting.rows[0]?.policy || "direct") as ExecutionPolicy;
  return {
    policy,
    effectiveMode: resolveExecutionMode(policy, profile.provider, "workflow"),
    worker: { online: worker.rows[0].count > 0, count: worker.rows[0].count, lastSeen: worker.rows[0].last_seen },
    jobs: jobs.rows[0],
  };
}

export async function GET() {
  try {
    await requireAdmin();
    return NextResponse.json(await status());
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Could not read execution settings." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const policy = body.policy as ExecutionPolicy;
    if (!policies.has(policy)) return NextResponse.json({ error: "Invalid execution policy." }, { status: 400 });
    const active = await pool.query("SELECT 1 FROM workflow_jobs WHERE status IN ('queued','running') LIMIT 1");
    if (active.rowCount) return NextResponse.json({ error: "Wait for or cancel active background jobs before changing execution policy." }, { status: 409 });
    const profile = jobProfile();
    const mode = resolveExecutionMode(policy, profile.provider, "workflow");
    if (mode === "background") {
      const worker = await pool.query("SELECT 1 FROM workflow_workers WHERE heartbeat_at>now()-interval '30 seconds' AND profile=$1::jsonb LIMIT 1", [profile]);
      if (!worker.rowCount) return NextResponse.json({ error: "Start a matching background worker before enabling this policy." }, { status: 409 });
    }
    await pool.query("UPDATE workflow_execution_settings SET policy=$1,updated_by=$2,updated_at=now() WHERE id=1", [policy, admin.id]);
    await pool.query("INSERT INTO workflow_audit_events(actor_id,event) VALUES($1,$2)", [admin.id, `execution.policy.${policy}`]);
    return NextResponse.json(await status());
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Could not update execution settings." }, { status: 500 });
  }
}
