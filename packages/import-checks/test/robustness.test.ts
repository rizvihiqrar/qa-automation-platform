import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { parseDelimited } from '../src/delimited.ts';
import { generatePages, pageFor } from '../src/docs.ts';
import { formatTable, toJson } from '../src/report.ts';
import { parseSpecText, validateSpec, SpecError } from '../src/spec.ts';
import { validateText } from '../src/validate.ts';
import { specOf, tempDir } from './helpers.ts';

// A small seeded generator, so a failure can be repeated.
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const ALPHABET = ['a', 'B', '1', '0', '-', '.', ' ', '\t', ',', '"', '\n', '\r', '\u00e9', '\u{1F600}', '\uFEFF', '\0', '|', '\\'];
const noise = (rand: () => number, n: number): string => Array.from({ length: n }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]).join('');

const wide = specOf(
  { name: 'a', required: true, maxLength: 4 },
  { name: 'b', type: 'number', min: 0, max: 9, notZero: true },
  { name: 'c', type: 'date', dateFormat: 'YYYYMMDD' },
  { name: 'd', oneOf: ['x', 'y'], unique: true },
);

test('random text never throws in the reader, and every record has a line number', () => {
  const rand = rng(1);
  for (let i = 0; i < 300; i += 1) {
    const recs = parseDelimited(noise(rand, 60), i % 2 ? '\t' : ',');
    for (const r of recs) assert.ok(Number.isInteger(r.line) && r.line >= 1);
  }
});
test('random bodies under a good header never throw in the validator', () => {
  const rand = rng(2);
  for (let i = 0; i < 300; i += 1) {
    const r = validateText(`a\tb\tc\td\n${noise(rand, 80)}`, wide, '\t', new Map());
    for (const e of r.errors) assert.ok(e.row >= 2 && typeof e.problem === 'string');
    assert.doesNotThrow(() => formatTable(r, 'Odd'));
    assert.doesNotThrow(() => JSON.stringify(toJson(r, 'f', 'Odd')));
  }
});
test('random text as a whole file only ever gives a result or a clean refusal', () => {
  const rand = rng(3);
  for (let i = 0; i < 200; i += 1) {
    try {
      validateText(noise(rand, 50), wide, '\t', new Map());
    } catch (err) {
      assert.ok(err instanceof SpecError || (err instanceof Error && err.name === 'FileError'), String(err));
    }
  }
});
test('random objects as a spec only ever give a spec or a SpecError', () => {
  const rand = rng(4);
  const junk: unknown[] = [null, undefined, 0, 'x', [], {}, { name: 'S' }, { name: 'S', columns: 5 }, { name: 5, columns: [null] }, { name: 'S', columns: [[]] }, { name: 'S', columns: [{ name: {} }] }, { name: 'S', columns: [{ name: 'a', oneOf: [null] }] }];
  for (const j of junk) {
    try {
      validateSpec(j);
    } catch (err) {
      assert.ok(err instanceof SpecError);
    }
  }
  for (let i = 0; i < 100; i += 1) {
    try {
      parseSpecText(noise(rand, 40), '.yaml');
    } catch (err) {
      assert.ok(err instanceof SpecError);
    }
  }
});
test('a very wide row and a very long value are handled', () => {
  const r = validateText(`a\tb\tc\td\n${'x'.repeat(100_000)}\t1\t20260101\tx`, wide, '\t', new Map());
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0]?.rule, 'maxLength');
  assert.ok(formatTable(r, 'S').length < 1000);
});
test('non-ASCII text passes through the table and the report unchanged', () => {
  const s = specOf({ name: 'nom', oneOf: ['caf\u00e9'] }, { name: 'z' });
  const r = validateText('nom\tz\nth\u00e9\tz', s, '\t', new Map());
  assert.match(formatTable(r, 'S'), /th\u00e9/);
  assert.equal(toJson(r, 'f', 'S').errors[0]?.value, 'th\u00e9');
});

// A column called __proto__ or constructor must be an ordinary column.
for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype']) {
  test(`a column named ${name} is an ordinary column`, () => {
    const s = specOf({ name, required: true, unique: true, oneOf: ['x', 'y'] }, { name: 'other', required: true });
    const r = validateText(`${name}\tother\nx\t1\nx\t2\nz\t\n`, s, '\t', new Map());
    assert.deepEqual(r.errors.map((e) => `${e.row}:${e.rule}:${e.column}`), [`3:unique:${name}`, `4:oneOf:${name}`, '4:required:other']);
    assert.deepEqual(Object.getPrototypeOf({}), Object.prototype, 'Object.prototype is untouched');
  });
}
test('a JSON spec with a __proto__ column loads as data and does not change the spec shape', () => {
  const spec = parseSpecText('{"name":"S","columns":[{"name":"__proto__"},{"name":"b"}]}', '.json');
  assert.deepEqual(spec.columns.map((c) => c.name), ['__proto__', 'b']);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});
test('a spec with a __proto__ key inside a column is an unknown rule, not a way in', () => {
  assert.throws(() => parseSpecText('{"name":"S","columns":[{"name":"a","__proto__":{"required":true}}]}', '.json'), /unknown rule "__proto__"/);
  assert.equal(({} as Record<string, unknown>).required, undefined);
});
test('the JSON report byRule holds only rule names, whatever the column is called', () => {
  const s = specOf({ name: '__proto__', required: true }, { name: 'z' });
  const r = validateText('__proto__\tz\n\t1', s, '\t', new Map());
  assert.deepEqual(toJson(r, 'f', 'S').summary.byRule, { required: 1 });
});
test('the docs page for a column named constructor is written without error', () => {
  const page = pageFor(specOf({ name: 'constructor', required: true, example: 'x' }), 'x.yaml');
  assert.match(page, /\| constructor \| Yes \|/);
});
test('docs generation copes with a spec folder that holds other files', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.yaml'), 'name: A\ncolumns: [{name: x}]\n');
  fs.writeFileSync(path.join(dir, 'README.md'), 'not a spec');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'not a spec');
  assert.deepEqual(generatePages(dir).map((p) => p.file), ['a.md']);
});
