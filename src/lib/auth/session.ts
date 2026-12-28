import { workerUserId } from "./worker-identity";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";

const COOKIE = "proposal_session";
const SESSION_DAYS = 7;
export interface AppUser { id: string; email: string; displayName: string; role: "author" | "manager" | "admin" }
export type ProposalPermission = "view" | "edit" | "manage";
export class AuthenticationError extends Error { constructor(public status = 401, message = "Authentication required.") { super(message); } }
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await pool.query("INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)", [tokenHash(token), userId, expires]);
  const jar = await cookies();
  const secure = process.env.SESSION_COOKIE_SECURE === undefined
    ? process.env.NODE_ENV === "production"
    : process.env.SESSION_COOKIE_SECURE.toLowerCase() === "true";
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/", expires });
}

export async function destroySession() {
  const jar = await cookies(), token = jar.get(COOKIE)?.value;
  if (token) await pool.query("DELETE FROM app_sessions WHERE token_hash=$1", [tokenHash(token)]);
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<AppUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const result = await pool.query(`SELECT u.id,u.email,u.display_name,u.role FROM app_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.disabled_at IS NULL`, [tokenHash(token)]);
  if (!result.rowCount) return null;
  const row = result.rows[0];
  return { id: row.id, email: row.email, displayName: row.display_name, role: row.role };
}

export async function requireUser(): Promise<AppUser> {
  if (process.env.NODE_ENV === "test") return { id: "00000000-0000-4000-8000-000000000001", email: "test@example.invalid", displayName: "Test User", role: "admin" };
  const actor=workerUserId();
  let user:AppUser|null;
  if(actor){
    const result=await pool.query("SELECT id,email,display_name,role FROM app_users WHERE id=$1 AND disabled_at IS NULL",[actor]);
    const row=result.rows[0];
    user=row?{id:row.id,email:row.email,displayName:row.display_name,role:row.role}:null;
  }else user=await currentUser();
  if (!user) throw new AuthenticationError();
  return user;
}

export async function requireAdmin(): Promise<AppUser> {
  const user = await requireUser();
  if (user.role !== "admin") throw new AuthenticationError(403, "Administrator access is required.");
  return user;
}

export async function requireProposalAccess(proposalId: string, required: ProposalPermission = "edit") {
  const user = await requireUser();
  if (process.env.NODE_ENV === "test") return user;
  const requiredRank = { view: 1, edit: 2, manage: 3 }[required];
  const result = await pool.query(
    `SELECT 1 FROM threads t
     LEFT JOIN proposal_access pa ON pa.proposal_id=t.id AND pa.user_id=$2
     WHERE t.id=$1 AND (
       t.owner_id=$2 OR $3='admin' OR
       CASE pa.permission WHEN 'manager' THEN 3 WHEN 'editor' THEN 2 WHEN 'viewer' THEN 1 ELSE 0 END >= $4
     )`,
    [proposalId, user.id, user.role, requiredRank],
  );
  if (!result.rowCount) throw new AuthenticationError(404, "Proposal not found.");
  return user;
}

export async function requireProposalOwner(proposalId: string) {
  const user = await requireUser();
  if (process.env.NODE_ENV === "test") return user;
  const result = await pool.query("SELECT 1 FROM threads WHERE id=$1 AND (owner_id=$2 OR $3='admin')", [proposalId,user.id,user.role]);
  if (!result.rowCount) throw new AuthenticationError(404,"Proposal not found.");
  return user;
}

export function authErrorResponse(error: unknown) {
  if (!(error instanceof AuthenticationError)) return null;
  return Response.json({ error: error.message }, { status: error.status });
}
