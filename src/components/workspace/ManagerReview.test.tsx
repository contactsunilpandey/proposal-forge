import React from 'react';
import {fireEvent,render,screen,cleanup} from '@testing-library/react';
import {it,expect,vi,afterEach} from 'vitest';
import {ManagerReview} from './ManagerReview';
import {emptyReviewDraft} from '@/lib/workflow/review-draft';

vi.mock('./AiReviewAutofill',()=>({AiReviewAutofill:()=>null}));
vi.mock('./ReviewExportButton',()=>({ReviewExportButton:()=>null}));
afterEach(cleanup);
const findings=[1,2].map(n=>({id:`QF-${n}`,issueKey:'same-issue',semanticKey:'claim',code:'unsupported_claim',severity:'blocking',message:'Supplier authority required',sectionKeys:['scope'],requirementIds:[],evidenceIds:[],fingerprint:`fp-${n}`,blockLocation:`scope.blocks[${n}].text`,offendingExcerpt:`Occurrence ${n}`}));
function Harness({coverage=false}:{coverage?:boolean}) {
 const [draft,setDraft]=React.useState<ReturnType<typeof emptyReviewDraft>>({...emptyReviewDraft(),managerTab:coverage?'coverage':'quality'});
 const workflow={proposalId:'prop-99',qualityReport:{policyVersion:'roadmap-v1.1',findings,coverage:coverage?[{requirementId:'REQ-1',statement:'Transfer purchase orders hourly through ERP interface.',resolution:'unresolved',proposalSectionKeys:[],evidenceIds:[]}]:[],summary:{},semanticReviewStatus:{status:'complete'}},proposalDraft:{scope:{title:'Architecture',content:'Transfer purchase orders hourly through the existing ERP interface.'}},qualityFindingResolutions:{},requirementSectionOverrides:{},editorialResolutions:{}};
 return <><ManagerReview workflow={workflow as never} draft={draft} onChange={setDraft} run={vi.fn(async()=>true)}/><output data-testid="draft">{JSON.stringify(draft)}</output></>;
}
it('navigates occurrences as one issue and stages each exact fingerprint with the edited replacement',()=>{
 render(<Harness/>);
 expect(screen.getByText('Item 1 of 1')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Occurrence'),{target:{value:'QF-2'}});
 expect(screen.getByText('Occurrence 2')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Decision'),{target:{value:'revise'}});
 fireEvent.change(screen.getByLabelText('Final client-facing replacement text'),{target:{value:'Exact manager replacement.'}});
 fireEvent.click(screen.getByRole('button',{name:'Stage this decision for all 2 occurrences'}));
 const draft=JSON.parse(screen.getByTestId('draft').textContent!);
 expect(draft.quality['QF-1']).toMatchObject({findingFingerprint:'fp-1',replacementText:'Exact manager replacement.'});
 expect(draft.quality['QF-2']).toMatchObject({findingFingerprint:'fp-2',replacementText:'Exact manager replacement.'});
});
it('leaves a suggested requirement mapping unresolved until the manager decides',()=>{
 render(<Harness coverage/>);
 fireEvent.click(screen.getByText('Related proposal passages (1)'));
 fireEvent.click(screen.getByRole('button',{name:'Select section for review'}));
 const draft=JSON.parse(screen.getByTestId('draft').textContent!);
 expect(draft.mappings['REQ-1']).toEqual({sectionKey:'scope',resolution:'unresolved'});
});
it('filters quality findings and exposes the readiness evidence screen',()=>{
 render(<Harness/>);
 expect(screen.getByText('1 of 1 issue groups')).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Search findings'),{target:{value:'not present'}});
 expect(screen.getByText('0 of 1 issue groups')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Release readiness'}));
 expect(screen.getByText('Release 3 evaluator readiness')).toBeTruthy();
 expect(screen.getByLabelText('Evaluator evidence JSON')).toBeTruthy();
});
it('exposes internal draft DOCX download targeting mode=draft',async()=>{
 const fetchMock=vi.fn(async(url:string)=>{
  if(String(url).includes('/api/runtime-profile')) return new Response(JSON.stringify({provider:'gemini',model:'gemini-3.5-flash',localOnly:false}),{status:200});
  return new Response(new Blob(['docx']),{status:200});
 });
 const origFetch=globalThis.fetch;
 const origCreateObjectURL=URL.createObjectURL;
 const origRevokeObjectURL=URL.revokeObjectURL;
 globalThis.fetch=fetchMock as never;
 URL.createObjectURL=vi.fn(()=>'blob:mock');
 URL.revokeObjectURL=vi.fn();
 try {
  render(<Harness/>);
  const btn=screen.getByRole('button',{name:'Download internal draft DOCX'});
  fireEvent.click(btn);
  await vi.waitFor(()=>{
   expect(fetchMock).toHaveBeenCalledWith('/api/proposal/prop-99/export?mode=draft');
  });
 } finally {
  globalThis.fetch=origFetch;
  URL.createObjectURL=origCreateObjectURL;
  URL.revokeObjectURL=origRevokeObjectURL;
 }
});
