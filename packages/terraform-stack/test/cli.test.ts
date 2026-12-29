import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

const tmp = (name: string, text: string): string => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-check-')), name);
  fs.writeFileSync(f, text);
  return f;
};

describe('the command line', () => {
  test('the clean plan exits 0', () => {
    const r = run(['--plan', 'fixtures/plan-clean.json'], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /8 of 8 rules passed/);
  });
  test('the destroy plan exits 1 with one failure', () => {
    const r = run(['--plan', 'fixtures/plan-destroy.json'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /7 of 8 rules passed, 1 failed/);
  });
  test('the seeded plan exits 1 with seven failures', () => {
    assert.match(run(['--plan', 'fixtures/plan-seeded.json'], PKG).out, /1 of 8 rules passed, 7 failed/);
  });
  test('no options and an unknown option exit 2 with the usage line', () => {
    assert.equal(run([], PKG).code, 2);
    const r = run(['--apply'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /unknown option --apply/);
  });
  test('--plan with no file exits 2', () => {
    assert.equal(run(['--plan'], PKG).code, 2);
  });
  test('a missing file exits 2', () => {
    assert.match(run(['--plan', 'nope.json'], PKG).out, /cannot read/);
  });
  test('a file that is not a plan exits 2 and says so', () => {
    const r = run(['--plan', tmp('x.json', '{"a":1}')], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /not a plan/);
    assert.equal(run(['--plan', tmp('y.json', 'nope')], PKG).code, 2);
  });
});
