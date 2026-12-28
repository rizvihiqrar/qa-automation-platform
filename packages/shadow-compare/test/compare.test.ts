import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { compare, pathText } from '../src/compare.ts';
import { diffs, noiseOf, res, rulesOf } from './helpers.ts';

describe('deep diff: each kind', () => {
  test('identical bodies have no differences', () => {
    assert.deepEqual(diffs({ a: 1, b: [1, 2], c: { d: 'x' } }, { a: 1, b: [1, 2], c: { d: 'x' } }), []);
  });
  test('a changed string', () => assert.deepEqual(diffs({ a: 'x' }, { a: 'y' }), ['changed $.a']));
  test('a changed number', () => assert.deepEqual(diffs({ a: 1 }, { a: 2 }), ['changed $.a']));
  test('a changed boolean', () => assert.deepEqual(diffs({ a: true }, { a: false }), ['changed $.a']));
  test('a missing field', () => assert.deepEqual(diffs({ a: 1, b: 2 }, { a: 1 }), ['missing $.b']));
  test('an extra field', () => assert.deepEqual(diffs({ a: 1 }, { a: 1, b: 2 }), ['extra $.b']));
  test('a type change from number to string', () => assert.deepEqual(diffs({ a: 12.5 }, { a: '12.50' }), ['type $.a']));
  test('a type change from string to number', () => assert.deepEqual(diffs({ a: '1' }, { a: 1 }), ['type $.a']));
  test('a type change from object to array', () => assert.deepEqual(diffs({ a: {} }, { a: [] }), ['type $.a']));
  test('null against a value is a type change', () => assert.deepEqual(diffs({ a: null }, { a: 0 }), ['type $.a']));
  test('null against a missing field is a missing field, not a match', () => {
    assert.deepEqual(diffs({ a: null }, {}), ['missing $.a']);
    assert.deepEqual(diffs({}, { a: null }), ['extra $.a']);
  });
  test('null equals null', () => assert.deepEqual(diffs({ a: null }, { a: null }), []));
  test('nested paths', () => assert.deepEqual(diffs({ a: { b: { c: [1, { d: 1 }] } } }, { a: { b: { c: [1, { d: 2 }] } } }), ['changed $.a.b.c[1].d']));
  test('different order of keys is not a difference', () => assert.deepEqual(diffs({ a: 1, b: 2 }, { b: 2, a: 1 }), []));
  test('a longer array reports the extra item', () => assert.deepEqual(diffs([1, 2], [1, 2, 3]), ['extra $[2]']));
  test('a shorter array reports the missing item', () => assert.deepEqual(diffs([1, 2, 3], [1, 2]), ['missing $[2]']));
  test('top-level values compare too', () => {
    assert.deepEqual(diffs(1, 2), ['changed $']);
    assert.deepEqual(diffs('a', 'a'), []);
    assert.deepEqual(diffs(null, null), []);
  });
  test('unusual key names are shown with brackets', () => {
    assert.deepEqual(diffs({ 'a b': 1 }, { 'a b': 2 }), ['changed $["a b"]']);
    assert.equal(pathText(['x', 0, 'y']), '$.x[0].y');
  });
  test('old and new are shown as JSON, so text and number look different', () => {
    const d = compare(res({ a: 12.5 }), res({ a: '12.50' }), rulesOf()).differences[0];
    assert.equal(d?.old, '12.5');
    assert.equal(d?.new, '"12.50"');
    assert.match(d?.note ?? '', /number to string/);
  });
  test('long values are cut', () => {
    const d = compare(res({ a: 'x'.repeat(200) }), res({ a: 'y' }), rulesOf()).differences[0];
    assert.ok((d?.old.length ?? 0) <= 40);
    assert.ok(d?.old.endsWith('…'));
  });
});

