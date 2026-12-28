import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

type Context = { correlationId: string; requestId?: string; jobId?: string; proposalId?: string; userId?: string };
type Level = "debug" | "info" | "warn" | "error";
const context = new AsyncLocalStorage<Context>();
const fields = new Set(["node", "section", "provider", "model", "durationMs", "attempt", "status", "errorCode", "inputTokens", "outputTokens", "queueDepth", "signal", "httpStatus", "reason", "leaseSeconds", "heartbeatIntervalMs", "heartbeatDelayMs", "operation", "outcome", "policyVersion", "reasonCode", "percent", "elapsedMs", "checkpointId", "sectionProgress"]);
type FileState = { date: string; sequence: number; path: string; bytes: number };
let fileState: FileState | undefined;
let cleanedDate = "";

function positiveInteger(name: string, fallback: number) {
  const value = Number.parseInt(process.env[name] || String(fallback), 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function fileLoggingEnabled() {
  if (process.env.LOG_FILE_ENABLED !== undefined) return process.env.LOG_FILE_ENABLED.toLowerCase() === "true";
  return process.env.NODE_ENV !== "test";
}

function logDirectory() {
  return resolve(/*turbopackIgnore: true*/ process.env.LOG_DIRECTORY || join(/*turbopackIgnore: true*/ process.cwd(), "logs"));
}

function cleanExpiredFiles(directory: string, date: string) {
  if (cleanedDate === date) return;
  cleanedDate = date;
  const cutoff = Date.now() - positiveInteger("LOG_FILE_RETENTION_DAYS", 30) * 86400000;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !/^application-\d{4}-\d{2}-\d{2}-\d+(?:-\d+)?\.jsonl$/.test(entry.name)) continue;
    const path = join(directory, entry.name);
    if (statSync(path).mtimeMs < cutoff) unlinkSync(path);
  }
}

function selectFile(byteLength: number, date: string) {
  const directory = logDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  cleanExpiredFiles(directory, date);
  const maximum = positiveInteger("LOG_FILE_MAX_BYTES", 10 * 1024 * 1024);
  if (!fileState || fileState.date !== date || fileState.bytes + byteLength > maximum) {
    const sequence = fileState?.date === date ? fileState.sequence + 1 : 0;
    const suffix = sequence ? `-${sequence}` : "";
    const path = join(directory, `application-${date}-${process.pid}${suffix}.jsonl`);
    let bytes = 0;
    try { bytes = statSync(path).size; } catch { /* New file. */ }
    fileState = { date, sequence, path, bytes };
  }
  return fileState;
}

function persist(line: string, timestamp: string) {
  if (!fileLoggingEnabled()) return;
  try {
    const bytes = Buffer.byteLength(line + "\n");
    const target = selectFile(bytes, timestamp.slice(0, 10));
    appendFileSync(target.path, line + "\n", { encoding: "utf8", mode: 0o600 });
    target.bytes += bytes;
  } catch {
    console.error(JSON.stringify({ timestamp: new Date().toISOString(), level: "error", event: "logging.file_write_failed", errorCode: "log_file_unavailable" }));
  }
}

export function withLogContext<T>(values: Partial<Context>, operation: () => T): T {
  return context.run({ correlationId: randomUUID(), ...context.getStore(), ...values }, operation);
}

/** Explicit allowlist: payloads, prompts, headers, stack messages and credentials never enter logs. */
export function logRecord(level: Level, event: string, metadata: Record<string, unknown> = {}) {
  const safe = Object.fromEntries(Object.entries(metadata).filter(([key,value]) => fields.has(key) && ["string","number","boolean"].includes(typeof value)));
  return { timestamp: new Date().toISOString(), level, event, ...context.getStore(), ...safe };
}

export function logEvent(level: Level, event: string, metadata: Record<string, unknown> = {}) {
  if (level === "debug" && process.env.LOG_LEVEL !== "debug") return;
  const record = logRecord(level,event,metadata);
  const line = JSON.stringify(record);
  console.log(line);
  persist(line, record.timestamp);
}

export function resetFileLoggerForTests() { fileState = undefined; cleanedDate = ""; }
