import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";

export async function POST(request: Request) {
  const client = await pool.connect();
  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!token || password.length < 12) return NextResponse.json({ error: "The reset link and a password of at least 12 characters are required." }, { status: 422 });
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await client.query("BEGIN");
    const result = await client.query("SELECT id,user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE", [tokenHash]);
    if (!result.rowCount) { await client.query("ROLLBACK"); return NextResponse.json({ error: "This reset link is invalid or has expired." }, { status: 410 }); }
    const { id,user_id }=result.rows[0];
    await client.query("UPDATE app_users SET password_hash=$1 WHERE id=$2", [await hashPassword(password),user_id]);
    await client.query("UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [user_id]);
    await client.query("DELETE FROM app_sessions WHERE user_id=$1", [user_id]);
    await client.query("COMMIT");
    return NextResponse.json({ success:true });
  } catch { await client.query("ROLLBACK"); return NextResponse.json({ error:"Could not reset the password." }, { status:500 }); }
  finally { client.release(); }
}