describe('arrays: order', () => {
  test('the same items in another order is one difference of kind order', () => {
    assert.deepEqual(diffs([1, 2, 3], [3, 2, 1]), ['order $']);
  });
  test('order differences show ids for lists of records', () => {
    const d = compare(res({ items: [{ id: 'a' }, { id: 'b' }] }), res({ items: [{ id: 'b' }, { id: 'a' }] }), rulesOf()).differences;
    assert.equal(d.length, 1);
    assert.equal(d[0]?.old, 'ids a, b');
    assert.equal(d[0]?.new, 'ids b, a');
  });
  test('an insensitive array ignores the order and counts it as noise', () => {
    const r = { orderInsensitiveArrays: ['$.tags'] };
    assert.deepEqual(diffs({ tags: ['a', 'b', 'c'] }, { tags: ['c', 'a', 'b'] }, r), []);
    assert.equal(noiseOf({ tags: ['a', 'b', 'c'] }, { tags: ['c', 'a', 'b'] }, r), 1);
  });
  test('an insensitive array still reports a changed item', () => {
    assert.deepEqual(diffs({ tags: ['a', 'b'] }, { tags: ['b', 'z'] }, { orderInsensitiveArrays: ['$.tags'] }), ['changed $.tags[0]']);
  });
  test('an insensitive array still reports a missing and an extra item', () => {
    assert.deepEqual(diffs({ tags: ['a', 'b'] }, { tags: ['b'] }, { orderInsensitiveArrays: ['$.tags'] }), ['missing $.tags[0]']);
    assert.deepEqual(diffs({ tags: ['b'] }, { tags: ['b', 'a'] }, { orderInsensitiveArrays: ['$.tags'] }), ['extra $.tags[1]']);
  });
  test('the insensitive rule does not leak to other arrays', () => {
    assert.deepEqual(diffs({ tags: [1, 2], other: [1, 2] }, { tags: [2, 1], other: [2, 1] }, { orderInsensitiveArrays: ['$.tags'] }), ['order $.other']);
  });
  test('wildcards pick the arrays', () => {
    assert.deepEqual(diffs({ rows: [{ t: [1, 2] }] }, { rows: [{ t: [2, 1] }] }, { orderInsensitiveArrays: ['$.rows[*].t'] }), []);
  });
  test('order of records with ignored fields is still just an order change', () => {
    const a = { items: [{ id: 1, at: 'x' }, { id: 2, at: 'y' }] };
    const b = { items: [{ id: 2, at: 'q' }, { id: 1, at: 'r' }] };
    assert.deepEqual(diffs(a, b, { ignoreFields: ['$.items[*].at'] }), ['order $.items']);
  });
  test('an ignored leftover item is noise in an order-insensitive array', () => {
    const r = { orderInsensitiveArrays: ['$.tags'], ignoreFields: ['$.tags[1]'] };
    assert.deepEqual(diffs({ tags: ['b', 'a'] }, { tags: ['b'] }, r), []);
    assert.ok(noiseOf({ tags: ['b', 'a'] }, { tags: ['b'] }, r) >= 1);
    assert.deepEqual(diffs({ tags: ['b'] }, { tags: ['b', 'a'] }, { ...r, ignoreFields: ['$.tags[1]'] }), []);
  });
  test('repeated items keep their count', () => {
    assert.deepEqual(diffs([1, 1, 2], [1, 2, 2], { orderInsensitiveArrays: ['$'] }), ['changed $[1]']);
  });
  test('empty arrays match', () => assert.deepEqual(diffs({ a: [] }, { a: [] }), []));
});

