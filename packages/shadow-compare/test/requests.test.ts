import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { InputError, loadRequests, parseRequests, toRequest } from '../src/requests.ts';
import { EXAMPLES, tempDir } from './helpers.ts';

const problems = (text: string): string[] => {
  try { parseRequests(text); } catch (err) { if (err instanceof InputError) return err.problems; throw err; }
  return [];
};

describe('request file formats', () => {
  test('a JSON list', () => {
    const r = parseRequests('[{"method":"get","path":"/a"},{"method":"GET","path":"/b","name":"second"}]');
    assert.deepEqual(r.map((x) => [x.method, x.path, x.name]), [['GET', '/a', null], ['GET', '/b', 'second']]);
  });
  test('JSON lines', () => {
    const r = parseRequests('{"method":"GET","path":"/a"}\n{"method":"GET","path":"/b"}\n');
    assert.equal(r.length, 2);
  });
  test('JSON lines skip blank lines and accept CRLF', () => {
    assert.equal(parseRequests('{"method":"GET","path":"/a"}\r\n\r\n   \r\n{"method":"GET","path":"/b"}').length, 2);
  });
  test('a byte order mark is accepted', () => assert.equal(parseRequests('\uFEFF[{"method":"GET","path":"/a"}]').length, 1));
  test('the example requests load', () => assert.equal(loadRequests(path.join(EXAMPLES, 'requests.json')).length, 14));
  test('headers and a text body are kept', () => {
    const r = toRequest({ method: 'POST', path: '/x', headers: { 'X-A': '1' }, body: 'raw' });
    assert.deepEqual(r, { method: 'POST', path: '/x', headers: { 'X-A': '1' }, body: 'raw', name: null });
  });
  test('an object body is sent as JSON with a content type', () => {
    const r = toRequest({ method: 'POST', path: '/x', body: { a: 1 } });
    assert.ok(typeof r === 'object');
    if (typeof r === 'object') {
      assert.equal(r.body, '{"a":1}');
      assert.equal(r.headers['content-type'], 'application/json');
    }
  });
  test('an own content type is kept', () => {
    const r = toRequest({ method: 'POST', path: '/x', body: { a: 1 }, headers: { 'Content-Type': 'application/vnd.x+json' } });
    if (typeof r === 'object') assert.equal(Object.keys(r.headers).length, 1);
  });
});

describe('bad entries are all listed, with a line or position', () => {
  test('an empty file', () => assert.deepEqual(problems('  \n'), ['The requests file is empty.']));
  test('an empty list', () => assert.deepEqual(problems('[]'), ['The requests file has no requests.']));
  test('invalid JSON list', () => assert.match(problems('[{"method":')[0] ?? '', /not valid JSON/));
  test('JSON lines report the line number', () => {
    const p = problems('{"method":"GET","path":"/a"}\nnot json\n{"method":"GET"}\n{"method":"FETCH","path":"/b"}');
    assert.equal(p.length, 3);
    assert.match(p[0] ?? '', /^Line 2: not valid JSON/);
    assert.match(p[1] ?? '', /^Line 3: path must/);
    assert.match(p[2] ?? '', /^Line 4: method must/);
  });
  test('a list reports the request number', () => {
    const p = problems('[{"method":"GET","path":"/a"}, 5, {"method":"GET","path":"b"}]');
    assert.match(p[0] ?? '', /^Request 2: must be an object/);
    assert.match(p[1] ?? '', /^Request 3: path must/);
  });
  test('a full URL as the path is refused', () => assert.match(problems('[{"method":"GET","path":"http://elsewhere.test/x"}]')[0] ?? '', /path must/));
  test('a path starting with // is refused', () => assert.match(problems('[{"method":"GET","path":"//elsewhere.test/x"}]')[0] ?? '', /must not/));
  test('a path with a space or backslash is refused', () => {
    assert.equal(problems('[{"method":"GET","path":"/a b"}]').length, 1);
    assert.equal(problems('[{"method":"GET","path":"/a\\\\b"}]').length, 1);
  });
  test('a host header is refused', () => assert.match(problems('[{"method":"GET","path":"/a","headers":{"Host":"x"}}]')[0] ?? '', /host header/));
  test('a non-text header is refused', () => assert.match(problems('[{"method":"GET","path":"/a","headers":{"a":1}}]')[0] ?? '', /must be text/));
  test('headers that are not an object are refused', () => assert.equal(problems('[{"method":"GET","path":"/a","headers":[]}]').length, 1));
  test('a name that is not text is refused', () => assert.equal(problems('[{"method":"GET","path":"/a","name":3}]').length, 1));
  test('a missing file', () => assert.throws(() => loadRequests('nope.json'), /Cannot read/));
  test('too many requests', () => {
    const f = path.join(tempDir(), 'big.jsonl');
    fs.writeFileSync(f, '{"method":"GET","path":"/a"}\n'.repeat(5001));
    assert.throws(() => loadRequests(f), /limit is 5000/);
  });
  test('a __proto__ key in a request is only data', () => {
    const r = parseRequests('[{"method":"GET","path":"/a","headers":{"__proto__":"x"},"__proto__":{"method":"DELETE"}}]');
    assert.equal(r[0]?.method, 'GET');
    assert.equal(({} as Record<string, unknown>)['method'], undefined);
  });
  test('odd text never throws anything but an input error', () => {
    for (const t of ['\u0000', '[[', '{', 'null', '"x"', '12', '[null]', '{"method":1}', '[{}]']) {
      try { parseRequests(t); } catch (err) { assert.ok(err instanceof InputError, t); }
    }
  });
});
