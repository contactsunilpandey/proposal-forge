import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { sendPasswordResetEmail } from "@/lib/auth/password-reset-email";

const generic = "If an active account matches that email, a password-reset link will be sent.";
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email) return NextResponse.json({ message: generic });
    const result = await pool.query("SELECT id,email,display_name FROM app_users WHERE email=$1 AND disabled_at IS NULL", [email]);
    if (!result.rowCount) return NextResponse.json({ message: generic });
    const user = result.rows[0];
    const recent = await pool.query("SELECT 1 FROM password_reset_tokens WHERE user_id=$1 AND created_at>now()-interval '5 minutes' AND used_at IS NULL", [user.id]);
    if (recent.rowCount) return NextResponse.json({ message: generic });
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await pool.query("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 minutes')", [user.id,tokenHash]);
    try { await sendPasswordResetEmail({ to:user.email,token,displayName:user.display_name }); }
    catch (error) { console.error("Password reset email delivery failed:", error instanceof Error ? error.message : "Unknown SMTP error"); }
    return NextResponse.json({ message: generic });
  } catch { return NextResponse.json({ message: generic }); }
}