describe('number tolerance', () => {
  test('equal numbers never differ', () => assert.deepEqual(diffs({ a: 1 }, { a: 1 }, { tolerance: 0 }), []));
  test('exactly at the tolerance passes', () => assert.deepEqual(diffs({ a: 10 }, { a: 10.5 }, { tolerance: 0.5 }), []));
  test('just over the tolerance is reported', () => assert.deepEqual(diffs({ a: 10 }, { a: 10.51 }, { tolerance: 0.5 }), ['changed $.a']));
  test('the difference counts in either direction', () => assert.deepEqual(diffs({ a: 10.5 }, { a: 10 }, { tolerance: 0.5 }), []));
  test('floating point does not break the boundary (1.3 against 1.2, tolerance 0.1)', () => assert.deepEqual(diffs({ a: 1.2 }, { a: 1.3 }, { tolerance: 0.1 }), []));
  test('a value just over by one thousandth is still reported', () => assert.deepEqual(diffs({ a: 1.2 }, { a: 1.301 }, { tolerance: 0.1 }), ['changed $.a']));
  test('a tolerated change is counted as noise', () => assert.equal(noiseOf({ a: 1 }, { a: 1.0004 }, { tolerance: 0.001 }), 1));
  test('tolerance for one path only', () => {
    const r = { tolerancePaths: [['$.price', 0.5] as [string, number]] };
    assert.deepEqual(diffs({ price: 1, qty: 1 }, { price: 1.4, qty: 1.4 }, r), ['changed $.qty']);
  });
  test('a path tolerance beats the global one', () => {
    const r = { tolerance: 0.01, tolerancePaths: [['$.price', 5] as [string, number]] };
    assert.deepEqual(diffs({ price: 1 }, { price: 4 }, r), []);
  });
  test('tolerance with a wildcard path', () => {
    assert.deepEqual(diffs({ l: [{ p: 1 }, { p: 2 }] }, { l: [{ p: 1.2 }, { p: 2.2 }] }, { tolerancePaths: [['$.l[*].p', 0.25] as [string, number]] }), []);
  });
  test('tolerance never turns a type change into a match', () => assert.deepEqual(diffs({ a: 1 }, { a: '1' }, { tolerance: 100 }), ['type $.a']));
  test('with no tolerance, large numbers that differ by 1 are different', () => {
    assert.deepEqual(diffs({ a: 1234567890123456 }, { a: 1234567890123457 }), ['changed $.a']);
    assert.deepEqual(diffs({ at: 1766880000000 }, { at: 1766880000001 }), ['changed $.at']);
    assert.deepEqual(diffs({ a: 1234567890123456 }, { a: 1234567890123457 }, { tolerance: 0 }), ['changed $.a']);
  });
  test('a tolerance adds no hidden slack on big numbers', () => {
    assert.deepEqual(diffs({ a: 1e12 }, { a: 1e12 + 0.51 }, { tolerance: 0.5 }), ['changed $.a']);
    assert.deepEqual(diffs({ a: 1e12 }, { a: 1e12 + 0.5 }, { tolerance: 0.5 }), []);
  });
  test('the most specific tolerance wins, whatever the file order', () => {
    const broad = ['$.l[*]', 10] as [string, number];
    const narrow = ['$.l[*].p', 0.1] as [string, number];
    assert.deepEqual(diffs({ l: [{ p: 1 }] }, { l: [{ p: 2 }] }, { tolerancePaths: [broad, narrow] }), ['changed $.l[0].p']);
    assert.deepEqual(diffs({ l: [{ p: 1 }] }, { l: [{ p: 2 }] }, { tolerancePaths: [narrow, broad] }), ['changed $.l[0].p']);
    assert.deepEqual(diffs({ l: [{ p: 1, q: 1 }] }, { l: [{ p: 1, q: 5 }] }, { tolerancePaths: [narrow, broad] }), []);
  });
  test('with equal specificity the later entry wins', () => {
    assert.deepEqual(diffs({ a: 1 }, { a: 2 }, { tolerancePaths: [['$.a', 0.1], ['$.a', 5]] }), []);
    assert.deepEqual(diffs({ a: 1 }, { a: 2 }, { tolerancePaths: [['$.a', 5], ['$.a', 0.1]] }), ['changed $.a']);
  });
  test('negative numbers and zero', () => {
    assert.deepEqual(diffs({ a: -1 }, { a: -1.5 }, { tolerance: 0.5 }), []);
    assert.deepEqual(diffs({ a: 0 }, { a: 0.6 }, { tolerance: 0.5 }), ['changed $.a']);
  });
});

