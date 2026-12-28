import {it,expect,vi} from 'vitest';
import {completeClaimReview,type ClaimReview,type ClaimReviewer,type ClaimReviewInput} from './claim-review';
import {evaluateProposalQuality} from './quality-gate';
import type {ProposalDraft} from '@/lib/workflow/state';

it('saves completed batches and resumes from durable progress after a persistence outage',async()=>{
 const draft:ProposalDraft={scope:{title:'Scope',blocks:[{type:'bullets',items:Array.from({length:24},(_,i)=>`Overview topic ${i}.`),evidenceIds:[],requirementIds:[]}]}};
 const reviewer=vi.fn() as unknown as ClaimReviewer;
 reviewer.batch=vi.fn(async (inputs:ClaimReviewInput[])=>({reviews:inputs.map(({passage:p})=>({location:p.location,claims:[{quote:p.text,classification:'neutral',obligationOwner:'none',actor:'narrator',subject:p.text,predicate:'introduce',modality:'none',material:false,materialTerms:[],supportedEvidenceIds:[],sourceEntailsClaim:false,proposalFidelity:'not_applicable',materiallyStrengthened:false,confidence:1,explanation:'Nonmaterial overview.',previousClaimId:null}]}))}));
 let durable:ClaimReview|undefined;
 let saves=0;
 await expect(completeClaimReview(draft,[],reviewer,undefined,{onProgress:async progress=>{
  if(++saves===2) throw new Error('Simulated database outage');
  durable=progress;
 }})).rejects.toThrow('database outage');
 expect(reviewer.batch).toHaveBeenCalledTimes(2);
 expect(durable?.reviewedPassages).toBe(8);
 expect(durable?.passages).toHaveLength(8);
 const partial=evaluateProposalQuality({proposal:draft,requirements:[],evidence:[],semanticReview:durable});
 expect(partial.findings.filter(f=>f.code==='unsupported_claim')).toHaveLength(0);
 const resumed=await completeClaimReview(draft,[],reviewer,durable);
 expect(resumed).toMatchObject({status:'complete',review:{reviewedPassages:24,pendingPassages:0}});
 expect(reviewer.batch).toHaveBeenCalledTimes(4);
 expect(durable?.passages).toHaveLength(8);
});
