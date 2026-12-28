/** Role contracts are independent; adding a provider must not alter workflow policy. */
export interface EmbeddingProfile {
 id:string;version:number;provider:string;model:string;dimensions:number;
 vectorStoreId:string;distanceMetric:"cosine"|"euclidean"|"inner_product";chunkingVersion:string;
}
export interface GuardrailDecision {
 outcome:"allow"|"block"|"review";policyVersion:string;reasonCode:string;
}
export interface GuardrailAdapter {
 assess(input:{operation:"ingest"|"external_transmission"|"output";content:string;policyVersion:string}):Promise<GuardrailDecision>;
}
export interface ProviderCapabilities {
 provider:string;structuredOutput:boolean;supportsCancellation:boolean;
 maximumConcurrency:number;requestsPerMinute?:number;inputTokensPerMinute?:number;
}
/** Equal dimensions alone do not make vectors from two models compatible. */
export function sameEmbeddingSpace(left:EmbeddingProfile,right:EmbeddingProfile):boolean {
 return ["id","version","provider","model","dimensions","vectorStoreId","distanceMetric","chunkingVersion"].every(key=>left[key as keyof EmbeddingProfile]===right[key as keyof EmbeddingProfile]);
}
export async function requireGuardrailApproval(adapter:GuardrailAdapter,input:Parameters<GuardrailAdapter["assess"]>[0]):Promise<void> {
 const result=await adapter.assess(input);
 if(result.policyVersion!==input.policyVersion||result.outcome!=="allow")throw new Error("Guardrail approval required before this operation.");
}