describe('ignored fields', () => {
  test('an ignored field may differ', () => assert.deepEqual(diffs({ a: 1, t: 'x' }, { a: 1, t: 'y' }, { ignoreFields: ['$.t'] }), []));
  test('an ignored field may be missing or extra', () => {
    assert.deepEqual(diffs({ a: 1, t: 'x' }, { a: 1 }, { ignoreFields: ['$.t'] }), []);
    assert.deepEqual(diffs({ a: 1 }, { a: 1, t: 'x' }, { ignoreFields: ['$.t'] }), []);
  });
  test('an ignored field counts as noise only when it differs', () => {
    assert.equal(noiseOf({ t: 'x' }, { t: 'y' }, { ignoreFields: ['$.t'] }), 1);
    assert.equal(noiseOf({ t: 'x' }, { t: 'x' }, { ignoreFields: ['$.t'] }), 0);
  });
  test('only the named field is ignored', () => assert.deepEqual(diffs({ t: 1, u: 1 }, { t: 2, u: 2 }, { ignoreFields: ['$.t'] }), ['changed $.u']));
  test('ignoring an object ignores everything below it', () => {
    assert.deepEqual(diffs({ meta: { a: 1, b: [1] } }, { meta: { a: 2, c: 3 } }, { ignoreFields: ['$.meta'] }), []);
  });
  test('wildcard over array items', () => {
    assert.deepEqual(diffs({ items: [{ id: 1, n: 'a' }, { id: 2, n: 'b' }] }, { items: [{ id: 9, n: 'a' }, { id: 8, n: 'b' }] }, { ignoreFields: ['$.items[*].id'] }), []);
  });
  test('wildcard still reports other fields', () => {
    assert.deepEqual(diffs({ items: [{ id: 1, n: 'a' }] }, { items: [{ id: 9, n: 'b' }] }, { ignoreFields: ['$.items[*].id'] }), ['changed $.items[0].n']);
  });
  test('an index path ignores one item only', () => {
    assert.deepEqual(diffs({ l: [1, 2] }, { l: [9, 8] }, { ignoreFields: ['$.l[0]'] }), ['changed $.l[1]']);
  });
  test('a dotted wildcard matches any key', () => {
    assert.deepEqual(diffs({ x: { a: 1, b: 1 } }, { x: { a: 2, b: 2 } }, { ignoreFields: ['$.x.*'] }), []);
  });
  test('a path that is not there changes nothing', () => assert.deepEqual(diffs({ a: 1 }, { a: 2 }, { ignoreFields: ['$.zzz'] }), ['changed $.a']));
  test('ignoring the root ignores the whole body', () => assert.deepEqual(diffs({ a: 1 }, { b: 2 }, { ignoreFields: ['$'] }), []));
});

describe('bodies that are not plain JSON', () => {
  test('empty bodies on both sides match', () => assert.deepEqual(compare(res(''), res(''), rulesOf()).differences, []));
  test('text bodies are compared as text', () => {
    const c = compare(res('hello'), res('hello world'), rulesOf());
    assert.equal(c.differences.length, 1);
    assert.equal(c.differences[0]?.kind, 'body');
  });
  test('equal text bodies match', () => assert.deepEqual(compare(res('<p>hi</p>'), res('<p>hi</p>'), rulesOf()).differences, []));
  test('invalid JSON on one side is reported as invalid-json', () => {
    const c = compare(res({ a: 1 }), res('{"a": 1'), rulesOf());
    assert.deepEqual(c.differences.map((d) => d.kind), ['invalid-json']);
    assert.match(c.differences[0]?.note ?? '', /new body is not valid JSON/);
  });
  test('invalid JSON on the old side is named', () => {
    assert.match(compare(res('oops'), res({ a: 1 }), rulesOf()).differences[0]?.note ?? '', /old body is not valid JSON/);
  });
  test('an empty body against JSON is reported as a body difference', () => {
    const d = compare(res({ a: 1 }), res(''), rulesOf()).differences;
    assert.deepEqual(d.map((x) => x.kind), ['body']);
    assert.match(d[0]?.note ?? '', /new body is empty/);
  });
  test('an empty old body is named', () => assert.match(compare(res(''), res({ a: 1 }), rulesOf()).differences[0]?.note ?? '', /old body is empty/));
  test('whitespace around JSON does not matter', () => assert.deepEqual(compare(res('  {"a":1}\n'), res('{"a": 1}'), rulesOf()).differences, []));
  test('ignore rules do not apply to text bodies', () => {
    assert.equal(compare(res('a'), res('b'), rulesOf({ ignoreFields: ['$'] })).differences.length, 1);
  });
  test('a JSON scalar body compares as a value', () => assert.deepEqual(compare(res('12'), res('13'), rulesOf()).differences.map((d) => d.kind), ['changed']));
  test('a very deep body does not throw', () => {
    const deep = (n: number): unknown => (n === 0 ? 1 : { a: deep(n - 1) });
    assert.doesNotThrow(() => compare(res(JSON.stringify(deep(500))), res(JSON.stringify(deep(500))), rulesOf()));
  });
});

