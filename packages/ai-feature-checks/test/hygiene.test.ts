import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EX, tmp } from './helpers.ts';
import { InputError, sha256 } from '../src/common.ts';
import { canonical, checkAll, checkExperiment, mockScores } from '../src/hygiene.ts';

const GOOD = path.join(EX, 'experiments', 'urgency-run-1');
// A private copy of the good experiment, so a test can break one thing at a time.
function copy(): string {
  const dir = path.join(tmp(), 'exp');
  fs.cpSync(GOOD, dir, { recursive: true });
  return dir;
}
const edit = (dir: string, fn: (rec: Record<string, unknown>) => void) => {
  const f = path.join(dir, 'record.json');
  const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
  fn(rec);
  fs.writeFileSync(f, JSON.stringify(rec));
};
const codes = (dir: string) => checkExperiment(dir).findings.map((f) => f.code);

test('the good experiment passes: every field, every hash, and the run repeats exactly', () => {
  const r = checkExperiment(GOOD);
  assert.deepEqual(r.findings, []);
  assert.equal(r.passed, true);
});

test('the same settings always give the same scores, and a different seed gives different ones', () => {
  const rows = ['a', 'b', 'c'];
  assert.deepEqual(mockScores('p', rows, 0.7, 42), mockScores('p', rows, 0.7, 42));
  assert.notDeepEqual(mockScores('p', rows, 0.7, 42), mockScores('p', rows, 0.7, 43));
  assert.notDeepEqual(mockScores('p', rows, 0.7, 42), mockScores('other prompt', rows, 0.7, 42));
});

test('at temperature 0 the seed makes no difference', () => {
  assert.deepEqual(mockScores('p', ['a', 'b'], 0, 1), mockScores('p', ['a', 'b'], 0, 2));
});

test('a hash ignores Windows line endings', () => {
  assert.equal(sha256('a\nb\n'), sha256('a\r\nb\r\n'));
  assert.notEqual(sha256('a\nb\n'), sha256('a\nc\n'));
});

test('a copy of the good experiment saved with Windows line endings still passes', () => {
  const dir = copy();
  for (const f of ['prompt.txt', 'data.csv', 'results.json']) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(dir, f), 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(codes(dir), []);
});

test('editing the data after the run is found, and the run no longer repeats', () => {
  const dir = copy();
  fs.appendFileSync(path.join(dir, 'data.csv'), 'one more comment\n');
  assert.deepEqual(codes(dir), ['data-changed', 'not-reproducible']);
});

test('editing the prompt after the run is found', () => {
  const dir = copy();
  fs.writeFileSync(path.join(dir, 'prompt.txt'), 'Score the comments.\n');
  assert.deepEqual(codes(dir), ['prompt-changed', 'not-reproducible']);
});

test('editing the saved results is found', () => {
  const dir = copy();
  const f = path.join(dir, 'results.json');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('0.', '0.9'));
  assert.ok(codes(dir).includes('results-changed'));
});

test('a changed seed gives results that do not match the record', () => {
  const dir = copy();
  edit(dir, (r) => { r.seed = 43; });
  assert.deepEqual(codes(dir), ['not-reproducible']);
});

test('a changed temperature gives results that do not match the record', () => {
  const dir = copy();
  edit(dir, (r) => { r.temperature = 0.2; });
  assert.deepEqual(codes(dir), ['not-reproducible']);
});

test('a random temperature with no seed cannot be repeated', () => {
  const dir = copy();
  edit(dir, (r) => { r.seed = null; });
  assert.deepEqual(codes(dir), ['seed-missing']);
  edit(dir, (r) => { delete r.seed; });
  assert.deepEqual(codes(dir), ['seed-missing']);
});

test('a seed that is not a whole number counts as no seed', () => {
  const dir = copy();
  edit(dir, (r) => { r.seed = 4.5; });
  assert.deepEqual(codes(dir), ['bad-value', 'seed-missing']);
});

test('temperature 0 needs no seed', () => {
  const dir = path.join(EX, 'experiments', 'urgency-run-latest');
  assert.ok(!codes(dir).includes('seed-missing'));
});

test('a model name with no date or version is not pinned', () => {
  for (const [model, pinned] of [['mock-small-latest', false], ['mock-small', false], ['mock-small-2026-03-01', true], ['mock-small-20260301', true], ['mock-small-v2', true], ['mock-small@3', true], ['vendor-v2-latest', false], ['vendor-12345678-latest', false]] as const) {
    const dir = copy();
    edit(dir, (r) => { r.model = model; });
    assert.equal(codes(dir).includes('model-not-pinned'), !pinned, model);
  }
});

