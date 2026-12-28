import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, requireAdmin } from "@/lib/auth/session";
import { hashPassword } from "@/lib/auth/password";

const roles = new Set(["author", "manager", "admin"]);

export async function GET() {
  try {
    await requireAdmin();
    const result = await pool.query(`SELECT u.id,u.email,u.display_name,u.role,u.created_at,u.disabled_at,
      count(DISTINCT t.id)::int AS owned_proposals,count(DISTINCT pa.proposal_id)::int AS assigned_proposals,
      count(DISTINCT d.id)::int AS owned_documents
      FROM app_users u LEFT JOIN threads t ON t.owner_id=u.id LEFT JOIN proposal_access pa ON pa.user_id=u.id
      LEFT JOIN documents d ON d.owner_id=u.id
      GROUP BY u.id ORDER BY u.disabled_at NULLS FIRST,u.display_name,u.email`);
    return NextResponse.json({ users: result.rows });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Could not load users." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    if (body.action === "create") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 120) : "";
      const role = typeof body.role === "string" ? body.role : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!email || !email.includes("@") || !displayName || !roles.has(role) || password.length < 12)
        return NextResponse.json({ error: "Enter a valid email, name, role and password of at least 12 characters." }, { status: 422 });
      const existing = await pool.query("SELECT 1 FROM app_users WHERE email=$1", [email]);
      if (existing.rowCount) return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
      const result = await pool.query(`INSERT INTO app_users(email,display_name,password_hash,role) VALUES($1,$2,$3,$4)
        RETURNING id,email,display_name,role,created_at,disabled_at`, [email, displayName, await hashPassword(password), role]);
      return NextResponse.json({ user: result.rows[0] }, { status: 201 });
    }
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "User ID is required." }, { status: 400 });
    if (body.action === "update") {
      const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 120) : "";
      const role = typeof body.role === "string" ? body.role : "";
      if (!displayName || !roles.has(role)) return NextResponse.json({ error: "Valid name and role are required." }, { status: 422 });
      if (id === admin.id && role !== "admin") return NextResponse.json({ error: "You cannot remove your own administrator role." }, { status: 409 });
      await pool.query("UPDATE app_users SET display_name=$1,role=$2 WHERE id=$3", [displayName, role, id]);
    } else if (body.action === "disable") {
      if (id === admin.id) return NextResponse.json({ error: "You cannot disable your own account." }, { status: 409 });
      await pool.query("UPDATE app_users SET disabled_at=now() WHERE id=$1", [id]);
      await pool.query("DELETE FROM app_sessions WHERE user_id=$1", [id]);
    } else if (body.action === "enable") {
      await pool.query("UPDATE app_users SET disabled_at=NULL WHERE id=$1", [id]);
    } else if (body.action === "reset_password") {
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 12) return NextResponse.json({ error: "Password must contain at least 12 characters." }, { status: 422 });
      await pool.query("UPDATE app_users SET password_hash=$1 WHERE id=$2", [await hashPassword(password), id]);
      await pool.query("DELETE FROM app_sessions WHERE user_id=$1", [id]);
    } else if (body.action === "delete") {
      if (id === admin.id) return NextResponse.json({ error: "You cannot delete your own account." }, { status: 409 });
      const owned = await pool.query("SELECT count(*)::int AS count FROM threads WHERE owner_id=$1", [id]);
      if (owned.rows[0]?.count > 0) return NextResponse.json({ error: "Reassign or delete this user's owned proposals before deleting the account." }, { status: 409 });
      const documents = await pool.query("SELECT count(*)::int AS count FROM documents WHERE owner_id=$1", [id]);
      if (documents.rows[0]?.count > 0) return NextResponse.json({ error: "This account still owns knowledge, historical or commercial documents. Retain the account or migrate those sources before deletion." }, { status: 409 });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("UPDATE proposal_access SET granted_by=NULL WHERE granted_by=$1", [id]);
        const deleted = await client.query("DELETE FROM app_users WHERE id=$1", [id]);
        if (!deleted.rowCount) { await client.query("ROLLBACK"); return NextResponse.json({ error: "User not found." }, { status: 404 }); }
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    } else return NextResponse.json({ error: "Invalid user action." }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const auth = authErrorResponse(error); if (auth) return auth;
    const duplicate = Boolean(error && typeof error === "object" && "code" in error && error.code === "23505");
    return NextResponse.json({ error: duplicate ? "An account with this email already exists." : "Could not update the user." }, { status: duplicate ? 409 : 500 });
  }
}
