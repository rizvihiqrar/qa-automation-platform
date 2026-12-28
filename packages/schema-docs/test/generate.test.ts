import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { execute } from '../src/cli.ts';
import { makeStale, SAMPLE_CONFIG, SAMPLE_DESCRIPTIONS, SEEDED } from '../src/generate.ts';
import { SAMPLE, tempDir } from './helpers.ts';

const dir = tempDir();
const DB = path.join(dir, 'spokeline.db');
const common = ['--db', DB, '--config', path.join(dir, 'schema-docs.json'), '--descriptions', path.join(dir, 'descriptions.json'), '--title', 'Spokeline Cycle Works'];
const read = (...p: string[]): string => fs.readFileSync(path.join(...p), 'utf8');
type Lint = { findings: Array<{ rule: string; key: string }>; finding_count: number; by_rule: Record<string, number> };
type Check = { ok: boolean; differences: Array<{ key: string; kind: string; hint: string | null }> };

before(() => {
  const r = execute(['sample', '--out', dir]);
  assert.equal(r.code, 0, r.stderr);
});

describe('the made-up sample', () => {
  test('writes the database, the settings, the descriptions, both dictionaries, the stale one and the list', () => {
    for (const f of ['spokeline.db', 'schema-docs.json', 'descriptions.json', 'docs/data-dictionary.md', 'docs/data-dictionary.html', 'stale/data-dictionary.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  });
  test('the same seed builds the same dictionary', () => {
    const other = tempDir();
    execute(['sample', '--out', other]);
    assert.equal(read(other, 'docs', 'data-dictionary.md'), read(dir, 'docs', 'data-dictionary.md'));
  });
  test('a different seed builds different sample rows', () => {
    const other = tempDir();
    execute(['sample', '--out', other, '--seed', '5']);
    assert.notEqual(read(other, 'docs', 'data-dictionary.md'), read(dir, 'docs', 'data-dictionary.md'));
  });
  test('a different seed keeps the same seeded problems', () => {
    const other = tempDir();
    execute(['sample', '--out', other, '--seed', '5']);
    const j = JSON.parse(execute(['lint', '--db', path.join(other, 'spokeline.db'), '--config', path.join(other, 'schema-docs.json'), '--descriptions', path.join(other, 'descriptions.json'), '--json']).stdout) as Lint;
    assert.equal(j.finding_count, SEEDED.filter((s) => s.command === 'lint' && s.kind === 'problem').length);
  });
  test('refuses to replace an existing database without --force', () => {
    const r = execute(['sample', '--out', dir]);
    assert.deepEqual([r.code, /already exists/.test(r.stderr)], [2, true]);
  });
  test('replaces it with --force', () => assert.equal(execute(['sample', '--out', dir, '--force']).code, 0));
  test('the sample database has 12 tables and 1 view', () => {
    const j = JSON.parse(execute(['generate', ...common, '--out', tempDir(), '--json']).stdout) as { counts: { tables: number; views: number } };
    assert.deepEqual([j.counts.tables, j.counts.views], [12, 1]);
  });
  test('the sample uses only invented names', () => assert.doesNotMatch(read(dir, 'docs', 'data-dictionary.md'), /planted|SAP|Oracle|NetSuite|QuickBooks|Sage|Salesforce|Shopify/));
  test('the checked-in seeded list is the list in the code', () => assert.deepEqual(JSON.parse(read(SAMPLE, '..', 'seeded-problems.json')), SEEDED));
  test('the checked-in settings are the settings in the code', () => assert.deepEqual(JSON.parse(read(SAMPLE, 'schema-docs.json')), SAMPLE_CONFIG));
  test('the checked-in descriptions are the descriptions in the code', () => assert.deepEqual(JSON.parse(read(SAMPLE, 'descriptions.json')), SAMPLE_DESCRIPTIONS));
  test('the checked-in dictionary is byte for byte what the generator writes', () => assert.ok(fs.readFileSync(path.join(SAMPLE, 'docs', 'data-dictionary.md')).equals(fs.readFileSync(path.join(dir, 'docs', 'data-dictionary.md')))));
  test('the checked-in page is byte for byte what the generator writes', () => assert.ok(fs.readFileSync(path.join(SAMPLE, 'docs', 'data-dictionary.html')).equals(fs.readFileSync(path.join(dir, 'docs', 'data-dictionary.html')))));
  test('the checked-in stale dictionary is byte for byte what the generator writes', () => assert.ok(fs.readFileSync(path.join(SAMPLE, 'stale', 'data-dictionary.md')).equals(fs.readFileSync(path.join(dir, 'stale', 'data-dictionary.md')))));
  test('the checked-in files have no carriage returns', () => {
    for (const f of ['docs/data-dictionary.md', 'docs/data-dictionary.html', 'stale/data-dictionary.md', 'descriptions.json', 'schema-docs.json', '../seeded-problems.json']) assert.doesNotMatch(read(SAMPLE, f), /\r/, f);
  });
  test('a .gitattributes stops git from changing the line endings of the checked-in files', () => {
    const attrs = fs.readFileSync(path.join(SAMPLE, '..', '..', '.gitattributes'), 'utf8');
    for (const ext of ['md', 'html', 'json']) assert.match(attrs, new RegExp(`examples/sample/\\*\\*/\\*\\.${ext} -text`));
  });
});

describe('the seeded problems', () => {
  const lint = JSON.parse(execute(['lint', ...common, '--json']).stdout) as Lint;
  const seededLint = SEEDED.filter((s) => s.command === 'lint');
  const problems = seededLint.filter((s) => s.kind === 'problem');
  test('lint finds exactly the seeded problems and nothing else', () => assert.deepEqual(lint.findings.map((f) => `${f.rule} ${f.key}`).sort(), problems.map((s) => `${s.rule} ${s.key}`).sort()));
  for (const p of problems) test(`lint finds ${p.rule} ${p.key}`, () => assert.ok(lint.findings.some((f) => f.rule === p.rule && f.key === p.key)));
  for (const b of seededLint.filter((s) => s.kind === 'boundary')) test(`lint leaves the boundary alone: ${b.rule} ${b.key}`, () => assert.ok(!lint.findings.some((f) => f.rule === b.rule && f.key === b.key)));
  test('every one of the 7 rules has at least one seeded problem', () => assert.equal(new Set(problems.map((p) => p.rule)).size, 7));
  test('every seeded key exists in the database or the descriptions', () => {
    const md = read(dir, 'docs', 'data-dictionary.md');
    for (const s of seededLint) assert.ok(md.includes(s.key.split('.')[0] as string) || s.rule === 'stale-description', s.key);
  });
  test('the lint run exits 1', () => assert.equal(execute(['lint', ...common]).code, 1));
  test('a forgotten phone column shows raw in the sample rows, as seeded', () => assert.match(read(dir, 'docs', 'data-dictionary.md'), /\| 1 \| [^|]+ \| \*\*\* \| 555-01\d\d \| \*\*\* \|/));
  test('the masked email never appears in the dictionary or the page', () => {
    for (const f of ['data-dictionary.md', 'data-dictionary.html']) assert.doesNotMatch(read(dir, 'docs', f), /@example\.test/);
  });
  test('the dictionary written for the sample is up to date', () => assert.equal(execute(['check', ...common, '--out', path.join(dir, 'docs')]).code, 0));
  const stale = JSON.parse(execute(['check', ...common, '--out', path.join(dir, 'stale'), '--no-html', '--json']).stdout) as Check;
  const seededCheck = SEEDED.filter((s) => s.command === 'check');
  test('the stale dictionary is reported out of date', () => assert.equal(stale.ok, false));
  test('the check finds exactly the seeded differences and nothing else', () => assert.deepEqual(stale.differences.map((d) => d.key).sort(), seededCheck.map((s) => s.key).sort()));
  for (const s of seededCheck) test(`the check reports ${s.rule}: ${s.key}`, () => assert.ok(stale.differences.some((d) => d.key === s.key)));
  test('the check says which of them is a missing description', () => assert.deepEqual(stale.differences.filter((d) => d.hint === 'description now missing').map((d) => d.key), ['mechanics / Columns / nickname']));
  test('the stale check exits 1', () => assert.equal(execute(['check', ...common, '--out', path.join(dir, 'stale'), '--no-html']).code, 1));
  test('makeStale refuses a dictionary it cannot edit', () => assert.throws(() => makeStale('# nothing to edit\n'), /found nothing to change/));
  test('the sample has 11 lint problems and 5 stale differences', () => assert.deepEqual([problems.length, seededCheck.length], [11, 5]));
  test('every seeded entry has a command, a kind, a rule, a key and a reason', () => {
    for (const s of SEEDED) for (const f of [s.command, s.kind, s.rule, s.key, s.what]) assert.ok(f.length > 0);
  });
  test('seeded keys are not repeated for the same rule', () => assert.equal(new Set(SEEDED.map((s) => `${s.command}|${s.rule}|${s.key}`)).size, SEEDED.length));
});
