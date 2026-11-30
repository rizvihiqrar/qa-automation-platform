// The regression report downloads the shard reports from GitHub's artifact service,
// which sometimes fails on its side. On 2026-11-30 (run 46451758675) two tries 30
// seconds apart both failed with every shard green. This keeps three tries, a longer
// wait before the last, and a last try that is allowed to fail the job.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows', 'ci.yml');

const stepsOf = (yaml, job) => {
  const text = yaml.replace(/\r\n/g, '\n');
  const body = text.slice(text.indexOf(`\n  ${job}:\n`) + 1).split(/\n(?= {2}[\w-]+:\n)/)[0];
  return body.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n').split(/\n(?= {6}- )/).slice(1);
};
const field = (step, key) => step.match(new RegExp(`^ {6}(?:- | {2})${key}: (.+)$`, 'm'))?.[1];

// What is wrong with the download steps, if anything.
export function problems(yaml) {
  const steps = stepsOf(yaml, 'regression-report');
  const downloads = steps.filter((s) => s.includes('uses: actions/download-artifact@'));
  if (downloads.length !== 3) return [`${downloads.length} download tries, not 3`];
  const out = [];
  const inputs = downloads.map((s) => s.slice(s.indexOf('        with:')).trimEnd());
  if (new Set(inputs).size !== 1) out.push('the three tries must ask for the same files');
  for (const [i, step] of downloads.entries()) {
    const tolerated = field(step, 'continue-on-error') === 'true';
    if (i < 2 && !(tolerated && field(step, 'id'))) out.push(`try ${i + 1} needs an id and continue-on-error`);
    if (i === 2 && tolerated) out.push('the last try must be able to fail the job');
    const gate = i ? `\${{ steps.${field(downloads[i - 1], 'id')}.outcome == 'failure' }}` : undefined;
    if (field(step, 'if') !== gate) out.push(`try ${i + 1} must run only when the try before it failed`);
  }
  const waiting = steps.filter((s) => /^\s+sleep \d+$/m.test(s));
  const waits = waiting.map((s) => Number(s.match(/^\s+sleep (\d+)$/m)[1]));
  if (!(waits.length === 2 && waits[1] > waits[0] && waits[1] >= 120)) return [...out, `waits ${waits.join(', ')}: two, the second longer and at least 120 s`];
  const order = [downloads[0], waiting[0], downloads[1], waiting[1], downloads[2]].map((s) => steps.indexOf(s));
  if (order.some((at, i) => i && at !== order[i - 1] + 1)) out.push('the order must be try, wait, try, wait, try');
  for (const [i, wait] of waiting.entries()) {
    if (field(wait, 'if') !== field(downloads[i + 1], 'if')) out.push(`wait ${i + 1} must run only when the try after it will`);
    if (!/^\s+rm -rf all-blob-reports$/m.test(wait)) out.push(`wait ${i + 1} must clear the partial download`);
  }
  return out;
}

// The traceability job: each suite's results are asked for twice, the second time
// only when the first failed, with a wait between.
export function traceProblems(yaml) {
  const steps = stepsOf(yaml, 'hcm-conversion-validation-traceability');
  const downloads = steps.filter((s) => s.includes('uses: actions/download-artifact@'));
  const named = (s) => s.match(/^ {10}name: (\S+)$/m)?.[1];
  const names = [...new Set(downloads.map(named))];
  const wait = steps.findIndex((s) => /^\s+(run: )?sleep \d+$/m.test(s));
  if (names.length !== 2 || downloads.length !== 4 || wait === -1) return ['two results, each tried twice with a wait between'];
  return names.flatMap((name) => {
    const [first, second] = downloads.filter((s) => named(s) === name);
    const gate = `steps.${field(first, 'id')}.outcome == 'failure'`;
    const ok = field(first, 'id') && field(first, 'continue-on-error') === 'true' && field(second, 'continue-on-error') === 'true'
      && field(second, 'if') === `\${{ ${gate} }}` && field(steps[wait], 'if').includes(gate)
      && steps.indexOf(first) < wait && wait < steps.indexOf(second);
    return ok ? [] : [`${name}: the second try must follow the wait and run only when the first failed`];
  });
}

const ci = fs.readFileSync(CI, 'utf8').replace(/\r\n/g, '\n');

test('the regression report tries the shard download three times', () => {
  assert.deepEqual(problems(ci), []);
});

test('the traceability job tries each results download twice', () => {
  assert.deepEqual(traceProblems(ci), []);
});

const TRACE = [
  ['a second try with no condition', (y) => y.replace("        if: ${{ steps.fault_results.outcome == 'failure' }}\n", ''), /faults: the second try/],
  ['a second try missing', (y) => y.replace(/ {6}- name: JUnit results of the main suite \(second try\)[\s\S]*?junit\/main\n/, ''), /each tried twice/],
  ['a wait that ignores one suite', (y) => y.replace(" || steps.fault_results.outcome == 'failure'", ''), /faults: the second try/],
  ['no wait', (y) => y.replace('        run: sleep 30\n      - name: JUnit', '        run: true\n      - name: JUnit'), /with a wait between/],
];

for (const [name, change, expected] of TRACE) {
  test(`reports ${name} in the traceability job`, () => {
    const copy = change(ci);
    assert.notEqual(copy, ci, 'the change applies');
    assert.match(traceProblems(copy).join('\n'), expected);
  });
}

// The check against a copy of ci.yml with one thing undone.
const CASES = [
  ['no third try', (y) => y.replace(/ {6}- name: Download shard reports \(third try\)[\s\S]*?merge-multiple: true\n/, ''), /2 download tries/],
  ['a second try that ends the job', (y) => y.replace("        id: second\n        if: ${{ steps.download.outcome == 'failure' }}\n        continue-on-error: true\n", "        id: second\n        if: ${{ steps.download.outcome == 'failure' }}\n"), /try 2 needs/],
  ['a last try that is forgiven', (y) => y.replace("      - name: Download shard reports (third try)\n", "      - name: Download shard reports (third try)\n        continue-on-error: true\n"), /must be able to fail/],
  ['a third try after the wrong step', (y) => y.replace("      - name: Download shard reports (third try)\n        if: ${{ steps.second.outcome", "      - name: Download shard reports (third try)\n        if: ${{ steps.download.outcome"), /try 3 must run only/],
  ['a short last wait', (y) => y.replace('sleep 120', 'sleep 30'), /waits 30, 30/],
  ['a wait with no condition', (y) => y.replace("      - name: Wait before the third download\n        if: ${{ steps.second.outcome == 'failure' }}\n", '      - name: Wait before the third download\n'), /wait 2 must run only/],
  ['a wait that keeps the partial files', (y) => y.replace('          rm -rf all-blob-reports\n          sleep 120', '          sleep 120'), /wait 2 must clear/],
  ['a wait after the last try', (y) => {
    const block = y.match(/ {6}- name: Wait before the third download[\s\S]*?sleep 120\n/)[0];
    return y.replace(block, '').replace(/(third try\)[\s\S]*?merge-multiple: true\n)/, (m) => m + block);
  }, /order must be/],
  ['a try asking for other files', (y) => y.replace(/(third try\)[\s\S]*?)pattern: blob-report-\*/, '$1pattern: blob-*'), /same files/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    const copy = change(ci);
    assert.notEqual(copy, ci, 'the change applies');
    assert.match(problems(copy).join('\n'), expected);
  });
}
