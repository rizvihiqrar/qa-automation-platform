import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CsvError, escapeCell, guardFormula, parseCsv, toCsv } from '../src/csv.ts';

describe('csv', () => {
  test('reads a header and rows', () => assert.deepEqual(parseCsv('a,b\n1,2\n'), { columns: ['a', 'b'], rows: [['1', '2']] }));
  test('reads CRLF', () => assert.deepEqual(parseCsv('a,b\r\n1,2\r\n').rows, [['1', '2']]));
  test('drops a byte order mark', () => assert.deepEqual(parseCsv('\ufeffa\n1').columns, ['a']));
  test('reads quoted commas and doubled quotes', () => assert.deepEqual(parseCsv('a,b\n"x,y","say ""hi"""\n').rows, [['x,y', 'say "hi"']]));
  test('reads a line break inside quotes', () => assert.deepEqual(parseCsv('a\n"x\ny"\n').rows, [['x\ny']]));
  test('skips blank lines', () => assert.equal(parseCsv('a\n\n1\n\n').rows.length, 1));
  test('refuses an unclosed quote', () => assert.throws(() => parseCsv('a\n"x'), CsvError));
  test('refuses an empty file', () => assert.throws(() => parseCsv(''), /no header/));
  test('refuses a row with too many values', () => assert.throws(() => parseCsv('a,b\n1,2,3'), /3 values/));
  test('refuses a row with too few values', () => assert.throws(() => parseCsv('a,b\n1'), /1 values/));
  test('text right after a closing quote is an error', () => assert.throws(() => parseCsv('a,b\n"Cut off"ledger,x\n'), /closing quote is followed by "l"/));
  test('a quote in the middle of an unquoted value is an error', () => assert.throws(() => parseCsv('a,b\nSay "hi",x\n'), /quote appears in the middle/));
  test('a quote at the end of an unquoted value is an error', () => assert.throws(() => parseCsv('a\nabc"\n'), CsvError));
  test('a space after a closing quote is an error', () => assert.throws(() => parseCsv('a,b\n"x" ,y\n'), CsvError));
  test('a closing quote before a comma, a line break or the end of the file is fine', () => { assert.deepEqual(parseCsv('a,b\n"x",y\n').rows, [['x', 'y']]); assert.deepEqual(parseCsv('a\r\n"x"\r\n').rows, [['x']]); assert.deepEqual(parseCsv('a\n"x"').rows, [['x']]); });
  test('an empty quoted value and doubled quotes still parse', () => { assert.deepEqual(parseCsv('a,b\n"",""""\n').rows, [['', '"']]); });
  for (const t of ['=1+1', '+1', '@SUM(A1)', '-cmd']) test(`guards ${t}`, () => assert.equal(guardFormula(t), `'${t}`));
  test('leaves a negative number alone', () => assert.equal(guardFormula('-12.5'), '-12.5'));
  test('leaves normal text alone', () => assert.equal(guardFormula('Reconcile'), 'Reconcile'));
  test('escapes commas and quotes', () => { assert.equal(escapeCell('a,b'), '"a,b"'); assert.equal(escapeCell('a"b'), '"a""b"'); assert.equal(escapeCell('ab'), 'ab'); });
  test('toCsv writes a guarded row', () => assert.equal(toCsv(['a'], [{ a: '=x' }]), "a\r\n'=x\r\n"));
  test('toCsv writes null as blank', () => assert.equal(toCsv(['a', 'b'], [{ a: null, b: 2 }]), 'a,b\r\n,2\r\n'));
});
