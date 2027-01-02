import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

describe('the command line', () => {
  test('the default files are found inside the package, so the command works from any folder (the workflow runs it from the repository root)', () => {
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-cwd-'));
    try {
      assert.deepEqual(run([], elsewhere), run([], PKG));
      assert.equal(run([], elsewhere).code, 0);
    } finally {
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  });
  test('a file named with --report is read from the current folder, not the package', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-rep-'));
    try {
      fs.copyFileSync(path.join(PKG, 'examples/scanner-report.flawed.json'), path.join(d, 'mine.json'));
      const r = run(['--report', 'mine.json'], d);
      assert.equal(r.code, 1);
      assert.match(r.out, /FAIL QG-1\b/, 'the default gate in the package judged the report in the current folder');
      assert.equal(run(['--report', 'mine.json'], PKG).code, 2);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
  test('with no options it checks the real gate and report and exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /18 of 18 checks passed/);
  });
  test('the flawed report exits 1 and fails all nine conditions', () => {
    const r = run(['--report', 'examples/scanner-report.flawed.json'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /9 of 18 checks passed, 9 failed/);
  });
  test('the loosened gate exits 1 on the policy, and a condition the report cannot answer', () => {
    const r = run(['--gate', 'examples/quality-gate.loosened.json'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /FAIL GP-1/);
    assert.match(r.out, /security_rating is not in the report/);
  });
  test('--advisory prints the failures but exits 0, and says so', () => {
    const r = run(['--report', 'examples/scanner-report.flawed.json', '--advisory'], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /FAIL QG-1/);
    assert.match(r.out, /advisory mode/);
  });
  test('--advisory with everything passing prints no advisory note', () => {
    assert.doesNotMatch(run(['--advisory'], PKG).out, /advisory mode/);
  });
  test('an advisory run still exits 2 when a file cannot be read', () => {
    assert.equal(run(['--advisory', '--report', 'nope.json'], PKG).code, 2);
  });
  test('an unknown option exits 2 with the usage line, and an option with no value exits 2', () => {
    const r = run(['--fix'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /usage: quality-gate/);
    assert.equal(run(['--gate'], PKG).code, 2);
    assert.equal(run(['--report', '--advisory'], PKG).code, 2);
  });
  test('a missing file exits 2 and names it; broken JSON exits 2 and names the file', () => {
    assert.match(run(['--report', 'nope.json'], PKG).out, /cannot read nope\.json/);
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-'));
    fs.writeFileSync(path.join(d, 'bad.json'), '{ nope');
    const r = run(['--report', path.join(d, 'bad.json')], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /bad\.json: not valid JSON/);
  });
});
