import { runtimeProfile } from "@/lib/ai/runtime-profile";
import type { ExecutionSnapshot } from "./execution-policy";
import { activeEmbeddingProfile } from "@/lib/ai/embedding-profiles";
import { configuredGuardrailPolicy } from "@/lib/ai/guardrails";
export function jobProfile():ExecutionSnapshot {
 const p=runtimeProfile();
 const embedding=activeEmbeddingProfile(p);
 return {version:1,provider:p.provider,model:p.model,evaluatorModel:p.fastModel,embeddingProfile:embedding.id,guardrailPolicy:configuredGuardrailPolicy(),executionMode:"background"};
}
