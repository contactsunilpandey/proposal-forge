import { randomUUID } from "node:crypto";
import { evaluateGeneration, type GenerationObservation } from "./generation";
import { evaluateOperations, type OperationObservation } from "./operations";
import { evaluateRetrieval, type RetrievalObservation } from "./retrieval";
import { aggregateStatus, type EvaluationReport } from "./types";

export interface RagEvaluationInput {
  sourceSetId: string;
  embeddingProfileId?: string;
  rerankerId?: string;
  retrieval: RetrievalObservation[];
  generation: GenerationObservation;
  operations: OperationObservation[];
  maximumOperationP95Ms: number;
}

export function evaluateRag(input: RagEvaluationInput): EvaluationReport {
  const metrics = [
    ...evaluateRetrieval(input.retrieval),
    ...evaluateGeneration(input.generation),
    ...evaluateOperations(input.operations, input.maximumOperationP95Ms),
  ];
  return {
    schemaVersion: "rag-evaluation-v1",
    runId: randomUUID(),
    createdAt: new Date().toISOString(),
    sourceSetId: input.sourceSetId,
    embeddingProfileId: input.embeddingProfileId,
    rerankerId: input.rerankerId,
    metrics,
    status: aggregateStatus(metrics),
  };
}
