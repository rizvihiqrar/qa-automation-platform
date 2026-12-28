import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSpec } from '../src/spec.ts';
import { validateFile, validateText, loadLookups } from '../src/validate.ts';
import { delimiterFor } from '../src/delimited.ts';
import { EXAMPLES, PKG } from './helpers.ts';

const SPECS = path.join(EXAMPLES, 'specs');
const IMPORTS = [
  { spec: 'parts-charged.yaml', good: 'parts-charged.good.tsv', bad: 'parts-charged.problems.tsv', goodRows: 12, badRows: 25 },
  { spec: 'weekly-timesheet.yaml', good: 'weekly-timesheet.good.csv', bad: 'weekly-timesheet.problems.csv', goodRows: 10, badRows: 15 },
];
const seeded: Record<string, Array<{ row: number; column: string; rule: string }>> = JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'seeded-problems.json'), 'utf8'));

for (const imp of IMPORTS) {
  const spec = loadSpec(path.join(SPECS, imp.spec));
  const run = (file: string) => validateFile(path.join(EXAMPLES, 'data', file), spec, SPECS);

  test(`${imp.good} is clean`, () => {
    const r = run(imp.good);
    assert.deepEqual(r.errors, []);
    assert.equal(r.rows, imp.goodRows);
  });
  test(`${imp.bad} reports exactly the seeded problems, no more and no fewer`, () => {
    const r = run(imp.bad);
    assert.equal(r.rows, imp.badRows);
    const got = r.errors.map((e) => ({ row: e.row, column: e.column, rule: e.rule }));
    assert.deepEqual(got, seeded[imp.bad]);
  });
  test(`${imp.bad} seeds between 4 and 10 problems`, () => {
    const n = seeded[imp.bad]?.length ?? 0;
    assert.ok(n >= 4 && n <= 10, String(n));
  });
  test(`${imp.bad}: each seeded problem is on a different row`, () => {
    const rows = (seeded[imp.bad] ?? []).map((s) => s.row);
    assert.equal(new Set(rows).size, rows.length);
  });
  test(`${imp.good} and ${imp.bad} use the delimiter their spec says`, () => {
    const d = spec.delimiter === 'comma' ? ',' : '\t';
    assert.equal(delimiterFor(imp.good), d);
    assert.equal(delimiterFor(imp.bad), d);
  });
}

test('seeded-problems.json lists only the two problem files', () => {
  assert.deepEqual(Object.keys(seeded).sort(), ['parts-charged.problems.tsv', 'weekly-timesheet.problems.csv']);
});
test('the parts problem file covers each rule it is meant to', () => {
  const rules = new Set((seeded['parts-charged.problems.tsv'] ?? []).map((s) => s.rule));
  for (const r of ['required', 'maxLength', 'number', 'date', 'lookup', 'notZero', 'unique', 'oneOf', 'columns', 'integer']) assert.ok(rules.has(r), r);
});
test('the parts problem file has a blank line in it, so row numbers are file line numbers', () => {
  const lines = fs.readFileSync(path.join(EXAMPLES, 'data', 'parts-charged.problems.tsv'), 'utf8').split('\n');
  assert.equal(lines[21], '');
  assert.equal((lines[23] ?? '').split('\t')[2], 'ABC');
});
test('a repeated serial points at the row it first appeared on', () => {
  const spec = loadSpec(path.join(SPECS, 'parts-charged.yaml'));
  const r = validateFile(path.join(EXAMPLES, 'data', 'parts-charged.problems.tsv'), spec, SPECS);
  assert.equal(r.errors.find((e) => e.rule === 'unique')?.problem, 'Column "serial" repeats the value on row 5.');
});
test('lookup values come from the lookup files next to the specs', () => {
  const lookups = loadLookups(loadSpec(path.join(SPECS, 'weekly-timesheet.yaml')), SPECS);
  assert.deepEqual([...(lookups.get('pay code') ?? [])].sort(), ['OT', 'REG', 'SICK', 'VAC']);
});

