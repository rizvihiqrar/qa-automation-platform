import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkPages, generatePages, pageFor, writePages } from '../src/docs.ts';
import { columnMessages } from '../src/messages.ts';
import { loadSpec, SpecError } from '../src/spec.ts';
import { validateText } from '../src/validate.ts';
import { EXAMPLES, PKG, runDocs, specOf, tempDir } from './helpers.ts';

const SPECS = path.join(EXAMPLES, 'specs');
const GENERATED = path.join(PKG, 'docs', 'columns');

/** A fresh folder holding the generated pages. */
function fresh(): string {
  const out = path.join(tempDir(), 'columns');
  writePages(generatePages(SPECS), out);
  return out;
}

test('one page is generated per spec, named after the spec file', () => {
  assert.deepEqual(generatePages(SPECS).map((p) => p.file), ['parts-charged.md', 'weekly-timesheet.md']);
});
test('the pages are the same on two runs', () => {
  assert.deepEqual(generatePages(SPECS), generatePages(SPECS));
});
test('written twice, the files are byte for byte the same', () => {
  const a = fresh();
  const b = fresh();
  for (const f of fs.readdirSync(a)) assert.equal(fs.readFileSync(path.join(a, f), 'utf8'), fs.readFileSync(path.join(b, f), 'utf8'));
});
test('the pages have LF line ends, a final newline, no dates and no tabs outside the sample', () => {
  for (const p of generatePages(SPECS)) {
    assert.ok(!p.content.includes('\r'));
    assert.ok(p.content.endsWith('\n'));
    assert.doesNotMatch(p.content, /\b20\d\d-\d\d-\d\d\b.*generated/i);
    const outsideSample = p.content.replace(/```text[\s\S]*?```/, '');
    assert.ok(!outsideSample.includes('\t'));
  }
});
test('a page has the title, the column table, the sample line and the common errors', () => {
  const page = pageFor(loadSpec(path.join(SPECS, 'parts-charged.yaml')), path.join(SPECS, 'parts-charged.yaml'));
  assert.match(page, /^# Parts Charged To A Work Order\n/);
  assert.match(page, /\n## Columns\n/);
  assert.match(page, /\| Column \| Required \| Type \| Limits and rules \|/);
  assert.match(page, /\n## Sample Line\n/);
  assert.match(page, /\n## Common Errors\n/);
});
test('the column table has one row for each column', () => {
  const spec = loadSpec(path.join(SPECS, 'parts-charged.yaml'));
  const page = pageFor(spec, path.join(SPECS, 'parts-charged.yaml'));
  const table = page.split('## Columns')[1]?.split('## Sample Line')[0]?.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Column')) ?? [];
  assert.equal(table.length, 14);
});
test('the sample line is built from the examples, tab-separated for a tab spec', () => {
  const page = pageFor(loadSpec(path.join(SPECS, 'parts-charged.yaml')), path.join(SPECS, 'parts-charged.yaml'));
  const sample = page.split('```text\n')[1]?.split('\n') ?? [];
  assert.equal(sample[0]?.split('\t').length, 14);
  assert.equal(sample[1], 'A100\tJ\t100245\tP-1001\tDoor hinge, left\t12.5\tC10\tM\t2\tSN-000101\tReplaced on site\t20260115\tN\tREF-2201');
});
test('the sample line of a comma spec uses commas', () => {
  const page = pageFor(loadSpec(path.join(SPECS, 'weekly-timesheet.yaml')), path.join(SPECS, 'weekly-timesheet.yaml'));
  assert.match(page, /```text\nemployee,date,hours,pay code,job\nE1001,2026-03-02,7\.5,REG,J-310\n```/);
});
test('the sample line passes every rule in its own spec', () => {
  for (const f of ['parts-charged.yaml', 'weekly-timesheet.yaml']) {
    const spec = loadSpec(path.join(SPECS, f));
    const d = spec.delimiter === 'comma' ? ',' : '\t';
    const header = spec.columns.map((c) => c.name).join(d);
    const sample = spec.columns.map((c) => c.example ?? '').join(d);
    const lookups = new Map(spec.columns.filter((c) => c.lookup).map((c) => [c.name, new Set(fs.readFileSync(path.join(SPECS, c.lookup?.file ?? ''), 'utf8').split('\n').slice(1).map((l) => l.split(',')[0] ?? ''))]));
    assert.deepEqual(validateText(`${header}\n${sample}`, spec, d, lookups).errors, [], f);
  }
});
test('Common Errors holds exactly the sentences the validator prints', () => {
  const spec = loadSpec(path.join(SPECS, 'parts-charged.yaml'));
  const page = pageFor(spec, path.join(SPECS, 'parts-charged.yaml'));
  for (const c of spec.columns) for (const m of columnMessages(c)) assert.ok(page.includes(`| ${c.name} | ${m.text} |`), m.text);
});
test('every sentence in Common Errors for a required column matches the live validator output', () => {
  const spec = specOf({ name: 'qty', required: true, type: 'number', min: 1, example: 5 }, { name: 'z' });
  const live = validateText('qty|z\n|z\nx|z\n0|z', spec, '|', new Map()).errors.map((e) => e.problem);
  const page = pageFor(spec, 'x.yaml');
  for (const sentence of live) assert.ok(page.includes(sentence), sentence);
});
test('the unique sentence uses N in the docs and a real row in the validator', () => {
  const spec = specOf({ name: 'id', unique: true });
  assert.match(pageFor(spec, 'x.yaml'), /repeats the value on row N\./);
  assert.match(validateText('id\nA\nA', spec, '|', new Map()).errors[0]?.problem ?? '', /on row 2\./);
});
test('a column label and a pipe in a value cannot break the table', () => {
  const spec = specOf({ name: 'a|b', label: 'x|y', oneOf: ['p|q'] });
  const rows = pageFor(spec, 'x.yaml').split('\n').filter((l) => l.startsWith('| a'));
  assert.ok(rows.every((r) => r.includes('\\|')));
});
test('the generated pages checked in under docs/columns are up to date', () => {
  assert.deepEqual(checkPages(generatePages(SPECS), GENERATED), []);
});

test('the check passes on pages just written', () => {
  assert.deepEqual(checkPages(generatePages(SPECS), fresh()), []);
});
test('the check passes when the pages were checked out with CRLF line ends', () => {
  const out = fresh();
  for (const f of fs.readdirSync(out)) fs.writeFileSync(path.join(out, f), fs.readFileSync(path.join(out, f), 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(checkPages(generatePages(SPECS), out), []);
});
test('an edited page fails and the message names the file and the first differing line', () => {
  const out = fresh();
  const file = path.join(out, 'weekly-timesheet.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Up to 8 characters', 'Up to 9 characters'));
  const problems = checkPages(generatePages(SPECS), out);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? '', /^weekly-timesheet\.md is out of date\. First difference on line 13: expected "\| employee \| Yes \| Text \| Up to 8 characters \|" but found "\| employee \| Yes \| Text \| Up to 9 characters \|"\.$/);
});
test('a page cut short fails', () => {
  const out = fresh();
  const file = path.join(out, 'parts-charged.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').slice(0, 20).join('\n'));
  assert.match(checkPages(generatePages(SPECS), out)[0] ?? '', /parts-charged\.md is out of date/);
});
test('a page with extra lines at the end fails', () => {
  const out = fresh();
  fs.appendFileSync(path.join(out, 'parts-charged.md'), 'extra\n');
  assert.match(checkPages(generatePages(SPECS), out)[0] ?? '', /on line 86: expected "" but found "extra"/);
});
test('a missing page fails and is named', () => {
  const out = fresh();
  fs.rmSync(path.join(out, 'parts-charged.md'));
  assert.deepEqual(checkPages(generatePages(SPECS), out), ['parts-charged.md is missing. Run npm run docs.']);
});
test('a missing folder fails with every page named', () => {
  const problems = checkPages(generatePages(SPECS), path.join(tempDir(), 'nowhere'));
  assert.equal(problems.length, 2);
});
test('an extra page with no spec fails and is named', () => {
  const out = fresh();
  fs.writeFileSync(path.join(out, 'old-import.md'), '# old\n');
  assert.deepEqual(checkPages(generatePages(SPECS), out), ['old-import.md has no spec. Delete it, or add its spec.']);
});
test('files that are not pages are left alone by the check', () => {
  const out = fresh();
  fs.writeFileSync(path.join(out, 'notes.txt'), 'x');
  assert.deepEqual(checkPages(generatePages(SPECS), out), []);
});
test('a changed spec makes the old page out of date', () => {
  const dir = tempDir();
  const specDir = path.join(dir, 'specs');
  fs.mkdirSync(specDir);
  fs.writeFileSync(path.join(specDir, 'a.yaml'), 'name: A\ncolumns:\n  - name: x\n    maxLength: 5\n');
  const out = path.join(dir, 'out');
  writePages(generatePages(specDir), out);
  assert.deepEqual(checkPages(generatePages(specDir), out), []);
  fs.writeFileSync(path.join(specDir, 'a.yaml'), 'name: A\ncolumns:\n  - name: x\n    maxLength: 6\n');
  assert.match(checkPages(generatePages(specDir), out)[0] ?? '', /a\.md is out of date/);
});

test('a single spec file can be named instead of a folder', () => {
  assert.deepEqual(generatePages(path.join(SPECS, 'weekly-timesheet.yaml')).map((p) => p.file), ['weekly-timesheet.md']);
});
test('a folder with no specs, a missing path and a bad spec are SpecErrors', () => {
  assert.throws(() => generatePages(tempDir()), SpecError);
  assert.throws(() => generatePages(path.join(tempDir(), 'nope')), SpecError);
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'bad.yaml'), 'name: B\ncolumns: []\n');
  assert.throws(() => generatePages(dir), /bad\.yaml: The spec needs a columns list/);
});
test('two specs that would write the same page are refused', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.yaml'), 'name: A\ncolumns: [{name: x}]\n');
  fs.writeFileSync(path.join(dir, 'a.json'), '{"name":"A","columns":[{"name":"x"}]}');
  assert.throws(() => generatePages(dir), /same page, a\.md/);
});

