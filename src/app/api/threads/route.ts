import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, requireUser } from "@/lib/auth/session";
import { runtimeProfile } from "@/lib/ai/runtime-profile";

// GET: Fetch all existing threads
export async function GET() {
  try {
    const user = await requireUser();
    const result = await pool.query(
      `SELECT t.id, t.title, t.metadata, t.owner_id, u.display_name AS owner_name,
              CASE WHEN t.owner_id=$1 THEN 'owner' WHEN $2='admin' THEN 'admin' ELSE pa.permission END AS access
       FROM threads t
       LEFT JOIN app_users u ON u.id=t.owner_id
       LEFT JOIN proposal_access pa ON pa.proposal_id=t.id AND pa.user_id=$1
       WHERE t.owner_id=$1 OR $2='admin' OR pa.user_id=$1
       ORDER BY COALESCE(metadata ->> 'createdAt', metadata ->> 'created_at') DESC NULLS LAST`,
      [user.id, user.role],
    );
    return NextResponse.json({
      threads: result.rows.filter((row) => !row.metadata?.removedAt),
      removedThreads: result.rows.filter((row) => row.metadata?.removedAt),
    });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("Error fetching threads:", error);
    return NextResponse.json(
      { error: "Failed to fetch threads" },
      { status: 500 }
    );
  }
}

// POST: Create a new blank thread entry
export async function POST() {
  try {
    const user = await requireUser();
    const id = crypto.randomUUID();
    const defaultTitle = "New Proposal Thread";
    const metadata = { createdAt: new Date().toISOString() };

    const result = await pool.query(
      `INSERT INTO threads (id, title, metadata, owner_id, ai_profile)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, title, metadata`,
      [id, defaultTitle, JSON.stringify(metadata), user.id, runtimeProfile().name]
    );

    return NextResponse.json({ thread: result.rows[0] });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("Error creating new thread:", error);
    return NextResponse.json(
      { error: "Failed to create thread" },
      { status: 500 }
    );
  }
}
