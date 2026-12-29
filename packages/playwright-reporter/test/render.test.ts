import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.ts';
import type { TestRecord } from '../src/analyze.ts';
import { renderHtml } from '../src/render.ts';

const failing = (id: string, error: string): TestRecord => ({ id, title: id, file: 'a.ts', project: '', outcome: 'failed', duration: 10, attempts: [{ status: 'failed', duration: 10, error }] });

test('the page leads with the verdict in words and shows the totals', () => {
  const html = renderHtml(analyze([failing('t', 'boom')]));
  assert.match(html, /role="status">Verdict: Fail</);
  assert.match(html, /Total 1/);
  assert.ok(html.indexOf('Verdict') < html.indexOf('Failures By Cause'));
});

test('test names and error text are escaped, so a page cannot be written by a test', () => {
  const html = renderHtml(analyze([failing('<script>alert(1)</script>', '<img src=x onerror=alert(2)>')]));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /&#60;script&#62;/);
});

test('the page is one file: it loads nothing from anywhere', () => {
  const html = renderHtml(analyze([failing('t', 'boom')]));
  assert.ok(!/(src|href)=/.test(html));
  assert.ok(!/@import|url\(/.test(html));
});

test('an empty run says so in plain words, for failures, flaky tests and the first run', () => {
  const html = renderHtml(analyze([]));
  assert.match(html, /No failures\./);
  assert.match(html, /No flaky tests\./);
  assert.match(html, /first run in the history/);
  assert.match(html, /Verdict: Pass</);
});

test('an early end is said in words under the verdict', () => {
  const html = renderHtml(analyze([], [], { runStatus: 'timedout' }));
  assert.match(html, /Verdict: Fail/);
  assert.match(html, /ended with status timedout before every test finished/);
  assert.ok(!/ended with status/.test(renderHtml(analyze([]))));
});

test('colour is never the only signal: the verdict and each speed are words', () => {
  const html = renderHtml(analyze([{ ...failing('t', 'x'), outcome: 'flaky', attempts: [{ status: 'failed', duration: 5000, error: 'x' }, { status: 'passed', duration: 5 }], duration: 5005 }], [], { slowMs: 100 }));
  assert.match(html, /Verdict: Pass with flaky tests</);
  assert.match(html, /<td>Slow<\/td>/);
});