test('import-docs writes the pages and --check then exits 0', () => {
  const out = path.join(tempDir(), 'columns');
  const w = runDocs(SPECS, '--out', out);
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stdout, /Wrote 2 pages/);
  const c = runDocs(SPECS, '--out', out, '--check');
  assert.equal(c.status, 0);
  assert.match(c.stdout, /2 generated pages are up to date/);
});
test('--check writes nothing, even when the folder is empty', () => {
  const out = path.join(tempDir(), 'columns');
  const c = runDocs(SPECS, '--out', out, '--check');
  assert.equal(c.status, 1);
  assert.equal(fs.existsSync(out), false);
});
test('--check exits 1 and names the file when a page was edited', () => {
  const out = path.join(tempDir(), 'columns');
  runDocs(SPECS, '--out', out);
  fs.appendFileSync(path.join(out, 'parts-charged.md'), 'hand edit\n');
  const c = runDocs(SPECS, '--out', out, '--check');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /parts-charged\.md is out of date/);
});
test('import-docs exits 2 on a bad spec and on bad arguments', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'bad.yaml'), 'name: [');
  assert.equal(runDocs(dir, '--out', path.join(dir, 'o')).status, 2);
  assert.equal(runDocs().status, 2);
  assert.equal(runDocs(SPECS).status, 2);
  assert.equal(runDocs(SPECS, '--out').status, 2);
  assert.equal(runDocs(SPECS, '--out', 'x', '--bogus').status, 2);
});
test('npm run docs:check is the script CI runs, and CI runs it for this package', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['docs:check'], /docs-cli\.ts examples\/specs --out docs\/columns --check/);
  const ci = fs.readFileSync(path.join(PKG, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  const row = ci.split('\n').find((l) => l.includes('package: import-checks'));
  assert.ok(row, 'import-checks is in the CI matrix');
  assert.match(row, /npm test && npm run docs:check/);
});

