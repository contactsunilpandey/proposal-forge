import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, requireProposalAccess } from "@/lib/auth/session";

const permissions = new Set(["viewer", "editor", "manager"]);
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params; await requireProposalAccess(id, "manage");
    const [members, users] = await Promise.all([
      pool.query(`SELECT pa.user_id,pa.permission,u.email,u.display_name,u.role FROM proposal_access pa JOIN app_users u ON u.id=pa.user_id WHERE pa.proposal_id=$1 ORDER BY u.display_name`, [id]),
      pool.query(`SELECT id,email,display_name,role FROM app_users WHERE disabled_at IS NULL ORDER BY display_name,email`),
    ]);
    return NextResponse.json({ members: members.rows, users: users.rows });
  } catch (error) { return authErrorResponse(error) ?? NextResponse.json({ error: "Could not load proposal access." }, { status: 500 }); }
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params; const grantor = await requireProposalAccess(id, "manage"); const body = await request.json();
    const userId = typeof body.userId === "string" ? body.userId : "", permission = typeof body.permission === "string" ? body.permission : "";
    if (!userId || !permissions.has(permission)) return NextResponse.json({ error: "Choose a user and permission." }, { status: 422 });
    const owner = await pool.query("SELECT owner_id FROM threads WHERE id=$1", [id]);
    if (owner.rows[0]?.owner_id === userId) return NextResponse.json({ error: "The proposal owner already has full access." }, { status: 409 });
    await pool.query(`INSERT INTO proposal_access(proposal_id,user_id,permission,granted_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(proposal_id,user_id) DO UPDATE SET permission=EXCLUDED.permission,granted_by=EXCLUDED.granted_by,updated_at=now()`, [id,userId,permission,grantor.id]);
    return NextResponse.json({ success: true });
  } catch (error) { return authErrorResponse(error) ?? NextResponse.json({ error: "Could not assign proposal access." }, { status: 500 }); }
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params; await requireProposalAccess(id, "manage"); const userId = new URL(request.url).searchParams.get("userId");
    if (!userId) return NextResponse.json({ error: "User ID is required." }, { status: 400 });
    await pool.query("DELETE FROM proposal_access WHERE proposal_id=$1 AND user_id=$2", [id,userId]);
    return NextResponse.json({ success: true });
  } catch (error) { return authErrorResponse(error) ?? NextResponse.json({ error: "Could not remove proposal access." }, { status: 500 }); }
}
