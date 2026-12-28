import { config } from "dotenv";
import { Pool } from "pg";
import { hashPassword } from "../src/lib/auth/password";

config({ path: ".env.local" });
config();

async function main() {
  const [emailRaw, displayName, role = "admin"] = process.argv.slice(2);
  const password = process.env.ACCOUNT_PASSWORD || "";
  const email = emailRaw?.trim().toLowerCase();
  if (!email || !displayName || !["author","manager","admin"].includes(role) || password.length < 12) {
    throw new Error("Usage: set ACCOUNT_PASSWORD, then account:create -- <email> <display-name> [author|manager|admin]. Password must be at least 12 characters.");
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const hash = await hashPassword(password);
    await pool.query(`INSERT INTO app_users(email,display_name,password_hash,role) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,password_hash=EXCLUDED.password_hash,role=EXCLUDED.role,disabled_at=NULL`, [email, displayName, hash, role]);
    console.log(`Account ready: ${email} (${role})`);
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
