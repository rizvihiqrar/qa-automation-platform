import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMatrix, conclusion, executionFindings, InputError, parseRequirements, staticFindings } from '../src/trace.ts';
import type { Execution, RequirementsDoc } from '../src/trace.ts';
import { SCRIPTS } from '../src/scripts.ts';
import type { Script } from '../src/scripts.ts';
import { REQUIREMENTS } from './helpers.ts';

const doc = (reqs: RequirementsDoc['requirements']): RequirementsDoc => ({ system: 's', version: '1', requirements: reqs });
const step = (negative = false) => ({ text: 't', expected: 'e', negative, run: async () => ({ ok: true, actual: 'a' }) });
const script = (id: string, requirements: string[], steps = [step(true), step()]): Script => ({ id, phase: 'OQ', title: id, requirements, steps });
const kinds = (d: RequirementsDoc, s: Script[]) => staticFindings(d, s).map((f) => `${f.kind}:${f.id}`);

test('the shipped requirements and scripts have no gaps: every requirement has a script, and the high-risk ones are challenged', () => {
  assert.deepEqual(staticFindings(parseRequirements(REQUIREMENTS), SCRIPTS), []);
});

test('a requirement with no script is a gap', () => {
  assert.deepEqual(kinds(doc([{ id: 'URS-01', text: 'x', risk: 'low' }, { id: 'URS-02', text: 'y', risk: 'low' }]), [script('OQ-01', ['URS-01'])]), ['no-script:URS-02']);
});

test('a script that cites an unknown requirement, and a script id used twice, are gaps', () => {
  const d = doc([{ id: 'URS-01', text: 'x', risk: 'low' }]);
  assert.deepEqual(kinds(d, [script('OQ-01', ['URS-01', 'URS-99'])]), ['unknown-requirement:OQ-01']);
  assert.deepEqual(kinds(d, [script('OQ-01', ['URS-01']), script('OQ-01', ['URS-01'])]), ['duplicate-script:OQ-01']);
});

test('a high-risk requirement needs two steps and one refusal check; a low-risk one does not', () => {
  const high = doc([{ id: 'URS-01', text: 'x', risk: 'high' }]);
  assert.deepEqual(kinds(high, [script('OQ-01', ['URS-01'], [step(true)])]), ['high-risk-thin:URS-01']); // one step only
  assert.deepEqual(kinds(high, [script('OQ-01', ['URS-01'], [step(), step()])]), ['high-risk-thin:URS-01']); // no refusal check
  assert.deepEqual(kinds(high, [script('OQ-01', ['URS-01'], [step(true), step()])]), []);
  assert.deepEqual(kinds(high, [script('OQ-01', ['URS-01'], [step(true)]), script('OQ-02', ['URS-01'], [step()])]), []); // across two scripts
  assert.deepEqual(kinds(doc([{ id: 'URS-01', text: 'x', risk: 'low' }]), [script('OQ-01', ['URS-01'], [step()])]), []);
});

const exec = (ok: Record<string, boolean>): Execution => ({ system: 's', version: '1', started_at: 'a', finished_at: 'b', defect: null, node: 'v', api: 'x', scripts: Object.entries(ok).map(([id, good]) => ({ id, phase: 'OQ', title: id, requirements: [], ok: good, steps: [{ n: 1, text: 'do it', expected: 'works', actual: good ? 'worked' : 'broke', ok: good, negative: false }] })) });

test('the matrix says pass, fail, not run or not tested for each requirement', () => {
  const d = doc([{ id: 'URS-01', text: 'a', risk: 'low' }, { id: 'URS-02', text: 'b', risk: 'low' }, { id: 'URS-03', text: 'c', risk: 'low' }, { id: 'URS-04', text: 'd', risk: 'low' }]);
  const scripts = [script('A', ['URS-01']), script('B', ['URS-02']), script('C', ['URS-03'])];
  const rows = buildMatrix(d, scripts, exec({ A: true, B: false }));
  assert.deepEqual(rows.map((r) => r.result), ['pass', 'fail', 'not run', 'not tested']);
  assert.deepEqual(rows.map((r) => r.scripts), [['A'], ['B'], ['C'], []]);
  assert.deepEqual(buildMatrix(d, scripts).map((r) => r.result), ['not run', 'not run', 'not run', 'not tested']);
});

test('a requirement covered by two scripts passes only when both pass, and fails when one fails even if the other did not run', () => {
  const d = doc([{ id: 'URS-01', text: 'a', risk: 'low' }]);
  const scripts = [script('A', ['URS-01']), script('B', ['URS-01'])];
  assert.equal(buildMatrix(d, scripts, exec({ A: true, B: true }))[0]!.result, 'pass');
  assert.equal(buildMatrix(d, scripts, exec({ A: true, B: false }))[0]!.result, 'fail');
  assert.equal(buildMatrix(d, scripts, exec({ A: false }))[0]!.result, 'fail');
  assert.equal(buildMatrix(d, scripts, exec({ A: true }))[0]!.result, 'not run');
});

test('a failed step and a script that was not run are findings that name the step, what was expected and what happened', () => {
  const d = doc([{ id: 'URS-01', text: 'a', risk: 'low' }, { id: 'URS-02', text: 'b', risk: 'low' }]);
  const scripts = [script('A', ['URS-01']), script('B', ['URS-02'])];
  const e = exec({ A: false });
  const f = executionFindings(buildMatrix(d, scripts, e), e);
  assert.deepEqual(f.map((x) => [x.kind, x.id]), [['failed', 'A'], ['not-run', 'URS-02']]);
  assert.match(f[0]!.message, /A step 1 failed: do it\. Expected: works\. Actual: broke/);
});

test('qualified only when there are no findings at all', () => {
  assert.equal(conclusion([]), 'Qualified');
  assert.equal(conclusion([{ kind: 'no-script', id: 'URS-01', message: 'm' }]), 'Not qualified');
});

test('a requirements file is read strictly', () => {
  const ok = { system: 's', version: '1', requirements: [{ id: 'URS-01', text: 't', risk: 'high' }] };
  assert.equal(parseRequirements(ok).requirements.length, 1);
  const bad = (o: unknown) => assert.throws(() => parseRequirements(o), InputError, JSON.stringify(o));
  bad(null); bad({}); bad({ ...ok, system: '' }); bad({ ...ok, version: undefined }); bad({ ...ok, requirements: [] });
  bad({ ...ok, requirements: [{ id: 'R1', text: 't', risk: 'high' }] });
  bad({ ...ok, requirements: [{ id: 'URS-01', text: ' ', risk: 'high' }] });
  bad({ ...ok, requirements: [{ id: 'URS-01', text: 't', risk: 'severe' }] });
  bad({ ...ok, requirements: [ok.requirements[0], ok.requirements[0]] });
});

test('a script with no steps is a gap, because it would pass without proving anything', () => {
  const d = doc([{ id: 'URS-01', text: 'x', risk: 'low' }]);
  assert.deepEqual(kinds(d, [script('OQ-01', ['URS-01'], [])]), ['empty-script:OQ-01']);
});
