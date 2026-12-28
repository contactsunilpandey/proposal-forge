import { describe, expect, it } from 'vitest';
import { StateGraph, MemorySaver, START, END } from '@langchain/langgraph';
import { WorkflowStateAnnotation } from './state';
import { evaluateEditorialQuality } from '@/lib/proposal/editorial-review';
import { applyEditorialDecision } from '@/lib/proposal/editorial-resolution';

describe('editorial checkpoint recovery', () => {
  it('recovers old checkpoints, saves a separate decision, and remains interrupted at Manager Review', async () => {
    const saver = new MemorySaver();
    const build = () => new StateGraph(WorkflowStateAnnotation)
      .addNode('aiReviewNode', () => ({}))
      .addNode('managerReviewGateNode', () => ({}))
      .addEdge(START, 'aiReviewNode').addEdge('aiReviewNode', 'managerReviewGateNode').addEdge('managerReviewGateNode', END)
      .compile({ checkpointer: saver, interruptBefore: ['managerReviewGateNode'] });
    const graph = build();
    const config = { configurable: { thread_id: 'editorial-fixture' } };
    const draft = { summary: { title: 'Summary', blocks: [{ type: 'paragraph' as const, text: 'Our world-class approach.', evidenceIds: [], requirementIds: [] }] } };
    await graph.invoke({ proposalDraft: draft, qualityFindingResolutions: { existing: { action: 'acknowledge_warning', note: 'keep' } }, requirementSectionOverrides: {}, managerFeedback: { other: 'Approved instruction' } }, config);
    const old = await graph.getState(config);
    expect(old.values.editorialResolutions).toBeUndefined();
    const report = evaluateEditorialQuality(old.values.proposalDraft);
    const finding = report.findings[0];
    const update = applyEditorialDecision({ draft: old.values.proposalDraft, report, findingId: finding.id, decision: { action: 'accept', fingerprint: finding.fingerprint! } });
    await graph.updateState(config, update, 'aiReviewNode');
    const restored = await build().getState(config);
    expect(restored.next).toEqual(['managerReviewGateNode']);
    expect(restored.values.editorialResolutions[finding.id].action).toBe('accept');
    expect(restored.values.qualityFindingResolutions).toEqual(old.values.qualityFindingResolutions);
    expect(restored.values.managerFeedback).toEqual(old.values.managerFeedback);
    expect(restored.values.proposalDraft).toEqual(draft);
  });
});
