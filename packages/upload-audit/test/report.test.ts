import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatReport, formatTable, problemCount } from '../src/report.ts';
import type { QueryResult } from '../src/runner.ts';

const result = (over: Partial<QueryResult>): QueryResult => ({ name: 'q', title: 'Q Title', kind: 'problem', finds: 'Finds it.', why: 'w', limits: '', columns: ['ref', 'a'], rows: [], ...over });

describe('the console table', () => {
  test('pads each column to its widest cell', () => {
    const t = formatTable(['a', 'bb'], [{ a: 'long value', bb: 1 }, { a: 'x', bb: 22 }]).split('\n');
    assert.deepEqual(t, ['a           bb', '----------  --', 'long value  1', 'x           22']);
  });
  test('shows a header and rule even with no rows', () => assert.deepEqual(formatTable(['a'], []).split('\n'), ['a', '-']));
  test('null is shown as an empty cell', () => assert.equal(formatTable(['a', 'b'], [{ a: null, b: 'x' }]).split('\n')[2], '   x'));
  test('a long value is cut with three dots', () => {
    const cell = formatTable(['a'], [{ a: 'x'.repeat(60) }]).split('\n')[2] as string;
    assert.equal(cell.length, 38);
    assert.ok(cell.endsWith('...'));
  });
  test('a line break in a value becomes a space', () => assert.equal(formatTable(['a'], [{ a: 'one\ntwo' }]).split('\n')[2], 'one two'));
  test('lines carry no trailing spaces', () => {
    for (const line of formatTable(['a', 'b'], [{ a: 'x', b: '' }]).split('\n')) assert.equal(line, line.trimEnd());
  });
});

describe('the report', () => {
  test('a problem check with nothing says none found', () => assert.match(formatReport([result({})]), /Q Title: none found/));
  test('a problem check with rows says how many and shows a table without the ref column', () => {
    const out = formatReport([result({ rows: [{ ref: 'k1', a: 'alpha' }, { ref: 'k2', a: 'beta' }] })]);
    assert.match(out, /Q Title: 2 found\. Finds it\./);
    assert.match(out, /alpha/);
    assert.ok(!/k1/.test(out));
  });
  test('a summary is one line that points at the CSV', () => {
    assert.match(formatReport([result({ kind: 'summary', name: 'usage', rows: [{ a: 1 }] })]), /Q Title: 1 row \(summary, see usage\.csv\)/);
  });
  test('the last line counts problems and checks', () => {
    const out = formatReport([result({ name: 'a', rows: [{ ref: '1', a: 'x' }] }), result({ name: 'b' }), result({ name: 'c', kind: 'summary', rows: [{ a: 1 }, { a: 2 }] })]);
    assert.match(out, /Ran 3 queries: 1 problems in 1 of 2 problem checks\./);
    assert.match(out, /\n {2}a: 1$/);
  });
  test('one query is not plural', () => assert.match(formatReport([result({})]), /Ran 1 query: 0 problems in 0 of 1 problem checks\./));
  test('problemCount ignores summaries', () => {
    assert.equal(problemCount([result({ rows: [{ ref: '1', a: 1 }, { ref: '2', a: 2 }] }), result({ kind: 'summary', rows: [{ a: 1 }] })]), 2);
  });
  test('problemCount of nothing is 0', () => assert.equal(problemCount([]), 0));
});