describe('status and headers', () => {
  test('a different status is a difference', () => {
    const d = compare(res({}, { status: 404 }), res({}, { status: 410 }), rulesOf()).differences;
    assert.deepEqual(d.map((x) => [x.kind, x.where, x.old, x.new]), [['status', 'status', '404', '410']]);
  });
  test('the same status is fine', () => assert.deepEqual(compare(res({}, { status: 201 }), res({}, { status: 201 }), rulesOf()).differences, []));
  test('a different header value is a difference', () => {
    const d = compare(res({}, { headers: { 'cache-control': 'max-age=60' } }), res({}, { headers: { 'cache-control': 'no-store' } }), rulesOf()).differences;
    assert.deepEqual(d.map((x) => [x.kind, x.where]), [['header', 'header cache-control']]);
  });
  test('a header only in the new answer', () => {
    const d = compare(res({}), res({}, { headers: { 'x-new': '1' } }), rulesOf()).differences;
    assert.equal(d[0]?.note, 'header only in new');
  });
  test('a header missing in the new answer', () => {
    const d = compare(res({}, { headers: { 'x-old': '1' } }), res({}), rulesOf()).differences;
    assert.equal(d[0]?.note, 'header missing in new');
  });
  test('ignored headers are matched without regard to case and counted as noise', () => {
    const c = compare(res({}, { headers: { 'x-request-id': 'a' } }), res({}, { headers: { 'x-request-id': 'b' } }), rulesOf({ ignoreHeaders: ['X-Request-Id'] }));
    assert.deepEqual(c.differences, []);
    assert.equal(c.noise, 1);
  });
  test('an ignored header that is missing on one side is noise too', () => {
    const c = compare(res({}), res({}, { headers: { 'x-trace-id': 't' } }), rulesOf({ ignoreHeaders: ['x-trace-id'] }));
    assert.deepEqual(c.differences, []);
    assert.equal(c.noise, 1);
  });
  test('date, content-length and connection are never compared', () => {
    const a = res({}, { headers: { date: 'a', 'content-length': '1', connection: 'close', 'keep-alive': 'x', 'transfer-encoding': 'chunked' } });
    const b = res({}, { headers: { date: 'b', 'content-length': '2', connection: 'keep-alive' } });
    const c = compare(a, b, rulesOf());
    assert.deepEqual(c.differences, []);
    assert.equal(c.noise, 0);
  });
  test('header names in the answers are matched exactly as given in lower case', () => {
    assert.deepEqual(compare(res({}, { headers: { a: '1' } }), res({}, { headers: { a: '1' } }), rulesOf()).differences, []);
  });
  test('long header values are cut', () => {
    const d = compare(res({}, { headers: { a: 'x'.repeat(300) } }), res({}, { headers: { a: 'y' } }), rulesOf()).differences[0];
    assert.ok((d?.old.length ?? 0) <= 40);
  });
});

