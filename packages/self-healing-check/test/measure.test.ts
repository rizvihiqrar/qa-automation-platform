import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attr, flatten } from '../src/dom.ts';
import { measure, outcomeOf, summarize } from '../src/measure.ts';
import { BASELINE, VARIANTS } from '../src/pages.ts';
import { locate } from '../src/locate.ts';
import { renderMarkdown } from '../src/report.ts';
import { STRATEGIES } from '../src/measure.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

// The whole answer, written out: every change, and what each strategy does with it.
const EXPECTED: Record<string, [string, string, string]> = {
  d01: ['missed', 'healed', 'healed'], d02: ['healed', 'healed', 'healed'], d03: ['healed', 'healed', 'healed'], d04: ['healed', 'healed', 'healed'],
  d05: ['missed', 'healed', 'healed'], d06: ['missed', 'healed', 'healed'], d07: ['missed', 'healed', 'healed'], d08: ['missed', 'healed', 'healed'],
  d09: ['missed', 'healed', 'healed'], d10: ['missed', 'healed', 'healed'], d11: ['missed', 'healed', 'healed'], d12: ['missed', 'healed', 'healed'],
  d13: ['missed', 'healed', 'missed'],
  f01: ['caught', 'false heal', 'caught'], f02: ['caught', 'false heal', 'caught'], f03: ['caught', 'false heal', 'caught'], f04: ['caught', 'false heal', 'caught'],
  f05: ['caught', 'false heal', 'caught'], f06: ['caught', 'false heal', 'caught'], f07: ['caught', 'false heal', 'caught'], f08: ['caught', 'false heal', 'false heal'],
};

test('every change gives the expected result for every strategy', () => {
  const cells = measure();
  assert.equal(cells.length, VARIANTS.length * 3);
  for (const v of VARIANTS) {
    const got = STRATEGIES.map((s) => cells.find((c) => c.variant === v.id && c.strategy === s)!.outcome);
    assert.deepEqual(got, EXPECTED[v.id], v.id);
  }
  assert.deepEqual(Object.keys(EXPECTED), VARIANTS.map((v) => v.id));
});

test('the totals: strict heals 3 of 13, naive heals 13 but heals over all 8 defects, guarded heals 12 and heals over 1', () => {
  const [strict, naive, guarded] = summarize(measure());
  assert.deepEqual([strict!.healed, strict!.missed, strict!.caught, strict!.falseHeals], [3, 10, 8, 0]);
  assert.deepEqual([naive!.healed, naive!.missed, naive!.caught, naive!.falseHeals], [13, 0, 0, 8]);
  assert.deepEqual([guarded!.healed, guarded!.missed, guarded!.caught, guarded!.falseHeals], [12, 1, 7, 1]);
  assert.deepEqual([naive!.drift, naive!.defects, naive!.wrong], [13, 8, 0]);
});

test('the answer key is sound: each harmless change still has exactly one usable Pay button, and the page before the change is found by its id', () => {
  for (const v of VARIANTS.filter((x) => x.kind === 'drift')) {
    const keyed = flatten(v.build()).filter((e) => attr(e.node, 'data-truth') === 'pay');
    assert.equal(keyed.length, 1, v.id);
    assert.equal(attr(keyed[0]!.node, 'hidden') + attr(keyed[0]!.node, 'disabled'), '', v.id);
  }
  for (const s of STRATEGIES) assert.equal(attr(locate(BASELINE, s).node!, 'data-truth'), 'pay');
});

test('a defect page has no single usable button labelled Pay, except the one a locator cannot see (f08)', () => {
  for (const v of VARIANTS.filter((x) => x.kind === 'defect' && x.id !== 'f08')) {
    const usablePay = flatten(v.build()).filter((e) => (e.node.text ?? '') === 'Pay' && e.node.attrs?.hidden === undefined && e.node.attrs?.disabled === undefined);
    assert.notEqual(usablePay.length, 1, v.id);
  }
});

test('a change keeps the recorded id only where it should: d02, d03 and d04 (so only strict finds them by id); every defect renames it, so the locator has to decide', () => {
  const keep = VARIANTS.filter((v) => flatten(v.build()).some((e) => attr(e.node, 'id') === 'pay')).map((v) => v.id);
  assert.deepEqual(keep, ['d02', 'd03', 'd04']);
});

test('a variant never changes the shared baseline page', () => {
  const before = JSON.stringify(BASELINE);
  for (const v of VARIANTS) v.build();
  assert.equal(JSON.stringify(BASELINE), before);
});

test('outcomeOf names each of the five results', () => {
  const drift = VARIANTS.find((v) => v.id === 'd01')!;
  const defect = VARIANTS.find((v) => v.id === 'f01')!;
  const pay = flatten(BASELINE).find((e) => attr(e.node, 'data-truth') === 'pay')!.node;
  const other = flatten(BASELINE).find((e) => e.node.attrs?.id === 'save')!.node;
  assert.equal(outcomeOf(drift, { node: pay, how: 'healed' }), 'healed');
  assert.equal(outcomeOf(drift, { node: other, how: 'healed' }), 'wrong');
  assert.equal(outcomeOf(drift, { node: null, how: 'not found' }), 'missed');
  assert.equal(outcomeOf(defect, { node: null, how: 'not found' }), 'caught');
  assert.equal(outcomeOf(defect, { node: other, how: 'healed' }), 'false heal');
});

test('the report lists every change and every strategy, with the totals first', () => {
  const md = renderMarkdown(measure(), summarize(measure()), VARIANTS, STRATEGIES);
  assert.ok(md.indexOf('| guarded | 12 of 13 |') < md.indexOf('| d01 |'));
  assert.equal(md.split('\n').filter((l) => /^\| [df]\d\d /.test(l)).length, 21);
});

test('the command line prints the report, writes two files, and refuses a bad option with exit code 2', () => {
  const out = mkdtempSync(join(tmpdir(), 'shc-'));
  const text = execFileSync(process.execPath, [cli, '--out', out], { encoding: 'utf8' });
  assert.match(text, /\| naive \| 13 of 13 \| 0 \| 0 \| 0 of 8 \| 8 \|/);
  assert.match(readFileSync(join(out, 'report.md'), 'utf8'), /Do Self-Healing Locators Actually Heal/);
  assert.equal(JSON.parse(readFileSync(join(out, 'results.json'), 'utf8')).cells.length, 63);
  assert.equal(spawnSync(process.execPath, [cli, '--oops'], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [cli, '--out'], { encoding: 'utf8' }).status, 2);
});
