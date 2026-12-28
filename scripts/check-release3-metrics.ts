import { readFileSync } from "node:fs";
import { measureEvaluator, type ValidatedEvaluatorExample } from "../src/lib/proposal/evaluator-metrics";

const path = process.argv[2];
if (!path) {
  console.error("Usage: npx tsx scripts/check-release3-metrics.ts <path-to-labels.json>");
  process.exitCode = 1;
} else {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as ValidatedEvaluatorExample[];
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error("Labels file must be a non-empty JSON array of ValidatedEvaluatorExample.");
    }
    const summary = measureEvaluator(raw);
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not evaluate labels file.");
    process.exitCode = 1;
  }
}
