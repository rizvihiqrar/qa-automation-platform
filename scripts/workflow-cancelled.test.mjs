// A job or a command that runs "always()" also runs when its run is cancelled. On
// 2026-11-30 a second run replaced the first on two Dependabot pull requests, the
// traceability job of the cancelled run still ran, found no test results and failed,
// and the dashboard counted a commit that passed elsewhere as flaky.
// !cancelled() runs after a failure too, and stays out of a cancelled run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const WORKFLOWS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
const ALWAYS = /\balways\(\s*\)/;

// Each job's own lines, without comments: a job starts at a two-space key under `jobs:`.
function jobsOf(yaml) {
  const lines = yaml.split(/\r?\n/).filter((l) => !l.trim().startsWith('#'));
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const jobs = [];
  for (const line of start === -1 ? [] : lines.slice(start + 1)) {
    const key = line.match(/^ {2}([\w-]+):\s*(#.*)?$/);
    if (key) jobs.push({ name: key[1], text: '' });
    else if (jobs.length) jobs.at(-1).text += `${line}\n`;
  }
  return jobs;
}

// The conditions whose `if:` line matches, each with the more deeply indented lines
// that continue it (`if: >-`), and without trailing comments.
function conditions(text, key) {
  const lines = text.split('\n');
  return lines.flatMap((line, i) => {
    if (!key.test(line)) return [];
    const depth = line.indexOf('if:');
    let end = i + 1;
    while (end < lines.length && lines[end].search(/\S/) > depth) end++;
    return [lines.slice(i, end).map((l) => l.replace(/\s#.*$/, '')).join(' ')];
  });
}
const alwaysIn = (text, key) => conditions(text, key).some((c) => ALWAYS.test(c));

// The jobs whose own `if:` (four spaces in) uses always().
export const jobsThatAlwaysRun = (yaml) => jobsOf(yaml)
  .filter((job) => alwaysIn(job.text, /^ {4}if:/))
  .map((job) => job.name);

// The steps of a job that run a command under always(). An action such as an
// artifact upload does not fail for lack of results, so those may stay.
export const commandsThatAlwaysRun = (yaml) => jobsOf(yaml).flatMap((job) => job.text.split(/\n(?= {6}- )/)
  .filter((step) => alwaysIn(step, /^ {6}(- | {2})if:/) && /^ {6}(- | {2})run:/m.test(step))
  .map(() => job.name));

const workflows = () => fs.readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, fs.readFileSync(path.join(WORKFLOWS, f), 'utf8')]);

test('no job runs in a cancelled run', () => {
  assert.deepEqual(workflows().flatMap(([file, yaml]) => jobsThatAlwaysRun(yaml).map((job) => `${file}: ${job}`)), [],
    'use if: ${{ !cancelled() }}');
});

// ci.yml is what the dashboard counts, so its commands are held to the same rule.
test('no command in ci.yml runs in a cancelled run', () => {
  const ci = fs.readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8');
  assert.deepEqual(commandsThatAlwaysRun(ci), [], 'use if: ${{ !cancelled() }}');
});

const job = (...lines) => ['jobs:', '  report:', ...lines, ''].join('\r\n');

test('the checks find the 2026-11-30 mistake and pass its fix', () => {
  const bad = job('    needs: [a]', '    if: always()', '    steps:', '      - run: python trace.py');
  assert.deepEqual(jobsThatAlwaysRun(bad), ['report']);
  assert.deepEqual(jobsThatAlwaysRun(bad.replace('always()', '${{ !cancelled() }}')), []);
  assert.deepEqual(jobsThatAlwaysRun(bad.replace('if: always()', "if: ${{ always() && github.event_name == 'push' }}")), ['report']);
});

test('a command under always() is found wherever its if sits; an upload is not', () => {
  const after = job('    steps:', '      - name: Report', '        if: always()', '        run: python report.py');
  const first = job('    steps:', '      - if: always()', '        run: python report.py');
  const upload = job('    steps:', '      - name: Upload', '        if: always()', '        uses: actions/upload-artifact@v4');
  const plain = job('    steps:', '      - name: Upload', '        if: always()', '        uses: actions/upload-artifact@v4', '      - run: echo done');
  assert.deepEqual([after, first, upload, plain].map((y) => commandsThatAlwaysRun(y).length), [1, 1, 0, 0]);
});

test('an if folded over lines, or a job key with a comment, is still read', () => {
  const folded = job('    if: >-', '      always() &&', "      github.event_name == 'push'", '    steps:', '      - run: echo');
  const step = job('    steps:', '      - name: Report', '        if: >-', '          always() && true', '        run: python report.py');
  assert.deepEqual(jobsThatAlwaysRun(folded), ['report']);
  assert.equal(commandsThatAlwaysRun(step).length, 1);
  assert.deepEqual(jobsThatAlwaysRun(job('    if: always()').replace('  report:', '  report: # the matrix')), ['report']);
});

test('a comment that mentions always() is not a use of it', () => {
  assert.deepEqual(jobsThatAlwaysRun(job('    if: ${{ !cancelled() }} # not always()', '    steps:', '      - run: echo')), []);
  assert.equal(commandsThatAlwaysRun(job('    steps:', '      - if: ${{ !cancelled() }} # was always()', '        run: echo')).length, 0);
  assert.deepEqual(jobsThatAlwaysRun(job('    if: success()', '    steps:', '      - if: always()', '        uses: actions/upload-artifact@v4')), []);
});