describe('latency rule', () => {
  const at = (oldMs: number, newMs: number, rules: Parameters<typeof rulesOf>[0]) =>
    compare(res({}, { ms: oldMs }), res({}, { ms: newMs }), rulesOf(rules)).differences.map((d) => d.kind);
  test('no limit set means no latency check', () => assert.deepEqual(at(1, 99999, {}), []));
  test('exactly at the limit passes', () => assert.deepEqual(at(100, 350, { maxSlowerMs: 250 }), []));
  test('one millisecond over the limit is reported', () => assert.deepEqual(at(100, 351, { maxSlowerMs: 250 }), ['slower']));
  test('a faster new service is never reported', () => assert.deepEqual(at(500, 1, { maxSlowerMs: 0 }), []));
  test('ratio: exactly at the limit passes', () => assert.deepEqual(at(100, 300, { maxSlowerRatio: 3 }), []));
  test('ratio: just over is reported', () => assert.deepEqual(at(100, 301, { maxSlowerRatio: 3 }), ['slower']));
  test('ratio: a zero old time does not divide by zero', () => assert.deepEqual(at(0, 4, { maxSlowerRatio: 3 }), ['slower']));
  test('either limit triggers one difference, not two', () => assert.deepEqual(at(10, 1000, { maxSlowerMs: 100, maxSlowerRatio: 2 }), ['slower']));
  test('the note names the limit', () => {
    const d = compare(res({}, { ms: 10 }), res({}, { ms: 410 }), rulesOf({ maxSlowerMs: 250 })).differences[0];
    assert.equal(d?.note, 'new is 400 ms slower (limit 250 ms)');
    assert.equal(d?.where, 'time');
  });
});

describe('prototype names are only data', () => {
  test('a __proto__ key in a body is compared like any other key', () => {
    const a = '{"__proto__": {"x": 1}, "a": 1}';
    const b = '{"__proto__": {"x": 2}, "a": 1}';
    const d = compare(res(a), res(b), rulesOf()).differences;
    assert.deepEqual(d.map((x) => `${x.kind} ${x.where}`), ['changed $.__proto__.x']);
    assert.equal(({} as Record<string, unknown>)['x'], undefined);
  });
  test('a __proto__ key only on one side is missing, not inherited', () => {
    assert.deepEqual(compare(res('{"__proto__": 1}'), res('{}'), rulesOf()).differences.map((d) => d.kind), ['missing']);
  });
  test('constructor and toString keys behave as data', () => {
    assert.deepEqual(diffs({ constructor: 1, toString: 2 }, { constructor: 1, toString: 3 }), ['changed $.toString']);
    assert.deepEqual(diffs({}, { constructor: 1 }), ['extra $.constructor']);
  });
  test('an ignore pattern for __proto__ works on the data key', () => {
    assert.deepEqual(compare(res('{"__proto__": 1}'), res('{"__proto__": 2}'), rulesOf({ ignoreFields: ['$.__proto__'] })).differences, []);
  });
  test('header names such as __proto__ and constructor do not throw', () => {
    assert.doesNotThrow(() => compare(res({}, { headers: { constructor: 'a' } }), res({}, { headers: { constructor: 'b' } }), rulesOf()));
  });
});

describe('odd input never throws', () => {
  const odd: unknown[] = [null, 0, '', [], {}, [[]], [null], { a: [] }, 'x', -0, 1e308, [[[]]], { '': 1 }];
  test('every pair of odd bodies compares', () => {
    for (const a of odd) for (const b of odd) {
      assert.doesNotThrow(() => compare(res(JSON.stringify(a)), res(JSON.stringify(b)), rulesOf({ ignoreFields: ['$.a'], orderInsensitiveArrays: ['$'], tolerance: 1 })));
    }
  });
  test('weird text bodies compare', () => {
    for (const t of ['\u0000', '{', ']', '\uFEFF{}', 'null', '"', '\n\n']) assert.doesNotThrow(() => compare(res(t), res('{}'), rulesOf()));
  });
  test('a comparison of a body with itself has no differences', () => {
    for (const a of odd) assert.deepEqual(compare(res(JSON.stringify(a)), res(JSON.stringify(a)), rulesOf()).differences, [], JSON.stringify(a));
  });
});
