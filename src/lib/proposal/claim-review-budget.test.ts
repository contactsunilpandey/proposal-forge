import { afterEach, expect, it, vi } from 'vitest';
import { RunnableLambda } from '@langchain/core/runnables';
import { ChatOpenAI } from '@langchain/openai';
const invoked = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability/instrumented-structured-output', () => ({ invokeInstrumentedStructured: (...args: unknown[]) => invoked(...args) }));
import { createClaimReviewer } from './claim-review-model';

it('requires a response slot per passage and restores exact application-owned locations', async () => {
  vi.stubEnv('CLAIM_REVIEW_BUDGET_USD','1');
  let schema: any;
  const model = {maxTokens:12000,withStructuredOutput:(value:unknown)=>{schema=value;return RunnableLambda.from(async()=>({}));}} as unknown as ChatOpenAI;
  const meaning={classification:'neutral',obligationOwner:'none',actor:'narrator',subject:'heading',predicate:'introduce',modality:'none',material:false,materialTerms:[],supportedEvidenceIds:[],sourceEntailsClaim:false,proposalFidelity:'not_applicable',materiallyStrengthened:false,confidence:1,explanation:'Heading',previousClaimId:null};
  invoked.mockResolvedValue({p0:{claims:[meaning]},p1:{claims:[meaning]}});
  const reviewer=createClaimReviewer(model,'fixture','gpt-4.1-mini');
  const inputs=['scope.blocks[0].text','timeline.blocks[1].rows[5][2]'].map(location=>({passage:{location,sectionKey:'scope',text:'Heading',evidenceIds:[],requirementIds:[]},evidence:[],prior:[]}));
  const result=await reviewer.batch!(inputs) as {reviews:Array<{location:string}>};
  expect(result.reviews.map(r=>r.location)).toEqual(inputs.map(i=>i.passage.location));
  expect(schema.safeParse({p0:{claims:[meaning]}}).success).toBe(false);
  expect(schema.safeParse({p0:{claims:[meaning]},p1:{claims:[meaning]}}).success).toBe(true);
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it('blocks both batch and fallback calls before instrumentation when the operation budget is too small', async () => {
  vi.stubEnv('CLAIM_REVIEW_BUDGET_USD','0.00001');
  const model = { maxTokens: 12000, withStructuredOutput: () => RunnableLambda.from(async () => ({})) } as unknown as ChatOpenAI;
  const reviewer = createClaimReviewer(model,'fixture','gpt-4.1-mini');
  const passage = { location:'scope.content', sectionKey:'scope', text:'Overview.', evidenceIds:[], requirementIds:[] };
  expect(() => reviewer(passage,[],[])).toThrow('spending limit');
  expect(() => reviewer.batch!([{ passage, evidence:[], prior:[] }])).toThrow('spending limit');
  expect(invoked).not.toHaveBeenCalled();
  expect(reviewer.diagnostics()).toMatchObject({ stopped:true, requests:0 });
});
it('disables implicit model retries on each guarded invocation', async () => {
  vi.stubEnv('CLAIM_REVIEW_BUDGET_USD','1');
  let retries: unknown;
  const model = { maxTokens:12000, withStructuredOutput: () => RunnableLambda.from(async (_input, config) => { retries = (config as unknown as {maxRetries:number}).maxRetries; return {}; }) } as unknown as ChatOpenAI;
  invoked.mockImplementation((chain,input) => chain.invoke(input));
  const reviewer = createClaimReviewer(model,'fixture','gpt-4.1-mini');
  await reviewer({location:'scope.content',sectionKey:'scope',text:'Overview.',evidenceIds:[],requirementIds:[]},[],[]);
  expect(retries).toBe(0);
  expect(reviewer.diagnostics().requests).toBe(1);
});
it('makes only one transport attempt for a retryable provider error', async () => {
  vi.stubEnv('CLAIM_REVIEW_BUDGET_USD', '1');
  const transport = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Mock provider failure', type: 'server_error' } }), { status: 500, headers: { 'content-type': 'application/json' } }));
  const model = new ChatOpenAI({ apiKey: 'test-key-no-network', model: 'gpt-4.1-mini', maxTokens: 12000, maxRetries: 3, configuration: { fetch: transport } });
  invoked.mockImplementation((chain, input) => chain.invoke(input));
  const reviewer = createClaimReviewer(model, 'fixture', 'gpt-4.1-mini');
  await expect(reviewer({ location: 'scope.content', sectionKey: 'scope', text: 'Overview.', evidenceIds: [], requirementIds: [] }, [], [])).rejects.toThrow();
  expect(transport).toHaveBeenCalledTimes(1);
  expect(reviewer.diagnostics().requests).toBe(1);
});
it('uses context-safe batch limits for a small local model', () => {
  vi.stubEnv('AI_PROVIDER', 'lmstudio');
  vi.stubEnv('EMBEDDING_PROVIDER', 'lmstudio');
  vi.stubEnv('AI_LOCAL_ONLY', 'true');
  const model = { maxTokens:4096, withStructuredOutput: () => RunnableLambda.from(async () => ({})) } as unknown as ChatOpenAI;
  const reviewer = createClaimReviewer(model, 'fixture', 'qwen/qwen3-4b-2507');
  expect(reviewer.batchLimits).toEqual({ maximumPassages: 2, maximumPayloadCharacters: 18000 });
});
