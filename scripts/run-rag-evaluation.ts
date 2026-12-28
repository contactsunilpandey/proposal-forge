import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { evaluateRag } from "../src/lib/evaluation/rag";

const inputSchema = z.object({
  sourceSetId: z.string().min(1),
  embeddingProfileId: z.string().optional(),
  rerankerId: z.string().optional(),
  retrieval: z.array(z.object({
    caseId: z.string(),
    relevantIds: z.array(z.string()),
    returnedIds: z.array(z.string()),
    forbiddenIds: z.array(z.string()).optional(),
  })),
  generation: z.object({
    mandatoryRequirements: z.number().int().nonnegative(),
    resolvedMandatoryRequirements: z.number().int().nonnegative(),
    evidenceReferences: z.number().int().nonnegative(),
    validEvidenceReferences: z.number().int().nonnegative(),
    unsupportedMaterialClaims: z.number().int().nonnegative(),
    commercialReconciliationErrors: z.number().int().nonnegative(),
    blockingContradictions: z.number().int().nonnegative(),
    structuredOutputValid: z.boolean(),
    humanReviewedExplanations: z.number().int().nonnegative().optional(),
    humanCorrectExplanations: z.number().int().nonnegative().optional(),
  }),
  operations: z.array(z.object({
    status: z.enum(["succeeded", "failed", "terminated"]),
    durationMs: z.number().nonnegative(),
    retryCount: z.number().int().nonnegative(),
    usageRecorded: z.boolean(),
  })),
  maximumOperationP95Ms: z.number().positive(),
});

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: npm run evaluate:rag -- <evaluation-input.json>");
  const input = inputSchema.parse(JSON.parse(await readFile(resolve(path), "utf8")));
  process.stdout.write(`${JSON.stringify(evaluateRag(input), null, 2)}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
