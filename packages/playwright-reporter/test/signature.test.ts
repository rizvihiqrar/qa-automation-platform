import test from 'node:test';
import assert from 'node:assert/strict';
import { firstLine, hintFor, signatureOf } from '../src/signature.ts';

test('numbers, quoted values, ids and paths are replaced so one cause has one signature', () => {
  assert.equal(signatureOf('Error: Timeout 5000ms exceeded.'), 'Timeout <n>ms exceeded.');
  assert.equal(signatureOf('Timeout 30000ms exceeded.'), signatureOf('Timeout 250ms exceeded.'));
  assert.equal(signatureOf(`locator.click: element "#buy-41" not found`), signatureOf(`locator.click: element "#buy-97" not found`));
  assert.equal(signatureOf('Request 3f2b8c1e-1111-4222-8333-444455556666 failed'), 'Request <id> failed');
  assert.equal(signatureOf('Cannot read file C:\\work\\tests\\a.spec.ts:12:5'), 'Cannot read file <path>');
});

test('different causes keep different signatures', () => {
  assert.notEqual(signatureOf('expect(received).toBe(expected)'), signatureOf('expect(received).toEqual(expected)'));
  assert.notEqual(signatureOf('Timeout 5ms exceeded'), signatureOf('strict mode violation'));
});

test('colour codes and leading blank lines are ignored; an empty message has an empty signature', () => {
  assert.equal(firstLine('\n\n  \u001b[31mError: boom\u001b[39m\nsecond line'), 'Error: boom');
  assert.equal(signatureOf('\u001b[31mError: boom 7\u001b[39m'), 'boom <n>');
  assert.equal(signatureOf(''), '');
});

test('the Received line tells apart two failures that begin with the same words', () => {
  const hidden = 'expect(locator).toBeVisible() failed\n\nLocator: #a\nExpected: visible\nReceived: hidden';
  const missing = 'expect(locator).toBeVisible() failed\n\nLocator: #b\nExpected: visible\nReceived: <element(s) not found>';
  assert.notEqual(signatureOf(hidden), signatureOf(missing));
  assert.equal(signatureOf('expect(received).toBe(expected)\n\nExpected: 42\nReceived: 41'), signatureOf('expect(received).toBe(expected)\n\nExpected: 8\nReceived: 7'));
});

test('the Expected line is used when there is no Received line', () => {
  assert.notEqual(signatureOf('expect(x).toHaveText failed\nExpected: "a"'), signatureOf('expect(x).toHaveText failed\nExpected pattern: /b/'));
});

test('text before a file name is not swallowed into the path', () => {
  assert.equal(signatureOf('Timeout/retry exceeded in helpers.ts:5'), 'Timeout/retry exceeded in helpers.ts:<n>');
  assert.equal(signatureOf('Failed at /home/ci/my tests/a.spec.ts:9:3'), 'Failed at /home/ci/my <path>');
});

test('a long message is cut to 160 characters', () => {
  assert.equal(signatureOf('x'.repeat(500)).length, 160);
});

test('every kind of failure gets its own hint, and an unknown one says so', () => {
  assert.match(hintFor('strict mode violation: getByRole resolved to 2 elements'), /more than one element/);
  assert.match(hintFor('Test timeout of 30000ms exceeded.'), /wait ran out/);
  assert.match(hintFor('Error: element not found'), /not on the page/);
  assert.match(hintFor('net::ERR_CONNECTION_REFUSED at http://x'), /could not be reached/);
  assert.match(hintFor('expect(received).toBe(expected)'), /not what the test expected/);
  assert.match(hintFor('something odd'), /No hint/);
});

test('strict mode wins over a timeout in the same message', () => {
  assert.match(hintFor('strict mode violation after timeout exceeded'), /more than one element/);
});
