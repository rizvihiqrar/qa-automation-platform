import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { execute, parseFlags, UsageError } from '../src/cli.ts';
import { CLI, DEMO, PKG, rawConfig, tempDir, writeIn } from './helpers.ts';

const spawn = (args: string[], file = CLI) => {
  const r = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', cwd: tempDir() });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const cfg = (dir: string) => writeIn(dir, 'rollout.json', JSON.stringify(rawConfig({ stages: [{ percent: 5 }, { percent: 25 }, { percent: 100 }] })));
const row = (stage: string, errors = 1) => ({ stage, requests: 1000, errors, slow: 0, p95Ms: 300 });
const withRows = (dir: string, rows: unknown[], name = 'obs.json') => writeIn(dir, name, JSON.stringify(rows));

describe('flags', () => {
  test('a valued flag and a plain flag', () => {
    const f = parseFlags(['--config', 'x', '--json'], ['--config'], ['--json']);
    assert.equal(f.values.get('--config'), 'x');
    assert.ok(f.plain.has('--json'));
  });
  test('an unknown option is refused', () => assert.throws(() => parseFlags(['--nope'], [], []), /Unknown option --nope/));
  test('a stray word is refused', () => assert.throws(() => parseFlags(['hello'], [], []), /Unexpected argument "hello"/));
  test('a flag with no value is refused', () => assert.throws(() => parseFlags(['--config'], ['--config'], []), /--config needs a value/));
  test('a flag followed by a flag has no value', () => assert.throws(() => parseFlags(['--config', '--json'], ['--config'], ['--json']), UsageError));
  test('a repeated flag is refused', () => assert.throws(() => parseFlags(['--config', 'a', '--config', 'b'], ['--config'], []), /twice/));
});

describe('exit codes', () => {
  test('a completed rollout exits 0', () => {
    const dir = tempDir();
    const r = execute(['--config', cfg(dir), '--observations', withRows(dir, [row('5%'), row('25%'), row('100%')])]);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /COMPLETED/);
  });
  test('a rollback exits 1', () => {
    const dir = tempDir();
    const r = execute(['--config', cfg(dir), '--observations', withRows(dir, [row('5%'), row('25%', 60), row('100%')])]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /Automatic rollback at 25%/);
  });
  test('a hold exits 1', () => {
    const dir = tempDir();
    const r = execute(['--config', cfg(dir), '--observations', withRows(dir, [row('5%')])]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /HELD/);
  });
  test('no arguments exits 2 with the usage', () => {
    const r = execute([]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Give the rollout config/);
    assert.match(r.stderr, /Usage:/);
  });
  test('config without observations exits 2', () => assert.match(execute(['--config', cfg(tempDir())]).stderr, /Give the numbers seen at each stage/));
  test('an unknown option exits 2', () => assert.equal(execute(['--nope']).code, 2));
  test('a missing config file exits 2 and says which file', () => {
    const r = execute(['--config', 'nope.json', '--observations', 'x.json']);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Cannot read the config file nope.json/);
  });
  test('a bad config lists every problem and exits 2', () => {
    const dir = tempDir();
    const r = execute(['--config', writeIn(dir, 'c.json', '{"service":"","release":"","stages":[]}'), '--observations', withRows(dir, [])]);
    assert.equal(r.code, 2);
    assert.ok(r.stderr.split('\n').filter((l) => l.startsWith('- ')).length >= 3);
  });
  test('bad observations exit 2', () => {
    const dir = tempDir();
    const r = execute(['--config', cfg(dir), '--observations', withRows(dir, [{ stage: '5%', requests: -5, errors: 0, slow: 0 }])]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /requests: must be a whole number/);
  });
  test('an observation for an unknown stage exits 2', () => {
    const dir = tempDir();
    assert.equal(execute(['--config', cfg(dir), '--observations', withRows(dir, [row('9%')])]).code, 2);
  });
  test('nothing is written to stdout on bad input', () => assert.equal(execute(['--nope']).stdout, ''));
  test('a CSV file works', () => {
    const dir = tempDir();
    const csv = writeIn(dir, 'obs.csv', 'stage,requests,errors,slow,p95Ms\n5%,1000,1,0,300\n25%,1000,1,0,300\n100%,1000,1,0,300\n');
    assert.equal(execute(['--config', cfg(dir), '--observations', csv]).code, 0);
  });
  test('a bad CSV exits 2', () => {
    const dir = tempDir();
    assert.equal(execute(['--config', cfg(dir), '--observations', writeIn(dir, 'obs.csv', 'stage,requests\n5%,1\n')]).code, 2);
  });
});

