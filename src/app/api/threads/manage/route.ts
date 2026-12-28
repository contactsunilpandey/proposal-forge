import { NextResponse } from "next/server";
import { permanentlyDeleteThread } from "@/lib/workflow/thread-deletion";
import { pool } from "@/lib/db";
import { authErrorResponse, requireProposalOwner } from "@/lib/auth/session";
import { logEvent, withLogContext } from "@/lib/observability/logger";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (typeof body.id !== "string" || !body.id)
      return NextResponse.json(
        { error: "Missing proposal ID." },
        { status: 400 },
      );
    await requireProposalOwner(body.id);
    if (body.action === "rename") {
      if (typeof body.title !== "string" || !body.title.trim())
        return NextResponse.json(
          { error: "Enter a proposal title." },
          { status: 422 },
        );
      await pool.query("UPDATE threads SET title=$1 WHERE id=$2", [
        body.title.trim().slice(0, 200),
        body.id,
      ]);
    } else if (body.action === "remove") {
      await pool.query(
        `UPDATE threads
         SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{removedAt}', to_jsonb(NOW()::text))
         WHERE id=$1`,
        [body.id],
      );
    } else if (body.action === "restore") {
      await pool.query(
        "UPDATE threads SET metadata = COALESCE(metadata, '{}'::jsonb) - 'removedAt' WHERE id=$1",
        [body.id],
      );
    } else if (body.action === "delete") {
      if (body.confirmation !== body.title || !body.title)
        return NextResponse.json(
          { error: "Enter the proposal title exactly to confirm permanent deletion." },
          { status: 422 },
        );
      const current = await pool.query("SELECT title FROM threads WHERE id=$1", [
        body.id,
      ]);
      if (!current.rowCount)
        return NextResponse.json({ error: "Proposal not found." }, { status: 404 });
      if (current.rows[0].title !== body.title)
        return NextResponse.json(
          { error: "The proposal title has changed. Refresh and try again." },
          { status: 409 },
        );
      const activeJob = await pool.query("SELECT 1 FROM workflow_jobs WHERE proposal_id=$1 AND status IN ('queued','running') LIMIT 1", [body.id]).catch((error: { code?: string }) => {
        if (error.code === "42P01") return { rowCount: 0 };
        throw error;
      });
      if (activeJob.rowCount) return NextResponse.json({ error: "Cancel or wait for the active background job before deleting this proposal." }, { status: 409 });
      await permanentlyDeleteThread(body.id);
    } else
      return NextResponse.json(
        { error: "Invalid proposal action." },
        { status: 400 },
      );
    return NextResponse.json({ success: true });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" && /^[a-z0-9_]{1,32}$/i.test(error.code) ? error.code : "thread_action_failed";
    withLogContext({}, () => logEvent("error", "thread.action.failed", { errorCode: code }));
    return NextResponse.json(
      { error: "Could not update the proposal list." },
      { status: 500 },
    );
  }
}
