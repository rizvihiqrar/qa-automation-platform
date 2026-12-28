import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CsvError, escapeCell, guardFormula, parseCsv, toCsv, unguardFormula } from '../src/csv.ts';

describe('writing CSV', () => {
  test('a plain row', () => assert.equal(toCsv(['a', 'b'], [{ a: 'x', b: 2 }]), 'a,b\r\nx,2\r\n'));
  test('only a header when there are no rows', () => assert.equal(toCsv(['a', 'b'], []), 'a,b\r\n'));
  test('a comma is quoted', () => assert.equal(escapeCell('a,b'), '"a,b"'));
  test('a quote is doubled and quoted', () => assert.equal(escapeCell('say "hi"'), '"say ""hi"""'));
  test('a line break is quoted', () => assert.equal(escapeCell('a\nb'), '"a\nb"'));
  test('a carriage return is quoted', () => assert.equal(escapeCell('a\rb'), '"a\rb"'));
  test('text with nothing special is left alone', () => assert.equal(escapeCell('plain text'), 'plain text'));
  test('null becomes an empty cell', () => assert.equal(toCsv(['a'], [{ a: null }]), 'a\r\n\r\n'));
  test('a missing key becomes an empty cell', () => assert.equal(toCsv(['a', 'b'], [{ a: 1 }]), 'a,b\r\n1,\r\n'));
  test('zero is written as 0, not empty', () => assert.equal(toCsv(['a'], [{ a: 0 }]), 'a\r\n0\r\n'));
  test('a big whole number keeps all digits', () => assert.equal(toCsv(['a'], [{ a: 12345678901234n }]), 'a\r\n12345678901234\r\n'));
  test('a decimal keeps its point', () => assert.equal(toCsv(['a'], [{ a: 26.3 }]), 'a\r\n26.3\r\n'));
  test('the header is escaped too', () => assert.equal(toCsv(['a,b'], []), '"a,b"\r\n'));
  test('binary is written as hex', () => assert.equal(toCsv(['a'], [{ a: new Uint8Array([1, 255]) }]), 'a\r\n01ff\r\n'));
  test('column order follows the list, not the row', () => assert.equal(toCsv(['b', 'a'], [{ a: 1, b: 2 }]), 'b,a\r\n2,1\r\n'));
});

describe('spreadsheet formulas are defused', () => {
  for (const [input, out] of [['=SUM(A1)', "'=SUM(A1)"], ['+1+1', "'+1+1"], ['@cmd', "'@cmd"], ['-cmd', "'-cmd"], ['\tx', "'\tx"], ['-', "'-"]] as const) {
    test(`${JSON.stringify(input)} gets a leading apostrophe`, () => assert.equal(guardFormula(input), out));
  }
  test('a negative number written as text is left alone', () => assert.equal(guardFormula('-5'), '-5'));
  test('a negative decimal written as text is left alone', () => assert.equal(guardFormula('-5.25'), '-5.25'));
  test('a real negative number is never touched', () => assert.equal(toCsv(['a'], [{ a: -2 }]), 'a\r\n-2\r\n'));
  test('an equals sign in the middle is fine', () => assert.equal(guardFormula('a=b'), 'a=b'));
  test('the guard is applied when writing', () => assert.equal(toCsv(['a'], [{ a: '=1+1' }]), "a\r\n'=1+1\r\n"));
});

describe('reading CSV', () => {
  test('header and rows', () => assert.deepEqual(parseCsv('a,b\r\n1,2\r\n3,4\r\n'), { columns: ['a', 'b'], rows: [['1', '2'], ['3', '4']] }));
  test('plain line feeds work too', () => assert.deepEqual(parseCsv('a\n1\n').rows, [['1']]));
  test('no final line break is fine', () => assert.deepEqual(parseCsv('a,b\n1,2').rows, [['1', '2']]));
  test('a quoted comma stays in the cell', () => assert.deepEqual(parseCsv('a\n"x,y"\n').rows, [['x,y']]));
  test('a doubled quote becomes one', () => assert.deepEqual(parseCsv('a\n"say ""hi"""\n').rows, [['say "hi"']]));
  test('a line break inside quotes stays in the cell', () => assert.deepEqual(parseCsv('a,b\n"x\ny",2\n').rows, [['x\ny', '2']]));
  test('an empty last cell is kept', () => assert.deepEqual(parseCsv('a,b\n1,\n').rows, [['1', '']]));
  test('an empty first cell is kept', () => assert.deepEqual(parseCsv('a,b\n,2\n').rows, [['', '2']]));
  test('only a header gives no rows', () => assert.deepEqual(parseCsv('a,b\r\n'), { columns: ['a', 'b'], rows: [] }));
  test('a byte order mark is dropped', () => assert.deepEqual(parseCsv('\ufeffa\n1\n').columns, ['a']));
  test('an empty file has no header', () => assert.throws(() => parseCsv(''), CsvError));
  test('an unclosed quote is an error', () => assert.throws(() => parseCsv('a\n"oops\n'), /never closed/));
  test('a short row is an error that names the row', () => assert.throws(() => parseCsv('a,b\n1\n'), /row 2 has 1 values/));
  test('a long row is an error', () => assert.throws(() => parseCsv('a,b\n1,2,3\n'), /row 2 has 3/));
  test('what toCsv writes, parseCsv reads back', () => {
    const rows = [{ a: 'x,y', b: 'say "hi"\nthere', c: null }, { a: '', b: 'plain', c: 5 }];
    const back = parseCsv(toCsv(['a', 'b', 'c'], rows));
    assert.deepEqual(back.rows, [['x,y', 'say "hi"\nthere', ''], ['', 'plain', '5']]);
  });
});

describe('reversing the formula guard', () => {
  for (const v of ['=SUM(A1)', '+1+1', '@cmd', '-cmd', '\tx', '-', '-TEST', '@crew']) {
    test(`${JSON.stringify(v)} survives guard then unguard`, () => assert.equal(unguardFormula(guardFormula(v)), v));
  }
  test('text with no leading apostrophe is untouched', () => assert.equal(unguardFormula('plain'), 'plain'));
  test('an apostrophe before ordinary text is kept', () => assert.equal(unguardFormula("'hello"), "'hello"));
  test('an apostrophe before a negative number is kept', () => assert.equal(unguardFormula("'-5"), "'-5"));
  test('only one apostrophe is removed', () => assert.equal(unguardFormula("''=x"), "''=x"));
});
