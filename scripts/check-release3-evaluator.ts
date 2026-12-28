import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assessRelease3EvaluatorReadiness, type Release3EvaluatorEvidence } from '../src/lib/proposal/evaluator-readiness';

const inputPath = process.argv[2];
if (!inputPath) throw new Error('Usage: npm run check:release3-evaluator -- <evidence.json>');

const evidence = JSON.parse(readFileSync(resolve(inputPath), 'utf8')) as Release3EvaluatorEvidence;
const result = assessRelease3EvaluatorReadiness(evidence);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (!result.ready) process.exitCode = 1;
