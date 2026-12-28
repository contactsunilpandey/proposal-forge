import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";

// Load .env.local then .env without overriding already-set shell env vars.
dotenv.config({ path: path.join(process.cwd(), ".env.local") });
dotenv.config({ path: path.join(process.cwd(), ".env") });

const REQUIRED_TABLES = ["checkpoints", "llm_usage_events", "workflow_jobs"] as const;

function resolvePgBinary(name: "pg_dump" | "pg_restore"): string {
  const candidates: string[] = [];
  if (process.env.PG_BIN_DIR) {
    candidates.push(path.join(process.env.PG_BIN_DIR, name));
  }
  candidates.push(
    `/Applications/Postgres.app/Contents/Versions/latest/bin/${name}`,
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    name,
  );
  for (const candidate of candidates) {
    if (candidate === name || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return name;
}

function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error(JSON.stringify({ ok: false, error: "DATABASE_URL is not set." }));
    process.exit(1);
  }

  const pgDump = resolvePgBinary("pg_dump");
  const pgRestore = resolvePgBinary("pg_restore");
  const tmpFile = path.join(os.tmpdir(), `ai-app-backup-verify-${process.pid}-${Date.now()}.dump`);
  const startedAt = Date.now();

  try {
    // 1. Non-destructive custom-format dump to a temporary archive
    execFileSync(pgDump, ["--format=custom", "--no-owner", "--no-privileges", "--file", tmpFile, databaseUrl], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120_000,
    });

    const stats = fs.statSync(tmpFile);
    if (stats.size <= 0) {
      throw new Error("Generated pg_dump archive is empty (0 bytes).");
    }

    // 2. Validate archive integrity by reading the TOC via pg_restore --list
    const tocOutput = execFileSync(pgRestore, ["--list", tmpFile], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60_000,
    });

    const tocLines = tocOutput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith(";"));

    const missingTables = REQUIRED_TABLES.filter(
      (table) => !new RegExp(`\\bTABLE\\b.*\\b${table}\\b`).test(tocOutput),
    );

    const durationMs = Date.now() - startedAt;
    const summary = {
      ok: missingTables.length === 0,
      archiveBytes: stats.size,
      tocEntries: tocLines.length,
      verifiedTables: REQUIRED_TABLES.filter((t) => !missingTables.includes(t)),
      missingTables,
      durationMs,
    };

    console.log(JSON.stringify(summary, null, 2));
    if (!summary.ok) {
      process.exit(1);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Redact any embedded database credentials if a child-process message included the URI.
    const safeMessage = message.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "postgresql://[REDACTED]");
    console.error(JSON.stringify({ ok: false, error: safeMessage }, null, 2));
    process.exit(1);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Best-effort temp cleanup.
    }
  }
}

main();
