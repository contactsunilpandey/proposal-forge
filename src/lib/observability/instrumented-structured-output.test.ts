import { expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
vi.mock('./repository', () => ({ recordUsageEvent: vi.fn(async () => {}) }));
import { invokeInstrumentedStructured } from './instrumented-structured-output';
import { createReviewBudget } from '../proposal/review-budget';
import {recordUsageEvent} from './repository';
it('settles a reservation from the actual structured invocation usage metadata', async () => {
  const budget = createReviewBudget('gpt-4.1-mini',12000,1);
  const settle = budget.reserve('payload');
  const chain = RunnableLambda.from(async (_input: Record<string, unknown>) => ({ raw: new AIMessage({content:'', usage_metadata:{input_tokens:100,output_tokens:20,total_tokens:120}}), parsed:{ok:true} }));
  expect(await invokeInstrumentedStructured(chain,{}, {workflowId:'test',node:'test',model:'gpt-4.1-mini'},settle)).toEqual({ok:true});
  expect(budget.snapshot()).toMatchObject({settledRequests:1,unsettledRequests:0});
  expect(budget.snapshot().reservedUsd).toBeCloseTo(0.000072);
});
it('settles known usage and records a single parsing failure when structured output is missing',async()=>{
 vi.mocked(recordUsageEvent).mockClear();
 const settle=vi.fn();
 const chain=RunnableLambda.from(async(_input:Record<string,unknown>)=>({raw:new AIMessage({content:'private output',usage_metadata:{input_tokens:100,output_tokens:10,total_tokens:110}}),parsed:null}));
 await expect(invokeInstrumentedStructured(chain,{}, {workflowId:'test',node:'test',model:'gpt-4.1-mini'},settle)).rejects.toMatchObject({name:'OutputParserException'});
 expect(settle).toHaveBeenCalledTimes(1);
 expect(recordUsageEvent).toHaveBeenCalledTimes(1);
 expect(recordUsageEvent).toHaveBeenCalledWith(expect.objectContaining({status:'failed',errorCode:'invalid_output',usage:expect.objectContaining({output_tokens:10})}));
 expect(JSON.stringify(vi.mocked(recordUsageEvent).mock.calls)).not.toContain('private output');
});
it('records safe provider rejection metadata without storing private error text', async () => {
 vi.mocked(recordUsageEvent).mockClear();
 const error = Object.assign(new Error('private proposal text'), { status: 400, code: 'invalid_json_schema', param: 'response_format.json_schema' });
 const chain = RunnableLambda.from(async (_input: Record<string, unknown>) => { throw error; });
 await expect(invokeInstrumentedStructured(chain, {}, {workflowId:'test',node:'claimReviewBatch',model:'gpt-4.1-mini'})).rejects.toBe(error);
 expect(recordUsageEvent).toHaveBeenCalledWith(expect.objectContaining({status:'failed',errorCode:'request_rejected:400:invalid_json_schema:response_format.json_schema'}));
 expect(JSON.stringify(vi.mocked(recordUsageEvent).mock.calls)).not.toContain('private proposal text');
});
