import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { headerProblems, loadSpec, parseDateFormat, parseSpecText, SpecError, validateSpec } from '../src/spec.ts';
import { loadLookups } from '../src/validate.ts';
import { EXAMPLES, specOf, tempDir } from './helpers.ts';

const problemsOf = (raw: unknown): string[] => {
  try {
    validateSpec(raw);
  } catch (err) {
    if (err instanceof SpecError) return err.problems;
    throw err;
  }
  return [];
};
const withColumn = (c: Record<string, unknown>) => ({ name: 'S', columns: [{ name: 'a', ...c }] });

test('a minimal spec loads with defaults', () => {
  const spec = validateSpec({ name: 'S', columns: [{ name: 'a' }] });
  assert.deepEqual(spec.columns[0], { name: 'a', required: false, type: 'text', notZero: false, unique: false });
  assert.equal(spec.delimiter, 'tab');
});
test('a YAML spec and the same spec as JSON load into the same shape', () => {
  const yaml = parseSpecText('name: S\ncolumns:\n  - name: a\n    type: number\n    min: 1\n    max: 5\n    oneOf: [1, 2]\n', '.yaml');
  const json = parseSpecText('{"name":"S","columns":[{"name":"a","type":"number","min":1,"max":5,"oneOf":["1","2"]}]}', '.json');
  assert.deepEqual(yaml, json);
});
test('.yml is read as YAML', () => {
  assert.equal(parseSpecText('name: S\ncolumns: [{name: a}]', '.yml').columns.length, 1);
});
test('a JSON spec may start with a byte order mark', () => {
  assert.equal(parseSpecText('\uFEFF{"name":"S","columns":[{"name":"a"}]}', '.json').name, 'S');
});
test('Y and N stay text in YAML, not true and false', () => {
  const spec = parseSpecText('name: S\ncolumns:\n  - name: a\n    oneOf: [Y, N]\n', '.yaml');
  assert.deepEqual(spec.columns[0]?.oneOf, ['Y', 'N']);
});
test('both example specs load', () => {
  for (const f of ['parts-charged.yaml', 'weekly-timesheet.yaml']) assert.ok(loadSpec(path.join(EXAMPLES, 'specs', f)).columns.length >= 5);
});
test('the parts spec has 14 columns and the timesheet spec 5', () => {
  assert.equal(loadSpec(path.join(EXAMPLES, 'specs', 'parts-charged.yaml')).columns.length, 14);
  assert.equal(loadSpec(path.join(EXAMPLES, 'specs', 'weekly-timesheet.yaml')).columns.length, 5);
});

