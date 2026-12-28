import { describe, it, expect } from 'vitest';
import type { ProposalDraft } from '@/lib/workflow/state';
import { evaluateEditorialQuality } from './editorial-review';
import { applyEditorialDecision, assertClientFacingReplacement, suggestedEditorialPatches, type EditorialDecision } from './editorial-resolution';
const p = (text: string) => ({ type: 'paragraph' as const, text, evidenceIds: ['E1'], requirementIds: ['REQ-1'] });
const repeated = 'The proposed integration service exchanges validated operational records with the client system through governed interfaces and monitored processing.';
function setup(draft: ProposalDraft, code = 'generic_language') {
  const report = evaluateEditorialQuality(draft);
  const finding = report.findings.find(f => f.code === code)!;
  const run = (decision: Partial<EditorialDecision> = {}, extra = {}) => applyEditorialDecision({ draft, report, findingId: finding.id, decision: { action: 'apply', fingerprint: finding.fingerprint!, ...decision }, ...extra });
  return { report, finding, run };
}
describe('targeted editorial decisions', () => {
  it('does not auto-fix repetition with a potentially unsafe cross-reference', () => {
    const draft = { a: { title: 'A', blocks: [p(repeated), p(repeated)] }, b: { title: 'B', blocks: [p(repeated), p(repeated)] } };
    const { report, finding, run } = setup(draft, 'repetition');
    expect(report.findings.filter(f => f.code === 'repetition')).toHaveLength(1);
    expect(finding.blockLocations).toHaveLength(4);
    expect(suggestedEditorialPatches(draft, finding)).toEqual([]);
    expect(() => run()).toThrow(/No safe suggested edit/);
  });
  it('changes only the affected text and preserves metadata, other blocks, and commercials', () => {
    const draft = { a: { title: 'A', summary: 'Approved summary', evidence: [], blocks: [p('Our world-class integration uses the agreed interface.'), p('Approved detail remains here.')] }, pricing: { title: 'Pricing', blocks: [p('Price 100; contingency percentage 0.15')] } };
    const { run } = setup(draft);
    const result = run();
    expect(result.proposalDraft.a.blocks![0]).toEqual(p('Our integration uses the agreed interface.'));
    expect(result.proposalDraft.a.blocks![1]).toBe(draft.a.blocks[1]);
    expect(result.proposalDraft.pricing).toBe(draft.pricing);
    expect(result.proposalDraft.a.evidence).toBe(draft.a.evidence);
    expect(result.editorialReview).toEqual(evaluateEditorialQuality(result.proposalDraft));
  });
  it('accepts without changing content or spending cycles; acceptance expires on changed content', () => {
    const draft = { a: { title: 'A', blocks: [p('Our world-class integration uses the agreed interface.')] } };
    const { run, finding } = setup(draft);
    const result = run({ action: 'accept' });
    expect(result.proposalDraft).toBe(draft);
    expect(result.editorialCycle).toBeUndefined();
    expect(result.editorialResolutions[finding.id].action).toBe('accept');
    expect(() => run({ fingerprint: 'old' })).toThrow(/changed/);
    const changed = setup({ a: { title: 'A', blocks: [p('Our world-class integration uses another agreed interface.')] } });
    expect(changed.finding.fingerprint).not.toBe(finding.fingerprint);
  });
  it('reopens an accepted finding without changing proposal content or spending a cycle', () => {
    const draft = { a: { title: 'A', blocks: [p('Our world-class integration uses the agreed interface.')] } };
    const { run, finding } = setup(draft);
    const accepted = run({ action: 'accept' });
    const reopened = run({ action: 'reopen' }, { resolutions: accepted.editorialResolutions });
    expect(reopened.proposalDraft).toBe(draft);
    expect(reopened.editorialResolutions[finding.id]).toMatchObject({ action: 'reopen', previousAction: 'accept' });
    expect(reopened.editorialCycle).toBeUndefined();
  });
  it('rejects reviewer commands as replacement proposal text', () => {
    expect(() => assertClientFacingReplacement('Keep the client requirement and remove duplicated wording.')).toThrow(/instruction to the editor/);
    expect(() => assertClientFacingReplacement('The proposed integration uses the client-approved interface.')).not.toThrow();
    expect(() => assertClientFacingReplacement('{"type":"risks","items":[]}')).toThrow(/structured JSON/);
  });
  it('rejects out-of-scope, stale, empty, and commercial edits atomically', () => {
    const draft = { a: { title: 'A', blocks: [p('Our world-class integration.')] }, b: { title: 'B', blocks: [p('Approved content.')] } };
    const { run } = setup(draft);
    for (const patch of [{ location: 'b.blocks[0]', before: 'Approved content.', after: 'Changed' }, { location: 'a.blocks[0]', before: 'old', after: 'Changed' }, { location: 'a.blocks[0]', before: 'Our world-class integration.', after: '' }]) expect(() => run({ action: 'manual', patches: [patch] })).toThrow();
    expect(draft.a.blocks[0].text).toBe('Our world-class integration.');
    const commercial = setup({ pricing: { title: 'Pricing', blocks: [p('Our world-class pricing.')] } });
    expect(() => commercial.run()).toThrow(/safe/);
  });
  it('bounds suggested corrections but permits explicit manual correction and acceptance', () => {
    const { run } = setup({ a: { title: 'A', blocks: [p('Our world-class integration.')] } });
    const extra = { cycle: { completed: 1, maximum: 1, limitReached: true } };
    expect(() => run({}, extra)).toThrow(/limit/);
    expect(run({ action: 'accept' }, extra).editorialCycle).toEqual(extra.cycle);
    expect(run({ action: 'manual', patches: [{ location: 'a.blocks[0]', before: 'Our world-class integration.', after: 'Our integration.' }] }, extra).editorialReview.findings).toHaveLength(0);
  });
  it('retains unrelated warnings and catches new conflicts with an untouched section', () => {
    const draft = { summary: { title: 'Summary', blocks: [p('Our world-class delivery duration is 26 weeks.')] }, deliveryPlan: { title: 'Plan', blocks: [p('Implementation duration is 26 weeks.')] }, other: { title: 'Other', blocks: [p('A seamless handover.')] } };
    const { run } = setup(draft);
    const result = run({ action: 'manual', patches: [{ location: 'summary.blocks[0]', before: draft.summary.blocks[0].text, after: 'Our delivery duration is 32 weeks.' }] });
    expect(result.editorialReview.blocking).toBe(true);
    expect(result.editorialReview).toEqual(evaluateEditorialQuality(result.proposalDraft));
  });
  it('requires correction of blocking conflicts and permits coordinated passage edits', () => {
    const draft = { summary: { title: 'Summary', blocks: [p('Delivery duration is 26 weeks.')] }, deliveryPlan: { title: 'Plan', blocks: [p('Implementation duration is 32 weeks.')] } };
    const { run, finding } = setup(draft, 'cross_section_conflict');
    expect(() => run({ action: 'accept' })).toThrow(/corrected/);
    expect(suggestedEditorialPatches(draft, finding)).toEqual([]);
    const result = run({ action: 'manual', patches: [{ location: 'summary.blocks[0]', before: draft.summary.blocks[0].text, after: 'Delivery duration is 28 weeks.' }, { location: 'deliveryPlan.blocks[0]', before: draft.deliveryPlan.blocks[0].text, after: 'Implementation duration is 28 weeks.' }] });
    expect(result.editorialReview.blocking).toBe(false);
  });
});
