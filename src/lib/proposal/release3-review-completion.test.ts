import {describe,it,expect,vi} from 'vitest';
import {buildReviewPayload} from './review-payload';
import {suggestRequirementLocations} from './requirement-mapping';
import {groupManagerFindings} from './quality-actions';
import {completeClaimReview, type ClaimAssessment, type ClaimReviewer} from './claim-review';
import {evaluateProposalQuality, type RequirementCoverageRow} from './quality-gate';
import {applyDeterministicQualityResolutions} from './quality-resolution';
import {finalizeProposalDraft} from './proposal-quality';
import {introducesRisk} from './claim-convergence';
import {errorCategory} from '../observability/error-category';
import type {ProposalDraft} from '@/lib/workflow/state';

const assessment=(quote:string):ClaimAssessment=>({quote,classification:'supplier_commitment',obligationOwner:'supplier',actor:'supplier',subject:'availability',predicate:'guarantee',modality:'guaranteed',material:true,materialTerms:['99.99%'],supportedEvidenceIds:[],sourceEntailsClaim:false,proposalFidelity:'not_applicable',materiallyStrengthened:false,confidence:1,explanation:'No supplier authority.',previousClaimId:null});

describe('Release 3 manager cycles',()=>{
 it('groups repeated issues but retains each exact edit location and rejects a stale group decision',async()=>{
  const proposal:ProposalDraft={scope:{title:'Scope',blocks:[{type:'bullets',items:['We guarantee 99.99% availability.','We guarantee 99.99% availability.'],evidenceIds:[],requirementIds:[]}]}};
  const review=await completeClaimReview(proposal,[],async p=>({claims:[assessment(p.text)]}));
  const report=evaluateProposalQuality({proposal,requirements:[],evidence:[],semanticReview:review.review});
  expect(report.findings.filter(f=>f.code==='unsupported_claim')).toHaveLength(2);
  const groups=groupManagerFindings(report);
  expect(groups).toHaveLength(1);expect(groups[0].findings).toHaveLength(2);
  const decisions=Object.fromEntries(groups[0].findings.map(f=>[f.id,{action:'revise' as const,note:'Final manager wording.',findingFingerprint:f.fingerprint}]));
  const replaced=applyDeterministicQualityResolutions(proposal,report,decisions);
  expect(replaced.scope.blocks?.[0]).toMatchObject({items:['Final manager wording.','Final manager wording.']});
  expect(()=>applyDeterministicQualityResolutions(replaced,report,decisions)).toThrow(/changed/);
 });
 it('preserves exact manager replacements through final preparation, revalidation, and an unchanged second review',async()=>{
  const proposal:ProposalDraft={scope:{title:'Scope',blocks:[{type:'paragraph',text:'We guarantee 99.99% availability.',evidenceIds:[],requirementIds:[]}]}};
  const initial=await completeClaimReview(proposal,[],async p=>({claims:[assessment(p.text)]}));
  const before=evaluateProposalQuality({proposal,requirements:[],evidence:[],semanticReview:initial.review});
  const finding=before.findings.find(f=>f.code==='unsupported_claim')!;
  const finalText='Executive overview: delivery approach.';
  const changed=applyDeterministicQualityResolutions(proposal,before,{[finding.id]:{action:'revise',note:finalText,findingFingerprint:finding.fingerprint}});
  const prepared=finalizeProposalDraft(changed);
  const reviewer=vi.fn(async p=>({claims:[{...assessment(p.text),classification:'neutral' as const,material:false,obligationOwner:'none' as const}]})) as ClaimReviewer;
  const afterRun=await completeClaimReview(prepared,[],reviewer,initial.review);
  const after=evaluateProposalQuality({proposal:prepared,requirements:[],evidence:[],semanticReview:afterRun.review});
  expect(introducesRisk(before,after)).toBe(false);
  expect(after.blocking).toBe(false);
  expect(prepared.scope.blocks?.[0]).toMatchObject({text:finalText});
  await completeClaimReview(prepared,[],reviewer,afterRun.review);
  expect(reviewer).toHaveBeenCalledTimes(1);
 });
});

it('pools repeated context without losing row conditions or changing source text',()=>{
 const context='Header: target and exceptions. '.repeat(50)+'Excludes planned maintenance.';
 const inputs=[0,1,2,3].map(i=>({passage:{location:`scope.rows[0][${i}]`,sectionKey:'scope',text:`Cell ${i}`,context,evidenceIds:[],requirementIds:[]},evidence:[],prior:[]}));
 const payload=buildReviewPayload(inputs);
 expect(Object.values(payload.contexts)).toEqual([context]);
 for(const p of payload.passages) expect(payload.contexts['contextId' in p ? p.contextId : '']).toBe(context);
 expect(JSON.stringify(payload).length).toBeLessThan(JSON.stringify(inputs).length/2);
});

it('suggests actual proposal prose without treating source metadata as a response or changing coverage',()=>{
 const row:RequirementCoverageRow={requirementId:'REQ-1',classification:'mandatory',statement:'Transfer purchase orders hourly through the ERP interface.',resolution:'unresolved',proposalSectionKeys:[],evidenceIds:[],evidenceStatus:'none'};
 const proposal:ProposalDraft={architecture:{title:'Architecture',content:'Transfer purchase orders hourly through the existing ERP interface.'},unrelated:{title:'Unrelated',content:'A general overview.',evidence:[{sourceText:row.statement} as never]}};
 const found=suggestRequirementLocations(row,proposal);
 expect(found.map(f=>f.sectionKey)).toEqual(['architecture']);
 expect(row.resolution).toBe('unresolved');
});

it('records safe failure categories without provider messages',()=>{
 expect(errorCategory({status:429,message:'Secret proposal text'})).toBe('rate_limit');
 expect(errorCategory({name:'OutputParserException',message:'Secret output'})).toBe('invalid_output');
 expect(errorCategory({code:'ECONNRESET'})).toBe('connection');
 expect(errorCategory({name:'OutputParserException',message:'Could not parse response content as the length limit was reached'})).toBe('output_limit');
 expect(errorCategory({name:'Secret customer',message:'Secret'})).toBe('unclassified_error');
});
