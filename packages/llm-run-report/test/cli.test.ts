import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EX, ROOT } from './helpers.ts';

const CLI = path.join(ROOT, 'src', 'cli.ts');
const go = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const ex = (f: string) => path.join(EX, f);
const standard = (run: string, ...more: string[]) => ['report', '--run', ex(`runs/${run}.json`), '--questions', ex('questions.json'), '--source', ex('source.md'), '--budget', ex('budget.json'), ...more];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'llmrr-'));

test('a run within budget exits 0 and prints one summary line', () => {
  const r = go(...standard('steady'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /stub-steady: 12 of 12 correct, 0 with an unsupported statement/);
  assert.match(r.stdout, /within budget/);
});

test('a run over budget exits 1 and names each limit and the questions behind it', () => {
  const r = go(...standard('slow'));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /over budget: max_latency_ms is 2535, limit 900 \(q03, q08\)/);
  assert.match(r.stdout, /5 limits exceeded/);
});

test('a run with a made-up answer exits 1', () => {
  const r = go(...standard('inventive'));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /max_flagged_answers is 4/);
});

test('without a budget file nothing can be over budget, so the run exits 0', () => {
  const r = go('report', '--run', ex('runs/slow.json'), '--questions', ex('questions.json'), '--source', ex('source.md'));
  assert.equal(r.status, 0);
});

test('--out writes the three files even when the run is over budget, and the HTML is the whole report', () => {
  const out = tmp();
  const r = go(...standard('slow', '--out', path.join(out, 'nested', 'slow')));
  assert.equal(r.status, 1);
  const dir = path.join(out, 'nested', 'slow');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['report.html', 'results.csv', 'results.json']);
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  assert.equal(json.budget_passed, false);
  assert.equal(json.lines.length, 12);
  assert.match(fs.readFileSync(path.join(dir, 'report.html'), 'utf8'), /Over budget: 5 limits/);
});

test('it never changes an input file', () => {
  const dir = tmp();
  const files = ['questions.json', 'source.md', 'budget.json', 'runs/slow.json'];
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(ex(f), path.join(dir, f)); }
  const before = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  go('report', '--run', path.join(dir, 'runs/slow.json'), '--questions', path.join(dir, 'questions.json'), '--source', path.join(dir, 'source.md'), '--budget', path.join(dir, 'budget.json'), '--out', path.join(dir, 'out'));
  assert.deepEqual(files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')), before);
});

test('files with a byte order mark and CRLF line ends give the same answer', () => {
  const dir = tmp();
  const make = (f: string) => { const t = fs.readFileSync(ex(f), 'utf8').replace(/\r?\n/g, '\r\n'); fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), `\uFEFF${t}`); return path.join(dir, f); };
  const r = go('report', '--run', make('runs/steady.json'), '--questions', make('questions.json'), '--source', make('source.md'), '--budget', make('budget.json'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /12 of 12 correct/);
});

test('bad input exits 2 with a plain message, and writes nothing', () => {
  const out = path.join(tmp(), 'never');
  const bad = (...a: string[]) => { const r = go(...a); assert.equal(r.status, 2, `${a.join(' ')}: ${r.stdout}${r.stderr}`); assert.equal(r.stdout, ''); return r.stderr; };
  assert.match(bad(), /Use "report" or "stub"/);
  assert.match(bad('report'), /--questions is required|--run is required/);
  assert.match(bad(...standard('steady'), '--constructor', 'x'), /Unknown option --constructor/);
  assert.match(bad(...standard('steady'), '--out'), /--out needs a value/);
  assert.match(bad('report', '--run', ex('nope.json'), '--questions', ex('questions.json'), '--source', ex('source.md'), '--out', out), /Cannot read .*nope\.json: ENOENT/);
  assert.match(bad('report', '--run', ex('source.md'), '--questions', ex('questions.json'), '--source', ex('source.md')), /not valid JSON/);
  assert.match(bad('report', '--run', ex('questions.json'), '--questions', ex('questions.json'), '--source', ex('source.md')), /needs a "model" name/);
  assert.equal(fs.existsSync(out), false);
});

test('a budget with an unknown setting exits 2, so a misspelled limit cannot quietly pass', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'b.json'), '{"max_latnecy_ms": 1}');
  const r = go('report', '--run', ex('runs/steady.json'), '--questions', ex('questions.json'), '--source', ex('source.md'), '--budget', path.join(dir, 'b.json'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown budget setting max_latnecy_ms/);
});

test('stub writes a run file that the report accepts, and refuses an unknown profile', () => {
  const dir = tmp();
  const file = path.join(dir, 'sub', 'run.json');
  const s = go('stub', '--profile', 'inventive', '--questions', ex('questions.json'), '--source', ex('source.md'), '--out', file);
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stdout, /Wrote 12 answers from stub-inventive/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), JSON.parse(fs.readFileSync(ex('runs/inventive.json'), 'utf8')));
  const bad = go('stub', '--profile', 'fast', '--questions', ex('questions.json'), '--source', ex('source.md'), '--out', file);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--profile must be one of steady, inventive, slow/);
});

test('the demo exits 0 only when steady passes and the other two fail', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src', 'demo.ts')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /stub-steady: .*\n {2}within budget/);
  assert.match(r.stdout, /stub-inventive: .*\n/);
  assert.match(r.stdout, /stub-slow: .*\n/);
});

test('it runs from a folder whose name has a space in it', () => {
  const dir = path.join(tmp(), 'my projects');
  fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
  const r = spawnSync(process.execPath, [path.join(dir, 'src', 'cli.ts'), ...standard('steady')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /12 of 12 correct/);
});

test('an output folder or file that cannot be written exits 2, not 1', () => {
  const dir = tmp();
  const blocker = path.join(dir, 'a-file');
  fs.writeFileSync(blocker, 'x');
  const r = go(...standard('steady', '--out', blocker));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot write .*a-file/);
  const s = go('stub', '--profile', 'steady', '--questions', ex('questions.json'), '--source', ex('source.md'), '--out', path.join(blocker, 'run.json'));
  assert.equal(s.status, 2);
  assert.match(s.stderr, /Cannot write/);
});

test('the per-correct budget example passes the steady run and fails the inventive one, naming the limit', () => {
  const args = (n: string) => ['report', '--run', ex(`runs/${n}.json`), '--questions', ex('questions.json'), '--source', ex('source.md'), '--budget', ex('budget-per-correct.json')];
  assert.equal(go(...args('steady')).status, 0);
  const bad = go(...args('inventive'));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /max_cost_per_correct_microdollars is 536, limit 400/);
  assert.match(bad.stdout, /\$0\.000536 per correct answer/);
});