test('a spec with no name is refused', () => {
  assert.deepEqual(problemsOf({ columns: [{ name: 'a' }] }), ['The spec has no name.']);
  assert.deepEqual(problemsOf({ name: '  ', columns: [{ name: 'a' }] }), ['The spec has no name.']);
});
test('a column with no name is refused', () => {
  assert.deepEqual(problemsOf({ name: 'S', columns: [{ type: 'text' }] }), ['Column 1 has no name.']);
});
test('a spec with no columns is refused', () => {
  assert.match(problemsOf({ name: 'S', columns: [] })[0] ?? '', /at least one column/);
  assert.match(problemsOf({ name: 'S' })[0] ?? '', /at least one column/);
});
test('duplicate column names are refused', () => {
  assert.deepEqual(problemsOf({ name: 'S', columns: [{ name: 'a' }, { name: 'a' }] }), ['Column "a" appears twice in the spec.']);
});
test('an unknown rule is refused and named', () => {
  assert.deepEqual(problemsOf(withColumn({ maxLenght: 5 })), ['Column "a" has an unknown rule "maxLenght".']);
});
test('an unknown setting at the top is refused', () => {
  assert.deepEqual(problemsOf({ name: 'S', colums: [], columns: [{ name: 'a' }] }), ['Unknown spec setting "colums".']);
});
test('an unknown type is refused', () => {
  assert.match(problemsOf(withColumn({ type: 'money' }))[0] ?? '', /unknown type "money"/);
});
test('min greater than max is refused', () => {
  assert.deepEqual(problemsOf(withColumn({ type: 'number', min: 5, max: 1 })), ['Column "a": min (5) is greater than max (1).']);
});
test('min equal to max is allowed', () => {
  assert.deepEqual(problemsOf(withColumn({ type: 'number', min: 5, max: 5 })), []);
});
test('min and max on a text column are refused', () => {
  assert.equal(problemsOf(withColumn({ min: 1 })).length, 1);
  assert.equal(problemsOf(withColumn({ type: 'date', max: 1 })).length, 1);
});
test('min that is not a number is refused', () => {
  assert.match(problemsOf(withColumn({ type: 'number', min: '1' }))[0] ?? '', /"min" must be a number/);
});
test('notZero on a text column is refused', () => {
  assert.match(problemsOf(withColumn({ notZero: true }))[0] ?? '', /notZero/);
});
for (const bad of ['YYYYMM', 'YYYYMMDDHH', 'YYYY-MM', 'YYYY-MM/DD', 'yyyymmdd', 'YYYYYYYY', 'DDDDMMYY', 'YYYY MM DD', '']) {
  test(`a bad dateFormat "${bad}" is refused`, () => {
    assert.match(problemsOf(withColumn({ type: 'date', dateFormat: bad }))[0] ?? '', /dateFormat/);
  });
}
for (const good of ['YYYYMMDD', 'YYYY-MM-DD', 'DD/MM/YYYY', 'MM.DD.YYYY', 'DDMMYYYY']) {
  test(`dateFormat "${good}" is accepted`, () => {
    assert.deepEqual(problemsOf(withColumn({ type: 'date', dateFormat: good })), []);
    assert.ok(parseDateFormat(good));
  });
}
test('dateFormat on a non-date column is refused', () => {
  assert.match(problemsOf(withColumn({ dateFormat: 'YYYYMMDD' }))[0] ?? '', /only applies to date columns/);
});
test('maxLength must be a whole number of at least 1', () => {
  for (const bad of [0, -1, 1.5, '5']) assert.equal(problemsOf(withColumn({ maxLength: bad })).length, 1, String(bad));
});
test('oneOf must be a non-empty list of plain values', () => {
  for (const bad of [[], 'J', [{ a: 1 }], [['x']]]) assert.equal(problemsOf(withColumn({ oneOf: bad })).length, 1);
});
test('a lookup needs a file and a column, nothing else', () => {
  for (const bad of ['codes.csv', { file: 'x' }, { column: 'x' }, { file: 'x', column: 'y', extra: 1 }, { file: '', column: 'y' }]) {
    assert.equal(problemsOf(withColumn({ lookup: bad })).length, 1);
  }
});
test('yes/no flags must be true or false', () => {
  for (const flag of ['required', 'unique']) assert.equal(problemsOf(withColumn({ [flag]: 'yes' })).length, 1);
});
test('every problem is listed at once, not just the first', () => {
  const p = problemsOf({ name: '', columns: [{ name: 'a', type: 'zzz', maxLength: 0 }, { name: 'a' }] });
  assert.ok(p.length >= 4, p.join('|'));
});
test('a spec of 100 columns is accepted and 101 is refused', () => {
  const cols = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `c${i}` }));
  assert.deepEqual(problemsOf({ name: 'S', columns: cols(100) }), []);
  assert.match(problemsOf({ name: 'S', columns: cols(101) })[0] ?? '', /limit is 100/);
});
test('a spec that is not a mapping is refused', () => {
  for (const bad of [null, 5, 'x', [], undefined]) assert.equal(problemsOf(bad).length, 1);
});

test('YAML that does not parse is a SpecError that names the format', () => {
  assert.throws(() => parseSpecText('name: [unclosed', '.yaml'), (e: unknown) => e instanceof SpecError && /not valid YAML/.test(e.message));
});
test('JSON that does not parse is a SpecError that names the format', () => {
  assert.throws(() => parseSpecText('{nope', '.json'), (e: unknown) => e instanceof SpecError && /not valid JSON/.test(e.message));
});
test('a spec file with another extension is refused', () => {
  assert.throws(() => parseSpecText('name: S', '.txt'), /\.yaml, \.yml or \.json/);
});
test('a missing spec file is a SpecError', () => {
  assert.throws(() => loadSpec('/nonexistent/spec.yaml'), /Cannot read the spec file/);
});

test('the header must match the spec in names and order', () => {
  const spec = specOf({ name: 'a' }, { name: 'b' });
  assert.deepEqual(headerProblems(spec, ['a', 'b']), []);
  assert.deepEqual(headerProblems(spec, [' a ', 'b']), []);
  assert.match(headerProblems(spec, ['b', 'a'])[0] ?? '', /does not match/);
  assert.match(headerProblems(spec, ['b', 'a'])[1] ?? '', /column 1: expected "a", found "b"/);
  assert.match(headerProblems(spec, ['a'])[0] ?? '', /expected 2 columns .* found 1/);
});

test('a lookup file is read relative to the spec', () => {
  const spec = loadSpec(path.join(EXAMPLES, 'specs', 'parts-charged.yaml'));
  const lookups = loadLookups(spec, path.join(EXAMPLES, 'specs'));
  assert.ok(lookups.get('cost code')?.has('C10'));
  assert.equal(lookups.get('cost code')?.has('C99'), false);
});
test('a missing lookup file or column is a SpecError', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'codes.csv'), 'code,meaning\nA,x\n');
  const spec = (file: string, column: string) => specOf({ name: 'a', lookup: { file, column } });
  assert.throws(() => loadLookups(spec('nope.csv', 'code'), dir), /cannot read the lookup file/);
  assert.throws(() => loadLookups(spec('codes.csv', 'zzz'), dir), /no column "zzz"/);
  assert.ok(loadLookups(spec('codes.csv', 'code'), dir).get('a')?.has('A'));
});
