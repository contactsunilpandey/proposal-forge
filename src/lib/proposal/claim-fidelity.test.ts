import { it, expect, vi } from 'vitest';
import { claimDecision, claimPassages, completeClaimReview, validatePassageReview, type ClaimReviewer } from './claim-review';
import { buildEvidenceContext } from './evidence';

const evidence = buildEvidenceContext([{pageContent:'Support a multi-site model with site-level segregation and corporate views.',metadata:{fileName:'rfp',docType:'client_rfp'}}]).references;
const draft = {scope:{title:'Scope', content:'Proposed multi-site architecture with site-level data segregation and consolidated corporate views.',evidence}};
const passage = claimPassages(draft)[0];
const meaning = {classification:'proposed_response',obligationOwner:'supplier',actor:'supplier',subject:'multi-site architecture',predicate:'propose',modality:'proposed',material:true,materialTerms:[],supportedEvidenceIds:[evidence[0].sourceId],sourceEntailsClaim:false,proposalFidelity:'faithful',materiallyStrengthened:false,confidence:0.99,explanation:'The RFP defines the requirement; it does not prove supplier performance.',previousClaimId:null};

it('accepts requirement fidelity independently of factual entailment, without parsing explanations',()=>{
 const review=validatePassageReview(passage,evidence,{claims:[meaning]});
 expect(claimDecision(review.claims[0],evidence).blocked).toBe(false);
 for(const fidelity of ['unsupported','unclear','strengthened']) {
  const changed=validatePassageReview(passage,evidence,{claims:[{...meaning,proposalFidelity:fidelity,sourceEntailsClaim:true}]});
  expect(claimDecision(changed.claims[0],evidence).blocked).toBe(true);
 }
});
it('does not let fidelity authorize supplier guarantees or unsupported experience',()=>{
 for(const classification of ['supplier_commitment','credibility_experience_claim','legal_contractual_commitment']) {
  const review=validatePassageReview(passage,evidence,{claims:[{...meaning,classification,proposalFidelity:'not_applicable',sourceEntailsClaim:true}]});
  expect(claimDecision(review.claims[0],evidence).blocked).toBe(true);
 }
 expect(()=>validatePassageReview(passage,evidence,{claims:[{...meaning,materiallyStrengthened:true}]})).toThrow(/contradicts/);
});
it.each([false,true])('stops immediately on budget exhaustion, including batch mode %s',async batch=>{
 let stopped=false;
 const invoke=vi.fn(async()=>{stopped=true;throw new Error('Spending limit');});
 const reviewer=invoke as ClaimReviewer;
 reviewer.isStopped=()=>stopped;
 if(batch) reviewer.batch=invoke;
 const run=await completeClaimReview(draft,evidence,reviewer);
 expect(invoke).toHaveBeenCalledTimes(1);
 expect(run).toMatchObject({status:'failed',rounds:1,review:{pendingPassages:1}});
 expect(run.review.exhaustedLocations).toBeUndefined();
 expect(run.review.failureKinds).toBeUndefined();
});
