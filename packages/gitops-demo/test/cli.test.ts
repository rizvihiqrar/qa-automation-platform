import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { parseArgs, run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

describe('gitops-sync reading a saved cluster', () => {
  test('a cluster that matches Git passes all six rules and exits 0', async () => {
    const r = await run(['--live', 'fixtures/live-synced.json'], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /6 of 6 rules passed/);
    assert.match(r.out, /Application desk-queue: Synced, Healthy/);
    assert.match(r.out, /^Git: 4 objects in repo\/apps\/desk-queue; namespaces desk-gitops$/m);
  });
  test('a cluster changed by hand fails four rules, names each change and exits 1', async () => {
    const r = await run(['--live', 'fixtures/live-drifted.json'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /Application desk-queue: OutOfSync, Degraded/);
    for (const part of ['Service/desk-queue is in Git', 'spec.replicas: is 5, Git says 2', 'image: is "desk-queue:2.0.0"', 'env[EXTRA]', 'ConfigMap/stray']) assert.ok(r.out.includes(part), part);
  });
  test('a Git folder that holds a Secret fails GD-5 even when the cluster matches', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-cli-'));
    for (const f of fs.readdirSync(path.join(PKG, 'repo/apps/desk-queue'))) fs.copyFileSync(path.join(PKG, 'repo/apps/desk-queue', f), path.join(d, f));
    fs.writeFileSync(path.join(d, '40-secret.yaml'), 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: db\n  namespace: desk-gitops\nstringData:\n  password: hunter2\n');
    const r = await run(['--live', 'fixtures/live-synced.json', '--dir', d], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /FAIL GD-5/);
    assert.ok(!r.out.includes('hunter2'), 'the secret value is never printed');
  });
});

describe('gitops-sync in watch mode', () => {
  test('an error in one cycle is printed and the next cycle still runs', async () => {
    const lines: string[] = [];
    const r = await run(['--watch', '1', '--cycles', '2', '--dir', 'no-such-folder'], PKG, (s) => lines.push(s));
    assert.equal(r.code, 2);
    assert.equal(lines.filter((l) => /^cycle \d: error: .*is not a folder/.test(l)).length, 2);
  });
});

describe('gitops-sync input errors exit 2', () => {
  const cases: [string[], RegExp][] = [
    [['--fix'], /unknown option --fix/],
    [['--dir'], /--dir needs a value/],
    [['--dir', '--heal'], /--dir needs a value/],
    [['--wait', 'abc'], /--wait needs a whole number/],
    [['--watch', '0'], /--watch needs a whole number/],
    [['--live', 'fixtures/live-synced.json', '--heal'], /cannot be used with --heal or --watch/],
    [['--live', 'fixtures/live-synced.json', '--watch', '5'], /cannot be used with --heal or --watch/],
    [['--cycles', '3'], /--cycles only makes sense with --watch/],
    [['--live', 'fixtures/nope.json'], /cannot be read as JSON/],
    [['--live', 'package.json'], /not a saved cluster/],
    [['--live', 'fixtures/live-synced.json', '--dir', 'no-such-folder'], /is not a folder/],
    [['constructor', 'x'], /unknown option constructor/],
  ];
  test('every bad option, number, file and folder says why', async () => {
    for (const [args, expected] of cases) {
      const r = await run(args, PKG);
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.out, expected, args.join(' '));
    }
  });
  test('the defaults point at the folder in this package, and options are read in any order', () => {
    const o = parseArgs(['--wait', '5', '--heal', '--cycles', '2', '--watch', '3'], PKG);
    assert.ok(typeof o !== 'string');
    assert.equal(o.wait, 5);
    assert.equal(o.watch, 3);
    assert.equal(o.cycles, 2);
    assert.equal(o.heal, true);
    assert.equal(path.relative(PKG, o.dir).split(path.sep).join('/'), 'repo/apps/desk-queue');
  });
});
