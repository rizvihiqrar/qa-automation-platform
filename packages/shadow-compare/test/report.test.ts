import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatTable, toJson } from '../src/report.ts';
import type { Result } from '../src/replay.ts';

const base = (): Result => ({ total: 3, compared: 3, identical: 2, different: 1, sampledOut: 0, skipped: [], noise: 4, byKind: { changed: 1 },
  differences: [{ request: 'GET /quotes/q-1', method: 'GET', path: '/quotes/q-1', where: '$.total', kind: 'changed', old: '67.77', new: '67.76', note: 'number changed by -0.01' }] });

describe('console report', () => {
  test('exact text for a small fixture', () => {
    assert.equal(formatTable(base()), [
      'Request          Where    Old    New    Note',
      '---------------  -------  -----  -----  -----------------------',
      'GET /quotes/q-1  $.total  67.77  67.76  number changed by -0.01',
      '',
      'Compared 3 of 3 requests: 2 identical, 1 different.',
      'Differences: 1. Noise ignored: 4.',
      '  changed: 1',
    ].join('\n'));
  });
  test('no differences prints no table', () => {
    const r: Result = { ...base(), differences: [], different: 0, identical: 3, byKind: {} };
    assert.equal(formatTable(r), ['Compared 3 of 3 requests: 3 identical, 0 different.', 'No differences beyond the rules.', 'Differences: 0. Noise ignored: 4.'].join('\n'));
  });
  test('skipped and sampled-out requests are named', () => {
    const r: Result = { ...base(), sampledOut: 2, skipped: [{ request: 'POST /q', reason: 'it can change data; use --allow-writes to send it to both' }] };
    const t = formatTable(r);
    assert.match(t, /Sampling left out 2 requests\./);
    assert.match(t, /Skipped POST \/q: it can change data; use --allow-writes to send it to both\./);
  });
  test('a run that compared nothing says so loudly', () => {
    const r: Result = { ...base(), total: 2, compared: 0, identical: 0, different: 0, differences: [], byKind: {}, skipped: [{ request: 'POST /a', reason: 'x' }] };
    const t = formatTable(r);
    assert.match(t, /NOTHING WAS COMPARED/);
    assert.doesNotMatch(t, /No differences beyond the rules/);
  });
  test('skipped names and reasons are cleaned and cut', () => {
    const r: Result = { ...base(), skipped: [{ request: `POST /${'a'.repeat(200)}\nX`, reason: 'r\u0007'.repeat(60) }] };
    const line = formatTable(r).split('\n').find((l) => l.startsWith('Skipped')) ?? '';
    assert.ok(!/[\u0000-\u001f]/.test(line));
    assert.ok(line.length < 200, String(line.length));
  });
  test('long cells are cut with an ellipsis and control characters become spaces', () => {
    const r = base();
    r.differences[0] = { ...r.differences[0]!, request: `GET /${'a'.repeat(80)}`, note: 'two\nlines' };
    const t = formatTable(r);
    assert.match(t, /GET \/a+…/);
    assert.match(t, /two lines/);
  });
  test('the table has no trailing spaces', () => assert.equal(formatTable(base()).split('\n').some((l) => l.endsWith(' ')), false));
});

describe('JSON report', () => {
  test('shape', () => {
    assert.deepEqual(toJson(base(), 'http://a', 'http://b'), {
      old: 'http://a',
      new: 'http://b',
      summary: { requests: 3, compared: 3, identical: 2, different: 1, differences: 1, noiseIgnored: 4, sampledOut: 0, skipped: 0, byKind: { changed: 1 } },
      skipped: [],
      differences: [{ request: 'GET /quotes/q-1', method: 'GET', path: '/quotes/q-1', where: '$.total', kind: 'changed', old: '67.77', new: '67.76', note: 'number changed by -0.01' }],
    });
  });
  test('round-trips through JSON', () => {
    const j = toJson(base(), 'a', 'b');
    assert.deepEqual(JSON.parse(JSON.stringify(j)), j);
  });
});