test('a code commit must be a git hash', () => {
  for (const [commit, ok] of [['main', false], ['3f9c2ab', true], ['3F9C2AB', false], ['abc', false], ['3f9c2ab3f9c2ab3f9c2ab3f9c2ab3f9c2ab3f9c2', true]] as const) {
    const dir = copy();
    edit(dir, (r) => { r.code_commit = commit; });
    assert.equal(codes(dir).includes('commit-not-a-hash'), !ok, commit);
  }
});

test('each missing field is named', () => {
  for (const field of ['experiment', 'date', 'model', 'temperature', 'code_commit', 'prompt_file', 'prompt_sha256', 'data_file', 'data_sha256', 'results_file', 'results_sha256']) {
    const dir = copy();
    edit(dir, (r) => { delete r[field]; });
    const found = checkExperiment(dir).findings.filter((f) => f.code === 'missing-field');
    assert.ok(found.some((f) => f.message.startsWith(`${field} `)), field);
  }
});

test('a blank field counts as missing', () => {
  const dir = copy();
  edit(dir, (r) => { r.date = '   '; });
  assert.deepEqual(codes(dir), ['missing-field']);
});

test('a file the record points at but that is gone is named', () => {
  const dir = copy();
  fs.rmSync(path.join(dir, 'data.csv'));
  assert.deepEqual(codes(dir), ['file-missing']);
});

test('a record may not point at a file outside its folder', () => {
  const dir = copy();
  // The file exists and its hash is right; only its place outside the folder is wrong.
  fs.writeFileSync(path.join(path.dirname(dir), 'outside.txt'), 'outside\n');
  edit(dir, (r) => { r.prompt_file = '../outside.txt'; r.prompt_sha256 = sha256('outside\n'); });
  assert.ok(codes(dir).includes('file-missing'));
  edit(dir, (r) => { r.prompt_file = path.resolve(dir, 'prompt.txt'); });
  assert.deepEqual(codes(dir), ['file-missing']);
});

test('a folder with no record, or a record that is not an object, is reported', () => {
  const dir = path.join(tmp(), 'empty');
  fs.mkdirSync(dir);
  assert.deepEqual(codes(dir), ['record-unreadable']);
  fs.writeFileSync(path.join(dir, 'record.json'), '[1]');
  assert.deepEqual(codes(dir), ['record-unreadable']);
  fs.writeFileSync(path.join(dir, 'record.json'), '{ not json');
  assert.deepEqual(codes(dir), ['record-unreadable']);
});

test('the four built-in records give the findings the README lists', () => {
  const all = checkAll(path.join(EX, 'experiments'));
  assert.deepEqual(all.map((r) => [r.name, r.findings.map((f) => f.code)]), [
    ['urgency-run-1', []],
    ['urgency-run-edited-data', ['data-changed', 'not-reproducible']],
    ['urgency-run-latest', ['model-not-pinned', 'commit-not-a-hash']],
    ['urgency-run-no-seed', ['seed-missing']],
  ]);
});

test('a folder that is missing or has no experiments is bad input', () => {
  assert.throws(() => checkAll(path.join(tmp(), 'nope')), InputError);
  assert.throws(() => checkAll(tmp()), /no experiment folders/);
});

test('the saved results are the canonical JSON the checker writes', () => {
  const scores = mockScores('Score how urgent each support comment is, from 0 (can wait) to 1 (needs a person now).', fs.readFileSync(path.join(GOOD, 'data.csv'), 'utf8').split('\n').slice(1).filter(Boolean), 0.7, 42);
  assert.equal(fs.readFileSync(path.join(GOOD, 'results.json'), 'utf8'), canonical(scores));
});

test('a temperature or seed of the wrong type is a finding, not a way past the repeat', () => {
  for (const [field, value] of [['temperature', '0.7'], ['temperature', -1], ['temperature', null], ['seed', '42'], ['seed', -3]] as const) {
    const dir = copy();
    edit(dir, (r) => { r[field] = value; });
    assert.ok(codes(dir).includes('bad-value'), `${field}=${String(value)}`);
    assert.equal(checkExperiment(dir).passed, false);
  }
});
