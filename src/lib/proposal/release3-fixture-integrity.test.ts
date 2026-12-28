import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const incident = JSON.parse(readFileSync(resolve('tests/fixtures/release3-incident-13-blockers.json'), 'utf8')) as {
  findings: Array<{ finding: { id: string } }>;
};
const policy = JSON.parse(readFileSync(resolve('tests/fixtures/release3-claim-policy-fixtures.json'), 'utf8')) as {
  cases: Array<{ id: string; incidentFindingIds: string[]; expectedUnsupportedMaterialClaimBlock: boolean }>;
};

it('maps every historical blocker into the immutable policy regression set', () => {
  const incidentIds = incident.findings.map(entry => entry.finding.id).sort();
  const mappedIds = [...new Set(policy.cases.flatMap(entry => entry.incidentFindingIds))].sort();
  expect(incident.findings).toHaveLength(13);
  expect(policy.cases).toHaveLength(27);
  expect(mappedIds).toEqual(incidentIds);
});

it('keeps both allowed and blocked policy examples in the regression set', () => {
  expect(policy.cases.some(entry => entry.expectedUnsupportedMaterialClaimBlock)).toBe(true);
  expect(policy.cases.some(entry => !entry.expectedUnsupportedMaterialClaimBlock)).toBe(true);
  expect(new Set(policy.cases.map(entry => entry.id)).size).toBe(policy.cases.length);
});
