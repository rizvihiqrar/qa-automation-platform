import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CsvError, escapeCell, guardFormula, parseCsv, toCsv } from '../src/csv.ts';

describe('writing CSV', () => {
  test('a plain row', () => assert.equal(toCsv(['a', 'b'], [{ a: 'x', b: 2 }]), 'a,b\r\nx,2\r\n'));
  test('only a header when there are no rows', () => assert.equal(toCsv(['a', 'b'], []), 'a,b\r\n'));
  test('a comma is quoted', () => assert.equal(escapeCell('a,b'), '"a,b"'));
  test('a quote is doubled and quoted', () => assert.equal(escapeCell('say "hi"'), '"say ""hi"""'));
  test('a line break is quoted', () => assert.equal(escapeCell('a\nb'), '"a\nb"'));
  test('null becomes an empty cell', () => assert.equal(toCsv(['a'], [{ a: null }]), 'a\r\n\r\n'));
  test('a missing key becomes an empty cell', () => assert.equal(toCsv(['a', 'b'], [{ a: 1 }]), 'a,b\r\n1,\r\n'));
  test('zero is written as 0, not empty', () => assert.equal(toCsv(['a'], [{ a: 0 }]), 'a\r\n0\r\n'));
  test('column order follows the list, not the row', () => assert.equal(toCsv(['b', 'a'], [{ a: 1, b: 2 }]), 'b,a\r\n2,1\r\n'));
});

describe('spreadsheet formulas are defused', () => {
  for (const [input, out] of [['=SUM(A1)', "'=SUM(A1)"], ['+1+1', "'+1+1"], ['@cmd', "'@cmd"], ['-cmd', "'-cmd"], ['\tx', "'\tx"]] as const) {
    test(`${JSON.stringify(input)} gets a leading apostrophe`, () => assert.equal(guardFormula(input), out));
  }
  test('a negative number written as text is left alone', () => assert.equal(guardFormula('-5'), '-5'));
  test('an equals sign in the middle is fine', () => assert.equal(guardFormula('a=b'), 'a=b'));
  test('the guard is applied when writing a vendor name', () => assert.equal(toCsv(['name'], [{ name: '=cmd|x' }]), "name\r\n'=cmd|x\r\n"));
  test('a real negative number is never touched', () => assert.equal(toCsv(['a'], [{ a: -2 }]), 'a\r\n-2\r\n'));
});

describe('reading CSV', () => {
  test('header and rows', () => assert.deepEqual(parseCsv('a,b\r\n1,2\r\n3,4\r\n'), { columns: ['a', 'b'], rows: [['1', '2'], ['3', '4']] }));
  test('CRLF and LF read the same', () => assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'), parseCsv('a,b\n1,2\n')));
  test('a lone carriage return ends a row', () => assert.deepEqual(parseCsv('a\r1\r2').rows, [['1'], ['2']]));
  test('no final line break is fine', () => assert.deepEqual(parseCsv('a,b\n1,2').rows, [['1', '2']]));
  test('a quoted comma stays in the cell', () => assert.deepEqual(parseCsv('a,b\n"Smith, Jo",2\n').rows, [['Smith, Jo', '2']]));
  test('a doubled quote becomes one', () => assert.deepEqual(parseCsv('a\n"say ""hi"""\n').rows, [['say "hi"']]));
  test('a line break inside quotes stays in the cell', () => assert.deepEqual(parseCsv('a,b\n"x\ny",2\n').rows, [['x\ny', '2']]));
  test('a CRLF inside quotes stays in the cell', () => assert.deepEqual(parseCsv('a,b\r\n"x\r\ny",2\r\n').rows, [['x\r\ny', '2']]));
  test('an empty last cell is kept', () => assert.deepEqual(parseCsv('a,b\n1,\n').rows, [['1', '']]));
  test('an empty first cell is kept', () => assert.deepEqual(parseCsv('a,b\n,2\n').rows, [['', '2']]));
  test('only a header gives no rows', () => assert.deepEqual(parseCsv('a,b\r\n'), { columns: ['a', 'b'], rows: [] }));
  test('a byte order mark is dropped from the first column name', () => assert.deepEqual(parseCsv('\ufeffa,b\n1,2\n').columns, ['a', 'b']));
  test('a byte order mark with CRLF and quotes', () => assert.deepEqual(parseCsv('\ufeff"a","b"\r\n"1","2"\r\n'), { columns: ['a', 'b'], rows: [['1', '2']] }));
  test('blank lines are skipped, in the middle and at the end', () => assert.deepEqual(parseCsv('a,b\n1,2\n\n3,4\n\n\n').rows, [['1', '2'], ['3', '4']]));
  test('a blank line before the header is skipped', () => assert.deepEqual(parseCsv('\n\na,b\n1,2\n').columns, ['a', 'b']));
  test('an empty file has no header', () => assert.throws(() => parseCsv(''), CsvError));
  test('a file of only blank lines has no header', () => assert.throws(() => parseCsv('\r\n\r\n'), /no header row/));
  test('a file of only a byte order mark has no header', () => assert.throws(() => parseCsv('\ufeff'), /no header row/));
  test('an unclosed quote is an error', () => assert.throws(() => parseCsv('a\n"oops\n'), /never closed/));
  test('a short row is an error that names the row', () => assert.throws(() => parseCsv('a,b\n1\n'), /a row has 1 values, the header has 2 \(row starts with "1"\)/));
  test('a long row is an error', () => assert.throws(() => parseCsv('a,b\n1,2,3\n'), /has 3 values/));
  test('what toCsv writes, parseCsv reads back', () => {
    const rows = [{ a: 'x,y', b: 'say "hi"\nthere' }, { a: '', b: 'plain' }];
    assert.deepEqual(parseCsv(toCsv(['a', 'b'], rows)).rows, [['x,y', 'say "hi"\nthere'], ['', 'plain']]);
  });
});
