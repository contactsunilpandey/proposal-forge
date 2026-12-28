import {it,expect} from 'vitest';
import {checkRelease3Acceptance} from './release3-acceptance';
const scenario={id:'one',sourceSetId:'one',evidenceReference:'reviewed-fixture',realModelRun:true,sameInputsAndRubric:true,r2Score:65,r3Score:80,mandatoryTotal:5,mandatoryResolved:5,pendingPassages:0,invalidEvidenceReferences:0,unsupportedMaterialClaims:0,commercialErrors:0,blockingContradictions:0,falseBlockers:0,missedMaterialClaims:0,exactManagerTextPreserved:true,lineageConverged:true,boundedCycles:true};
it('does not substitute missing, mocked or single-source evidence for acceptance',()=>{
 expect(checkRelease3Acceptance({}).accepted).toBe(false);
 for(const patch of [{realModelRun:false},{sourceSetId:'one'},{falseBlockers:1},{pendingPassages:1},{exactManagerTextPreserved:false},{r3Score:50}]) expect(checkRelease3Acceptance({rubricVersion:'test',scenarios:[scenario,{...scenario,id:'two',sourceSetId:'two',...patch}]}).accepted).toBe(false);
});
it('checks predeclared quality and safety targets on submitted independent evidence',()=>{
 expect(checkRelease3Acceptance({rubricVersion:'test',scenarios:[scenario,{...scenario,id:'two',sourceSetId:'two'}]})).toMatchObject({accepted:true,meanImprovement:15});
});
