import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { defaultRules, loadRules, matches, parsePattern, parseRules, RulesError } from '../src/rules.ts';
import { EXAMPLES, tempDir } from './helpers.ts';

const problems = (raw: unknown): string[] => {
  try { parseRules(raw); } catch (err) { if (err instanceof RulesError) return err.problems; throw err; }
  return [];
};

describe('path patterns', () => {
  test('root', () => assert.deepEqual(parsePattern('$'), []));
  test('names and indexes', () => assert.deepEqual(parsePattern('$.items[0].id'), ['items', '0', 'id']));
  test('wildcards', () => assert.deepEqual(parsePattern('$.items[*].id'), ['items', '*', 'id']));
  test('refuses text without a dollar', () => assert.equal(parsePattern('items'), null));
  test('refuses an open bracket', () => assert.equal(parsePattern('$.a[0'), null));
  test('refuses a double dot', () => assert.equal(parsePattern('$..a'), null));
  test('refuses a bracket with a name', () => assert.equal(parsePattern('$.a[b]'), null));
  test('exact match needs the same length', () => {
    assert.equal(matches(['a'], ['a'], false), true);
    assert.equal(matches(['a'], ['a', 'b'], false), false);
  });
  test('prefix match covers the subtree', () => {
    assert.equal(matches(['a'], ['a', 'b', 0], true), true);
    assert.equal(matches(['a', 'b'], ['a'], true), false);
  });
  test('wildcard matches one segment only', () => {
    assert.equal(matches(['a', '*'], ['a', 'x'], false), true);
    assert.equal(matches(['a', '*'], ['a'], false), false);
  });
  test('an index pattern matches a number segment', () => assert.equal(matches(['l', '1'], ['l', 1], false), true));
});

describe('rules validation', () => {
  test('an empty object is the default rules', () => assert.deepEqual(parseRules({}), defaultRules()));
  test('a full rules object is read', () => {
    const r = parseRules({ ignoreFields: ['$.a'], ignoreHeaders: ['X-Id'], orderInsensitiveArrays: ['$.t'], numberTolerance: { default: 0.1, '$.p': 1 }, maxSlowerMs: 5, maxSlowerRatio: 2, sampleRate: 0.5 });
    assert.deepEqual(r.ignoreHeaders, ['x-id']);
    assert.equal(r.tolerance, 0.1);
    assert.deepEqual(r.tolerancePaths, [['$.p', 1]]);
    assert.equal(r.maxSlowerMs, 5);
    assert.equal(r.maxSlowerRatio, 2);
    assert.equal(r.sampleRate, 0.5);
  });
  test('a plain number is the global tolerance', () => assert.equal(parseRules({ numberTolerance: 0.25 }).tolerance, 0.25));
  test('the rules file must be an object', () => {
    for (const bad of [null, [], 'x', 3]) assert.equal(problems(bad).length, 1, JSON.stringify(bad));
  });
  test('an unknown rule is named, with the known ones', () => {
    const p = problems({ ignoreFeilds: [] });
    assert.match(p[0] ?? '', /Unknown rule "ignoreFeilds"/);
    assert.match(p[0] ?? '', /ignoreFields/);
  });
  test('a list rule must be a list', () => assert.match(problems({ ignoreFields: '$.a' })[0] ?? '', /must be a list/));
  test('a bad path in a list is named', () => assert.match(problems({ ignoreFields: ['a.b'] })[0] ?? '', /\("a\.b"\) is not a path/));
  test('an empty header name is refused', () => assert.equal(problems({ ignoreHeaders: [''] }).length, 1));
  test('a non-string item is refused', () => assert.equal(problems({ ignoreFields: [3] }).length, 1));
  test('negative tolerance is refused', () => assert.equal(problems({ numberTolerance: -1 }).length, 1));
  test('a bad tolerance path is refused', () => assert.match(problems({ numberTolerance: { price: 1 } })[0] ?? '', /not a path/));
  test('a text tolerance is refused', () => assert.equal(problems({ numberTolerance: '1' }).length, 1));
  test('maxSlowerMs must be a number of 0 or more', () => {
    assert.equal(problems({ maxSlowerMs: -1 }).length, 1);
    assert.equal(problems({ maxSlowerMs: '5' }).length, 1);
    assert.deepEqual(problems({ maxSlowerMs: 0 }), []);
  });
  test('maxSlowerRatio must be 1 or more', () => {
    assert.equal(problems({ maxSlowerRatio: 0.5 }).length, 1);
    assert.equal(problems({ maxSlowerRatio: 0 }).length, 1);
    assert.deepEqual(problems({ maxSlowerRatio: 1 }), []);
  });
  test('sampleRate must be above 0 and at most 1', () => {
    for (const bad of [0, -1, 1.5, '1', NaN]) assert.equal(problems({ sampleRate: bad }).length, 1, String(bad));
    assert.deepEqual(problems({ sampleRate: 1 }), []);
  });
  test('every problem is listed at once', () => assert.equal(problems({ nope: 1, sampleRate: 0, maxSlowerMs: -1 }).length, 3));
  test('a __proto__ key in the rules is an unknown rule, not a crash', () => {
    const raw = JSON.parse('{"__proto__": {"ignoreFields": ["$.a"]}}');
    assert.match(problems(raw)[0] ?? '', /Unknown rule "__proto__"/);
    assert.deepEqual(({} as Record<string, unknown>)['ignoreFields'], undefined);
  });
  test('a __proto__ tolerance path is refused as not a path', () => {
    const raw = JSON.parse('{"numberTolerance": {"__proto__": 1}}');
    assert.match(problems(raw)[0] ?? '', /not a path/);
  });
});

describe('loading the rules file', () => {
  test('the example rules load', () => assert.equal(loadRules(path.join(EXAMPLES, 'rules.json')).maxSlowerMs, 250));
  test('a missing file is a rules problem', () => assert.throws(() => loadRules('no-such-rules.json'), RulesError));
  test('invalid JSON is a rules problem that names the file', () => {
    const f = path.join(tempDir(), 'r.json');
    fs.writeFileSync(f, '{ nope');
    assert.throws(() => loadRules(f), /not valid JSON/);
  });
  test('a byte order mark is accepted', () => {
    const f = path.join(tempDir(), 'r.json');
    fs.writeFileSync(f, '\uFEFF{"maxSlowerMs": 3}');
    assert.equal(loadRules(f).maxSlowerMs, 3);
  });
});