describe('--json', () => {
  test('prints one JSON document', () => {
    const dir = tempDir();
    const r = execute(['--config', cfg(dir), '--observations', withRows(dir, [row('5%'), row('25%', 60), row('100%')]), '--json']);
    const j = JSON.parse(r.stdout) as { outcome: string; rollback: { stage: string }; stages: unknown[]; exitCode: number };
    assert.deepEqual([j.outcome, j.rollback.stage, j.stages.length, j.exitCode], ['rolled-back', '25%', 3, 1]);
  });
  test('the exit code still follows the outcome', () => {
    const dir = tempDir();
    assert.equal(execute(['--config', cfg(dir), '--observations', withRows(dir, [row('5%'), row('25%'), row('100%')]), '--json']).code, 0);
  });
  test('a bad input gives no JSON, only the messages', () => {
    const r = execute(['--config', 'nope.json', '--observations', 'x', '--json']);
    assert.equal(r.stdout, '');
    assert.equal(r.code, 2);
  });
});

describe('--scenario', () => {
  test('runs a seeded scenario', () => {
    const r = execute(['--scenario', 'error-spike-at-25']);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /Automatic rollback at 25%/);
  });
  test('the clean scenario exits 0', () => assert.equal(execute(['--scenario', 'clean-rollout']).code, 0));
  test('the too-little-traffic scenario exits 1 and says HELD', () => {
    const r = execute(['--scenario', 'too-little-traffic-at-5']);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /HELD/);
  });
  test('an unknown scenario exits 2 and lists the names', () => {
    const r = execute(['--scenario', 'nope']);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Scenarios: clean-rollout, error-spike-at-25/);
  });
  test('--scenario with --config is refused', () => assert.match(execute(['--scenario', 'clean-rollout', '--config', 'x']).stderr, /cannot be used with/));
  test('--scenarios alone is refused', () => assert.match(execute(['--scenarios', 'x.json']).stderr, /used together with --scenario/));
  test('a scenarios file of your own', () => {
    const dir = tempDir();
    const file = path.join(PKG, 'examples', 'seeded-scenarios.json');
    fs.copyFileSync(file, path.join(dir, 's.json'));
    assert.equal(execute(['--scenario', 'clean-rollout', '--scenarios', path.join(dir, 's.json')]).code, 0);
  });
  test('a missing scenarios file exits 2', () => assert.equal(execute(['--scenario', 'x', '--scenarios', 'nope.json']).code, 2));
  test('--json works with a scenario', () => assert.equal((JSON.parse(execute(['--scenario', 'clean-rollout', '--json']).stdout) as { outcome: string }).outcome, 'completed'));
});

describe('as a separate process', () => {
  test('a rollback exits 1', () => {
    const r = spawn(['--scenario', 'slow-requests-at-50']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /ROLLBACK/);
  });
  test('bad input exits 2 and writes to stderr', () => {
    const r = spawn(['--config', 'nope.json', '--observations', 'x.json']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Cannot read/);
    assert.equal(r.stdout, '');
  });
  test('the clean scenario exits 0', () => assert.equal(spawn(['--scenario', 'clean-rollout']).status, 0));
  test('the demo exits 1 on purpose and prints the six scenarios', () => {
    const r = spawn([], DEMO);
    assert.equal(r.status, 1);
    assert.equal(r.stdout.split('as expected').length - 1, 6);
  });
});

describe('the usage matches the flags', () => {
  test('no --seed flag is documented or accepted', () => {
    assert.doesNotMatch(fs.readFileSync(CLI, 'utf8'), /--seed/);
    assert.match(execute(['--seed', '3']).stderr, /Unknown option --seed/);
  });
  test('every flag in the file header is accepted by the parser', () => {
    const header = fs.readFileSync(CLI, 'utf8').split('\n').slice(0, 5).join('\n');
    for (const m of header.matchAll(/--[a-z]+/g)) assert.ok(!/Unknown option/.test(execute([m[0], 'x']).stderr), m[0]);
  });
});
