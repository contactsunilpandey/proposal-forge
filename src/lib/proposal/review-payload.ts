import type { ClaimReviewInput } from './claim-review';
import { claimUnits } from './claim-units';

/** Lossless context interning: no source rows or conditions are discarded. */
export function buildReviewPayload(inputs: ClaimReviewInput[]) {
  const contexts: Record<string, string> = {};
  const contextIds = new Map<string, string>();
  const passages = inputs.map(({passage}, index) => {
    const {context, ...fields} = passage;
    const units = claimUnits(passage.text);
    const atomicHints = units.length > 1 ? { claimUnits: units } : {};
    if (!context) return {slot:`p${index}`, ...fields, ...atomicHints};
    let contextId = contextIds.get(context);
    if (!contextId) { contextId=`c${contextIds.size}`; contextIds.set(context,contextId); contexts[contextId]=context; }
    return {slot:`p${index}`, ...fields, ...atomicHints, contextId};
  });
  const evidence = [...new Map(inputs.flatMap(i=>i.evidence).map(e=>[e.sourceId,e])).values()].map(e=>{
    // The excerpt duplicates the start of sourceText; retain every other field,
    // including authority, versions and precise source locations.
    if (!e.sourceText || !e.excerpt || !e.sourceText.startsWith(e.excerpt)) return e;
    const {excerpt: _excerpt,...full}=e;
    return full;
  });
  const prior=[...new Map(inputs.flatMap(i=>i.prior).map(c=>[c.id,c])).values()].map(c=>({id:c.id,actor:c.actor,subject:c.subject,predicate:c.predicate,classification:c.classification,obligationOwner:c.obligationOwner,materialTerms:c.materialTerms}));
  return {passages,contexts,evidence,prior};
}