// ---- the runbooks ----
const read = (f: string) => fs.readFileSync(path.join(PKG, 'docs', f), 'utf8');
const RUNBOOKS = [
  {
    file: 'runbook-parts-charged.md', page: 'columns/parts-charged.md', data: 'parts-charged.problems.tsv', spec: 'parts-charged.yaml',
    // The Error Table sentences, quoted in the runbook. A fixed list: edit it on purpose.
    sentences: [
      'Column "part" is required but is empty.',
      'Column "description" is longer than 30 characters.',
      'Column "cost" must be a number.',
      'Column "install date" must be a real date written as YYYYMMDD.',
      'Column "cost code" is not in the lookup file cost-codes.csv (column code).',
      'Column "quantity" must not be zero.',
    ],
    extra: '',
  },
  {
    file: 'runbook-weekly-timesheet.md', page: 'columns/weekly-timesheet.md', data: 'weekly-timesheet.problems.csv', spec: 'weekly-timesheet.yaml',
    sentences: [
      'Column "hours" must be at most 24.',
      'Column "hours" must be at least 0.25.',
      'Column "date" must be a real date written as YYYY-MM-DD.',
      'Column "pay code" is not in the lookup file pay-codes.csv (column code).',
      'Column "job" is required but is empty.',
      'The row has 3 columns but the spec has 5.',
    ],
    // one short row, added in memory, so the sixth sentence is produced by the validator too
    extra: 'E1001,2026-03-02,8\n',
  },
];

for (const rb of RUNBOOKS) {
  test(`${rb.file} links its generated column page, and the page exists`, () => {
    assert.ok(read(rb.file).includes(`(${rb.page})`));
    assert.ok(fs.existsSync(path.join(PKG, 'docs', rb.page)));
  });
  test(`${rb.file} shows a scan-only command for its own sample file and spec`, () => {
    const text = read(rb.file);
    const cmd = text.split('\n').find((l) => l.startsWith('npm run check --'));
    assert.ok(cmd, 'a npm run check command');
    assert.match(cmd, /--scan-only/);
    assert.ok(cmd.includes(rb.data) && cmd.includes(rb.spec));
    assert.ok(fs.existsSync(path.join(EXAMPLES, 'data', rb.data)));
  });
  test(`${rb.file} has the template's headings in the template's order`, () => {
    const headings = (f: string) => read(f).split('\n').filter((l) => l.startsWith('## '));
    assert.deepEqual(headings(rb.file), headings('runbook-template.md'));
  });
  test(`${rb.file} has an Error Table of 6 rows quoting 6 listed sentences`, () => {
    const table = read(rb.file).split('## Error Table')[1]?.split('## Rollback')[0] ?? '';
    const rows = table.split('\n').filter((l) => l.startsWith('| `'));
    assert.equal(rows.length, 6);
    assert.deepEqual(rows.map((r) => r.split('|')[1]?.trim()), rb.sentences.map((s) => `\`${s}\``));
  });
  test(`${rb.file}: every sentence in the Error Table is printed by the validator on the sample file`, () => {
    const spec = loadSpec(path.join(SPECS, rb.spec));
    const d = spec.delimiter === 'comma' ? ',' : '\t';
    const text = fs.readFileSync(path.join(EXAMPLES, 'data', rb.data), 'utf8') + rb.extra;
    const printed = new Set(validateText(text, spec, d, loadLookups(spec, SPECS)).errors.map((e) => e.problem));
    for (const s of rb.sentences) assert.ok(printed.has(s), `not printed: ${s}`);
  });
  test(`${rb.file} names roles in Who To Call and holds no person's name`, () => {
    const who = read(rb.file).split('## Who To Call')[1]?.split('## Sign-Off')[0] ?? '';
    assert.match(who, /owner/);
    assert.doesNotMatch(who, /@|\b(Mr|Mrs|Ms|Dr)\b/);
  });
  test(`${rb.file} uses Title Case headings`, () => {
    for (const h of read(rb.file).split('\n').filter((l) => l.startsWith('#'))) {
      const words = h.replace(/^#+\s*/, '').replace(/^Import Runbook: /, '').split(' ');
      for (const w of words) assert.ok(/^[A-Z0-9]/.test(w) || ['A', 'To', 'And', 'Of', 'The', 'a', 'to', 'and', 'of', 'the'].includes(w), `${h}: ${w}`);
    }
  });
}
test('the template has the six required sections and a six-row Error Table', () => {
  const t = read('runbook-template.md');
  for (const h of ['Purpose And When To Use It', 'The Layout', 'Safe First Run', 'Error Table', 'Rollback', 'Who To Call', 'Sign-Off Checklist']) assert.ok(t.includes(`## ${h}\n`), h);
  const table = t.split('## Error Table')[1]?.split('## Rollback')[0] ?? '';
  assert.equal(table.split('\n').filter((l) => l.startsWith('| (sentence')).length, 6);
  assert.match(t, /--scan-only/);
});
test('no visible text in the docs calls the example problems planted', () => {
  for (const f of ['runbook-template.md', 'runbook-parts-charged.md', 'runbook-weekly-timesheet.md', '../README.md', '../TECHNICAL.md']) {
    const p = path.join(PKG, 'docs', f);
    if (fs.existsSync(p)) assert.doesNotMatch(fs.readFileSync(p, 'utf8'), /planted/i, f);
  }
});
