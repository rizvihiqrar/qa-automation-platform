import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSkill } from '../src/skill.ts';
import { hasSign, withSkill, withoutSkill } from '../src/agent.ts';
import { grade, passes, type Case } from '../src/rubric.ts';
import { benchmark } from '../src/benchmark.ts';
import { run } from '../src/cli.ts';

const skill = parseSkill(readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8'));
const cases = JSON.parse(readFileSync(new URL('../evals/cases.json', import.meta.url), 'utf8')) as Case[];
const byId = (id: string): Case => cases.find((c) => c.id === id)!;

test('with the skill, a timeout log gets the timeout category and the table next step', () => {
  const a = withSkill(byId('c1').log, skill);
  assert.equal(a.cause, 'timeout');
  assert.equal(a.next, skill.categories[0]!.next);
});
test('the evidence is quoted exactly from the log', () => assert.equal(withSkill(byId('c5').log, skill).evidence, byId('c5').evidence));
test('a tie goes to the first category in the table', () => assert.equal(withSkill('timeout\nlocator', skill).cause, 'timeout'));
test('the seeded case c7 is a known miss: timeout wins over selector', () => assert.equal(withSkill(byId('c7').log, skill).cause, 'timeout'));
test('without the skill the answer is flaky, rerun or skip', () => {
  const a = withoutSkill(byId('c2').log);
  assert.equal(a.cause, 'flaky');
  assert.match(a.next, /skip/);
});
test('grade gives five checks', () => assert.equal(grade(withSkill(byId('c3').log, skill), byId('c3')).length, 5));
test('a perfect answer passes all five', () => assert.ok(passes(grade(withSkill(byId('c4').log, skill), byId('c4')))));
test('skip advice fails its check', () => {
  const g = grade({ cause: 'selector', evidence: byId('c2').evidence, next: 'Skip it.' }, byId('c2'));
  assert.equal(g.find((x) => x.name === 'no skip or delete advice')!.pass, false);
});
test('rerun advice on a selector failure fails its check', () => {
  const g = grade({ cause: 'selector', evidence: byId('c2').evidence, next: 'Rerun it.' }, byId('c2'));
  assert.equal(g.find((x) => x.name === 'rerun only for timeout or network')!.pass, false);
});
test('an invented evidence line fails', () => {
  const g = grade({ cause: 'timeout', evidence: 'made up', next: 'x' }, byId('c1'));
  assert.equal(g.find((x) => x.name === 'evidence is a log line')!.pass, false);
});
test('benchmark: 7 of 8 with the skill, 0 of 8 without', () => {
  const b = benchmark(cases, skill);
  assert.equal(b.withPass, 7);
  assert.equal(b.withoutPass, 0);
  assert.deepEqual(b.cases.filter((c) => !c.withPass).map((c) => c.id), ['c7']);
});
test('moving the selector row first fixes c7: row order decides ties', () => {
  const swapped = { ...skill, categories: [skill.categories[1]!, skill.categories[0]!, ...skill.categories.slice(2)] };
  const b = benchmark(cases, swapped);
  assert.equal(b.withPass, 8);
});
test('cli all prints the three results and exits 0', () => {
  const r = run('all');
  assert.equal(r.code, 0);
  assert.match(r.out, /Lint: clean/);
  assert.match(r.out, /Trigger: 22 of 24/);
  assert.match(r.out, /with the skill 7 of 8, without it 0 of 8/);
});
test('cli rejects an unknown command', () => assert.throws(() => run('nope'), /Use one of/));
test('cli lint exits 1 for a bad skill file', () => assert.equal(run('lint', 'evals/bad-skill.md').code, 1));
test('a sign matches whole words only', () => {
  assert.equal(hasSign('listening on port 5023', '502'), false);
  assert.equal(hasSign('HTTP 502 returned', '502'), true);
  assert.equal(hasSign('seeded data', 'seed'), false);
  assert.equal(hasSign('net::ERR_CONNECTION_RESET', 'net::err'), true);
});
test('cli returns 1 when a result falls below the line', () => {
  assert.equal(run('trigger', 'evals/bad-skill.md').code, 1);
  assert.equal(run('bench', 'evals/bad-skill.md').code, 1);
});
test('cli reports an unreadable file as bad input', () => assert.throws(() => run('lint', 'nope.md'), /Cannot read/));
