import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";

export async function POST(request: Request) {
  const body = await request.json();
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  const result = await pool.query("SELECT id,password_hash FROM app_users WHERE email=$1 AND disabled_at IS NULL", [email]);
  const valid = result.rowCount ? await verifyPassword(password, result.rows[0].password_hash) : false;
  if (!valid) return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  await createSession(result.rows[0].id);
  return NextResponse.json({ success: true });
}

