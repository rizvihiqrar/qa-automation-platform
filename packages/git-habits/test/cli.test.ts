import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { parseArgs, run } from '../src/cli.ts';
import { PKG, makeRepo } from '../src/fixture.ts';

const GOOD = path.join(PKG, 'examples/protection-good.json');
const WEAK = path.join(PKG, 'examples/protection-weak.json');
const tmp = (name: string, text: string): string => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'git-habits-cli-')), name);
  fs.writeFileSync(f, text);
  return f;
};

describe('arguments', () => {
  test('--repo and --protection each take a value', () => assert.deepEqual(parseArgs(['--repo', 'a', '--protection', 'b']), { json: false, repo: 'a', protection: 'b' }));
  test('--json is a switch', () => assert.equal(parseArgs(['--json']).json, true));
  test('a missing value is an input error', () => assert.throws(() => parseArgs(['--repo']), /--repo needs a value/));
  test('an option as the value is an input error', () => assert.throws(() => parseArgs(['--repo', '--json']), /needs a value/));
  test('an unknown option is an input error', () => assert.throws(() => parseArgs(['--verbose']), /unknown option --verbose/));
});

describe('exit codes and output', () => {
  test('a passing protection file exits 0 and says 8 pass', () => {
    const r = run(['--protection', GOOD]);
    assert.equal(r.code, 0);
    assert.match(r.out, /8 habits: 8 pass, 0 fail\n$/);
  });
  test('a weak protection file exits 1 and lists 7 failures', () => {
    const r = run(['--protection', WEAK]);
    assert.equal(r.code, 1);
    assert.equal(r.out.split('\n').filter((l) => l.startsWith('FAIL ')).length, 7);
    assert.match(r.out, /8 habits: 1 pass, 7 fail/);
  });
  test('a repository and a settings file together make 14 lines and one summary', () => {
    const r = run(['--repo', makeRepo('tidy'), '--protection', GOOD]);
    assert.equal(r.code, 0);
    assert.match(r.out, /14 habits: 14 pass, 0 fail/);
  });
  test('the seeded repository exits 1', () => assert.equal(run(['--repo', makeRepo('seeded')]).code, 1));
  test('--json prints the results and the number failed', () => {
    const r = run(['--protection', WEAK, '--json']);
    const data = JSON.parse(r.out) as { results: { id: string; status: string }[]; failed: number };
    assert.equal(data.failed, 7);
    assert.equal(data.results.length, 8);
    assert.equal(data.results[0]?.id, 'PROT-1');
    assert.equal(r.code, 1);
  });
  test('no input at all exits 2 and says what to give', () => {
    const r = run([]);
    assert.equal(r.code, 2);
    assert.match(r.err, /give --repo <folder>, --protection <file>, or both/);
  });
  test('a folder that is not a repository exits 2', () => assert.equal(run(['--repo', os.tmpdir()]).code, 2));
  test('a missing settings file exits 2 and names it', () => {
    const r = run(['--protection', path.join(os.tmpdir(), 'nope-settings.json')]);
    assert.equal(r.code, 2);
    assert.match(r.err, /cannot read .*nope-settings\.json/);
  });
  test('settings that are not JSON exit 2', () => assert.match(run(['--protection', tmp('p.json', '{ nope')]).err, /is not valid JSON/));
  test('settings that are a list exit 2', () => assert.match(run(['--protection', tmp('p.json', '[1, 2]')]).err, /must hold one JSON object/));
  test('settings that are null exit 2', () => assert.equal(run(['--protection', tmp('p.json', 'null')]).code, 2));
  test('an error never prints a result line on stdout', () => assert.equal(run(['--repo', os.tmpdir()]).out, ''));
});

describe('when git itself fails', () => {
  test('a broken .git folder is an input error (exit 2), not a crash that looks like a failed habit', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-habits-broken-'));
    fs.mkdirSync(path.join(dir, '.git'));
    const r = run(['--repo', dir]);
    assert.equal(r.code, 2);
    assert.match(r.err, /^git-habits: git .* failed/);
  });
});

describe('the real command line', () => {
  test('the file starts with a node shebang so the bin entry works after npm link', () => {
    assert.equal(fs.readFileSync(path.join(PKG, 'src/cli.ts'), 'utf8').split('\n')[0], '#!/usr/bin/env node');
  });
  const cli = (args: string[]) => spawnSync('node', ['src/cli.ts', ...args], { cwd: PKG, encoding: 'utf8' });
  test('exit code and text come through a real process', () => {
    const r = cli(['--protection', WEAK]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /FAIL PROT-1 {2}a pull request is required but needs 0 approving reviews/);
  });
  test('an input error goes to stderr with exit 2', () => {
    const r = cli(['--bogus']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^git-habits: unknown option --bogus/);
    assert.equal(r.stdout, '');
  });
  test('the bin entry in package.json points at this file', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')) as { bin: Record<string, string> };
    assert.equal(pkg.bin['git-habits'], 'src/cli.ts');
    assert.ok(fs.existsSync(path.join(PKG, pkg.bin['git-habits'] as string)));
  });
});
