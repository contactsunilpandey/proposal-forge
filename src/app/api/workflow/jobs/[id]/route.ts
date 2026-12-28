import { NextResponse } from "next/server";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { JobStore } from "@/lib/workflow/job-store";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const result = await pool.query("SELECT proposal_id FROM workflow_jobs WHERE id=$1", [id]);
    if (!result.rowCount) return NextResponse.json({ error: "Workflow job not found." }, { status: 404 });
    const user = await requireProposalAccess(result.rows[0].proposal_id, "edit");
    const cancelled = await new JobStore(pool).requestCancellation(id, user.id);
    if (!cancelled) return NextResponse.json({ error: "This job is no longer cancellable." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Could not cancel the workflow job." }, { status: 500 });
  }
}
