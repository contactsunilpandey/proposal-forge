import type { ProposalDraft } from '@/lib/workflow/state';
import type { RequirementCoverageRow } from './quality-gate';

export interface MappingCandidate { sectionKey: string; location: string; text: string; matchedTerms: string[] }
const ignored = new Set(['the','and','with','from','that','this','shall','must','should','will','client','supplier','requirement','requirements','support','system','solution','provide','including']);
const words=(text:string)=>new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]).filter(w=>w.length>2&&!ignored.has(w)));

/** Search suggestions only. Never changes coverage or infers satisfaction. */
export function suggestRequirementLocations(row: RequirementCoverageRow, proposal: ProposalDraft): MappingCandidate[] {
  const terms=words(row.statement);
  const candidates: MappingCandidate[]=[];
  const excluded=new Set(['evidence','evidenceIds','requirementIds','sourceText','excerpt','id','status','category','type','authoritativeText']);
  for(const [sectionKey,section] of Object.entries(proposal)) {
    const visit=(value:unknown,location:string)=>{
      if(typeof value==='string'&&value.length>30) {
        const matchedTerms=[...words(value)].filter(w=>terms.has(w));
        if(matchedTerms.length>=Math.min(3,Math.max(2,terms.size))) candidates.push({sectionKey,location,text:value,matchedTerms});
      } else if(Array.isArray(value)) value.forEach((v,i)=>visit(v,`${location}[${i}]`));
      else if(value&&typeof value==='object') for(const [k,v] of Object.entries(value)) if(!excluded.has(k)) visit(v,`${location}.${k}`);
    };
    if(section.blocks?.length) section.blocks.forEach((b,i)=>{if(b.type!=='commercial') visit(b,`${sectionKey}.blocks[${i}]`);});
    else if(section.content) visit(section.content,`${sectionKey}.content`);
  }
  return candidates.sort((a,b)=>b.matchedTerms.length-a.matchedTerms.length||a.location.localeCompare(b.location)).slice(0,5);
}
