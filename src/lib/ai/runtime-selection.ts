import fs from "node:fs";
import path from "node:path";

export type RuntimeSelection = "configured" | "openai" | "openai-full" | "gemini" | "gemini-full";
const VALID_SELECTIONS: readonly RuntimeSelection[] = ["configured", "openai", "openai-full", "gemini", "gemini-full"];
const selectionFile = () => path.join(process.cwd(), ".runtime", "ai-profile.json");

function readSelection(): RuntimeSelection {
  if (process.env.NODE_ENV === "test") return "configured";
  try {
    const value = JSON.parse(fs.readFileSync(selectionFile(), "utf8"));
    return VALID_SELECTIONS.includes(value.selection) ? value.selection : "configured";
  } catch { return "configured"; }
}

const bootSelection = readSelection();
export function runtimeSelection(): RuntimeSelection { return bootSelection; }
export function pendingRuntimeSelection(): RuntimeSelection { return readSelection(); }
export function runtimeVectorDatabaseUrl(): string {
  if (bootSelection === "openai-full") return process.env.OPENAI_VECTOR_DATABASE_URL || "";
  if (bootSelection === "gemini-full") return process.env.GEMINI_VECTOR_DATABASE_URL || "";
  return process.env.DATABASE_URL || "";
}

export function saveRuntimeSelection(selection: RuntimeSelection) {
  const file = selectionFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ selection, changedAt: new Date().toISOString() }, null, 2));
  fs.renameSync(temporary, file);
}
