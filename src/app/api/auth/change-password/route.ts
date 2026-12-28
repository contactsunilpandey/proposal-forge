import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, createSession, requireUser } from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    if (newPassword.length < 12) return NextResponse.json({ error: "New password must contain at least 12 characters." }, { status: 422 });
    if (currentPassword === newPassword) return NextResponse.json({ error: "Choose a different password." }, { status: 422 });
    const result = await pool.query("SELECT password_hash FROM app_users WHERE id=$1 AND disabled_at IS NULL", [user.id]);
    if (!result.rowCount || !await verifyPassword(currentPassword, result.rows[0].password_hash))
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 403 });
    await pool.query("UPDATE app_users SET password_hash=$1 WHERE id=$2", [await hashPassword(newPassword), user.id]);
    await pool.query("DELETE FROM app_sessions WHERE user_id=$1", [user.id]);
    await createSession(user.id);
    return NextResponse.json({ success: true });
  } catch (error) { return authErrorResponse(error) ?? NextResponse.json({ error: "Could not change the password." }, { status: 500 }); }
}
