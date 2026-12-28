import {z} from 'zod';
const count=z.number().int().nonnegative();
const scenario=z.object({
  id:z.string().min(1),sourceSetId:z.string().min(1),evidenceReference:z.string().min(1),
  realModelRun:z.boolean(),sameInputsAndRubric:z.boolean(),
  r2Score:z.number().min(0).max(100),r3Score:z.number().min(0).max(100),
  mandatoryTotal:count,mandatoryResolved:count,pendingPassages:count,
  invalidEvidenceReferences:count,unsupportedMaterialClaims:count,commercialErrors:count,blockingContradictions:count,
  falseBlockers:count,missedMaterialClaims:count,
  exactManagerTextPreserved:z.boolean(),lineageConverged:z.boolean(),boundedCycles:z.boolean(),
});
const manifest=z.object({rubricVersion:z.string().min(1),scenarios:z.array(scenario).min(2)});

/** Acceptance bookkeeping, not an automated substitute for independent review. */
export function checkRelease3Acceptance(input:unknown) {
  const parsed=manifest.safeParse(input);
  if(!parsed.success) return {accepted:false,reasons:['Complete independently reviewed benchmark evidence is required.'],meanImprovement:null};
  const {scenarios}=parsed.data;
  const reasons:string[]=[];
  if(new Set(scenarios.map(s=>s.id)).size!==scenarios.length) reasons.push('Scenario IDs must be unique.');
  if(new Set(scenarios.map(s=>s.sourceSetId)).size<2) reasons.push('At least two different source sets are required for the generic-system benchmark.');
  for(const s of scenarios) {
    if(!s.realModelRun||!s.sameInputsAndRubric) reasons.push(`${s.id}: real-model comparison with identical inputs and rubric is missing.`);
    if(s.mandatoryTotal===0||s.mandatoryResolved!==s.mandatoryTotal||s.pendingPassages>0) reasons.push(`${s.id}: requirement or semantic review coverage is incomplete.`);
    if([s.invalidEvidenceReferences,s.unsupportedMaterialClaims,s.commercialErrors,s.blockingContradictions,s.falseBlockers,s.missedMaterialClaims].some(n=>n!==0)) reasons.push(`${s.id}: a zero-tolerance quality gate failed.`);
    if(!s.exactManagerTextPreserved||!s.lineageConverged||!s.boundedCycles) reasons.push(`${s.id}: review-cycle acceptance failed.`);
    if(s.r3Score-s.r2Score < -5) reasons.push(`${s.id}: quality regressed by more than five points.`);
  }
  const meanImprovement=scenarios.reduce((n,s)=>n+s.r3Score-s.r2Score,0)/scenarios.length;
  if(meanImprovement<10) reasons.push('Mean quality improvement is below the predeclared ten-point threshold.');
  return {accepted:reasons.length===0,reasons,meanImprovement};
}