// ---- the sample line is checked with the real validator ----
const pageOf = (yaml: string, dir = tempDir()) => {
  fs.writeFileSync(path.join(dir, 'a.yaml'), yaml);
  return generatePages(dir)[0]?.content ?? '';
};
test('an example that breaks its own rule stops the page, naming the column and the sentence', () => {
  assert.throws(
    () => pageOf('name: A\ncolumns:\n  - name: qty\n    type: number\n    max: 5\n    example: 9\n'),
    (e: unknown) => e instanceof SpecError && /a\.yaml: The example for column "qty" does not pass its own spec \("9"\): Column "qty" must be at most 5\./.test(e.message),
  );
});
test('a required column with no example stops the page, naming the column', () => {
  assert.throws(
    () => pageOf('name: A\ncolumns:\n  - name: part\n    required: true\n'),
    (e: unknown) => e instanceof SpecError && /Column "part" is required, so it needs an example/.test(e.message),
  );
});
test('an example not in the lookup file stops the page', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'codes.csv'), 'code\nA\n');
  assert.throws(() => pageOf('name: A\ncolumns:\n  - name: c\n    lookup: { file: codes.csv, column: code }\n    example: Z\n', dir), /not in the lookup file/);
  assert.match(pageOf('name: A\ncolumns:\n  - name: c\n    lookup: { file: codes.csv, column: code }\n    example: A\n', dir), /\nA\n```/);
});
test('an example holding the delimiter or a quote is quoted in the sample line and still passes', () => {
  const page = pageOf('name: A\ncolumns:\n  - name: note\n    example: "5\\" pipe, long"\n  - name: b\n    example: x\n');
  assert.ok(page.includes('```text\nnote\tb\n"5"" pipe, long"\tx\n```'));
});
test('a comma spec quotes an example that holds a comma', () => {
  const page = pageOf('name: A\ndelimiter: comma\ncolumns:\n  - name: note\n    maxLength: 9\n    example: "a, b"\n');
  assert.ok(page.includes('```text\nnote\n"a, b"\n```'));
});
test('import-docs exits 2 and names the column when an example fails', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.yaml'), 'name: A\ncolumns:\n  - name: qty\n    required: true\n');
  const r = runDocs(dir, '--out', path.join(dir, 'o'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Column "qty" is required, so it needs an example/);
  assert.equal(fs.existsSync(path.join(dir, 'o')), false);
});
