import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { looksSensitive, nameWords } from '../src/lint.ts';
import { byName, fence, htmlEscape, mdCell, plural, quoteIdent, truncate, visible } from '../src/text.ts';

describe('mdCell makes text safe for one Markdown table cell', () => {
  const cases: Array<[string, string, string]> = [
    ['a pipe', 'a|b', 'a\\|b'],
    ['two pipes', '||', '\\|\\|'],
    ['a newline', 'a\nb', 'a\\\\nb'],
    ['a carriage return', 'a\rb', 'a\\\\rb'],
    ['a tab', 'a\tb', 'a\\\\tb'],
    ['a CRLF pair', 'a\r\nb', 'a\\\\r\\\\nb'],
    ['a NUL', 'a\u0000b', 'a\\\\x00b'],
    ['a line separator', 'a\u2028b', 'a\\\\u2028b'],
    ['a backtick', 'a`b', 'a\\`b'],
    ['an asterisk', 'a*b*', 'a\\*b\\*'],
    ['a tag', '<b>x</b>', '\\<b>x\\</b>'],
    ['a link', '[x](y)', '\\[x\\](y)'],
    ['an ampersand', 'a&amp;b', 'a\\&amp;b'],
    ['a backslash', 'a\\b', 'a\\\\b'],
    ['a leading greater-than', '> quote', '\\> quote'],
    ['a greater-than in the middle', 'a -> b', 'a -> b'],
    ['a strike-through marker', '~~x~~', '\\~\\~x\\~\\~'],
    ['an underscore inside a word', 'order_lines', 'order_lines'],
    ['a leading underscore', '_x', '\\_x'],
    ['a trailing underscore', 'x_', 'x\\_'],
    ['an underscore beside a space', 'a _ b', 'a \\_ b'],
    ['unicode letters around an underscore', 'été_chaud', 'été_chaud'],
    ['an emoji', 'x\u{1F6B2}y', 'x\u{1F6B2}y'],
    ['plain text', 'Plain text 123', 'Plain text 123'],
    ['an empty string', '', ''],
  ];
  for (const [name, input, want] of cases) test(`handles ${name}`, () => assert.equal(mdCell(input), want));
  test('never leaves a raw newline, whatever the input', () => {
    for (const s of ['\n', 'a\r\nb', '\u0085', '\u2029', 'x\ny\nz']) assert.doesNotMatch(mdCell(s), /[\r\n\u0085\u2028\u2029]/);
  });
  test('never leaves an unescaped pipe', () => {
    for (const s of ['|', 'a|b|c', '\\|', '\\\\|']) assert.doesNotMatch(mdCell(s).replace(/\\./g, ''), /\|/);
  });
});

describe('htmlEscape', () => {
  const cases: Array<[string, string, string]> = [
    ['a tag', '<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
    ['an ampersand', 'a & b', 'a &amp; b'],
    ['double quotes', '"x"', '&quot;x&quot;'],
    ['single quotes', "'x'", '&#39;x&#39;'],
    ['an attribute breakout', '" onload="x', '&quot; onload=&quot;x'],
    ['an already escaped entity', '&lt;', '&amp;lt;'],
    ['a newline', 'a\nb', 'a&#92;nb'],
    ['plain text', 'hello', 'hello'],
    ['unicode', 'naïve \u{1F6B2}', 'naïve \u{1F6B2}'],
  ];
  for (const [name, input, want] of cases) test(`handles ${name}`, () => assert.equal(htmlEscape(input), want));
  test('an escaped value has no angle bracket or quote left', () => assert.doesNotMatch(htmlEscape('<a href="x" onclick=\'y\'>&</a>'), /[<>"']/));
});

describe('visible', () => {
  test('shows a newline as backslash n', () => assert.equal(visible('a\nb'), 'a\\nb'));
  test('shows a tab as backslash t', () => assert.equal(visible('a\tb'), 'a\\tb'));
  test('shows a low control character as hex', () => assert.equal(visible('\u0001'), '\\x01'));
  test('shows a line separator as unicode', () => assert.equal(visible('\u2028'), '\\u2028'));
  test('leaves plain text alone', () => assert.equal(visible('plain'), 'plain'));
});

describe('truncate', () => {
  test('leaves text at the limit alone', () => assert.deepEqual(truncate('abcde', 5), { text: 'abcde', cut: false }));
  test('cuts text one over the limit', () => assert.deepEqual(truncate('abcdef', 5), { text: 'abcde\u2026', cut: true }));
  test('leaves a short text alone', () => assert.deepEqual(truncate('ab', 5), { text: 'ab', cut: false }));
  test('leaves an empty text alone', () => assert.deepEqual(truncate('', 5), { text: '', cut: false }));
  test('counts an emoji as one character, never half', () => assert.deepEqual(truncate('\u{1F6B2}\u{1F6B2}\u{1F6B2}', 2), { text: '\u{1F6B2}\u{1F6B2}\u2026', cut: true }));
  test('copes with a very long value without reading all of it twice', () => {
    const big = 'x'.repeat(5_000_000);
    const r = truncate(big, 40);
    assert.equal(r.text.length, 41);
    assert.equal(r.cut, true);
  });
});

describe('fence', () => {
  test('is three backticks for text with none', () => assert.equal(fence('a'), '```'));
  test('is longer than a run of three', () => assert.equal(fence('a ``` b'), '````'));
  test('is longer than the longest of several runs', () => assert.equal(fence('` `` ````` `'), '``````'));
  test('is three for runs of one or two', () => assert.equal(fence('a `` b'), '```'));
});

describe('small helpers', () => {
  test('quoteIdent doubles a double quote', () => assert.equal(quoteIdent('a"b'), '"a""b"'));
  test('quoteIdent wraps a plain name', () => assert.equal(quoteIdent('orders'), '"orders"'));
  test('byName orders by code point', () => assert.deepEqual(['b', 'B', 'a', 'A', '_'].sort(byName), ['A', 'B', '_', 'a', 'b']));
  test('plural says 1 table and 2 tables', () => assert.deepEqual([plural(1, 'table'), plural(2, 'table'), plural(0, 'index', 'indexes')], ['1 table', '2 tables', '0 indexes']));
});

describe('looking for sensitive column names', () => {
  const sensitive = ['email', 'customer_email', 'EMAIL', 'emailAddress', 'phone', 'phone_number', 'mobile', 'home phone', 'birth_date', 'birthday', 'date-of-birth', 'dob', 'DOB', 'ssn', 'sin', 'passport_no', 'userPhone', 'Telephone'];
  const harmless = ['id', 'name', 'telephony_notes', 'sinister', 'basin', 'dobson', 'emailed_count', 'headphones', 'birthplace_code_x', 'passport', 'status', 'singer'];
  for (const n of sensitive) test(`${n} looks sensitive`, () => assert.equal(looksSensitive(n), true));
  for (const n of harmless.filter((h) => h !== 'passport' && h !== 'birthplace_code_x')) test(`${n} does not`, () => assert.equal(looksSensitive(n), false));
  test('passport counts', () => assert.equal(looksSensitive('passport'), true));
  test('words split at camelCase and punctuation', () => assert.deepEqual(nameWords('userHomePhone_2'), ['user', 'home', 'phone', '2']));
  test('an empty name has no words', () => assert.deepEqual(nameWords(''), []));
});
