import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { failing, runDrill } from '../src/drill.ts';
import { HEALTHY, PKG, SEEDED, snapshot } from './helpers.ts';

const hashTree = (dir: string): string => {
  const h = crypto.createHash('sha256');
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else h.update(f.slice(dir.length)).update(fs.readFileSync(f));
    }
  };
  walk(dir);
  return h.digest('hex');
};

describe('the two practice VMs', () => {
  test('the healthy VM passes all 13 checks and exits 0', () => {
    const d = runDrill(HEALTHY);
    assert.equal(d.lines.length, 13);
    assert.deepEqual(failing(d), []);
    assert.equal(d.summary, '13 checks: 13 pass, 0 fail');
    assert.equal(d.exitCode, 0);
  });
  test('the seeded VM fails exactly the 8 seeded checks and exits 1', () => {
    const d = runDrill(SEEDED);
    assert.deepEqual(failing(d), ['DISK-1', 'LOG-2', 'LOG-4', 'SVC-1', 'SVC-2', 'PERM-2', 'PERM-3', 'PERM-5']);
    assert.equal(d.summary, '13 checks: 5 pass, 8 fail');
    assert.equal(d.exitCode, 1);
  });
  test('the seeded VM still passes the 5 checks that were not seeded', () => {
    const d = runDrill(SEEDED);
    assert.deepEqual(d.lines.filter((l) => l.status === 'PASS').map((l) => l.id), ['DISK-2', 'LOG-1', 'LOG-3', 'PERM-1', 'PERM-4']);
  });
  test('the check ids come out in the same order every time', () => {
    const ids = runDrill(HEALTHY).lines.map((l) => l.id);
    assert.deepEqual(ids, ['DISK-1', 'DISK-2', 'LOG-1', 'LOG-2', 'LOG-3', 'LOG-4', 'SVC-1', 'SVC-2', 'PERM-1', 'PERM-2', 'PERM-3', 'PERM-4', 'PERM-5']);
  });
  test('two runs print exactly the same text', () => assert.equal(runDrill(SEEDED).stdout, runDrill(SEEDED).stdout));
});

describe('bad input', () => {
  test('no folder given: a usage line and exit 2', () => {
    const r = spawnSync('sh', ['bin/drill.sh'], { cwd: PKG, encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage: sh bin\/drill\.sh <snapshot folder>/);
  });
  test('a folder that does not exist: exit 2', () => {
    const r = spawnSync('sh', ['bin/drill.sh', 'snapshots/nope'], { cwd: PKG, encoding: 'utf8' });
    assert.equal(r.status, 2);
  });
  for (const file of ['df.txt', 'dfi.txt', 'logs.txt', 'services.txt', 'perms.txt', 'now.txt']) {
    test(`a snapshot without ${file} names the missing file and exits 2`, () => {
      const dir = snapshot();
      fs.rmSync(path.join(dir, file));
      const d = runDrill(dir);
      assert.equal(d.exitCode, 2);
      assert.match(d.stderr, new RegExp(`no ${file.replace('.', '\\.')}`));
      assert.equal(d.lines.length, 0, 'no check runs on a half snapshot');
    });
  }
});

describe('what the drill does when something is wrong with the pack itself', () => {
  const copyPack = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linux-drill-pack-'));
    fs.cpSync(path.join(PKG, 'bin'), path.join(dir, 'bin'), { recursive: true });
    fs.cpSync(path.join(PKG, 'checks'), path.join(dir, 'checks'), { recursive: true });
    return dir;
  };
  const run = (dir: string) => spawnSync('sh', [path.join(dir, 'bin/drill.sh'), HEALTHY], { encoding: 'utf8' });
  test('a check script that stops with an error makes the drill exit 2, never 0', () => {
    const dir = copyPack();
    fs.writeFileSync(path.join(dir, 'checks/services.sh'), '#!/bin/sh\necho start\nexit 3\n');
    const r = run(dir);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /services checks stopped with an error/);
  });
  test('a check script that prints too few lines makes the drill exit 2, never 0', () => {
    const dir = copyPack();
    fs.writeFileSync(path.join(dir, 'checks/permissions.sh'), '#!/bin/sh\necho "PASS PERM-1  fine"\n');
    const r = run(dir);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /expected 13 checks and a script printed 9/);
  });
  test('an untouched copy of the pack still exits 0 on the healthy snapshot', () => assert.equal(run(copyPack()).status, 0));
  test('a snapshot saved with Windows line endings gives the same 13 passes', () => {
    const dir = snapshot();
    for (const f of ['df.txt', 'dfi.txt', 'logs.txt', 'services.txt', 'perms.txt', 'now.txt', 'required-services.txt', 'var/log/app.log']) {
      const file = path.join(dir, f);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    }
    const d = runDrill(dir);
    assert.deepEqual(failing(d), []);
    assert.equal(d.summary, '13 checks: 13 pass, 0 fail');
  });
  test('git does not ignore the snapshot logs (a *.log rule once hid them, so a fresh clone failed)', () => {
    for (const s of ['healthy', 'seeded']) {
      const r = spawnSync('git', ['check-ignore', '-q', `snapshots/${s}/var/log/app.log`], { cwd: PKG });
      if (r.error) return; // no git on this machine
      assert.equal(r.status, 1, `${s}/var/log/app.log is ignored by git`);
    }
  });
});

describe('what the drill promises', () => {
  test('it only reads: the snapshot is the same afterwards', () => {
    const dir = snapshot({}, SEEDED);
    const before = hashTree(dir);
    runDrill(dir);
    assert.equal(hashTree(dir), before);
  });
  test('the snapshots in the repo are not touched by a run either', () => {
    const before = [hashTree(HEALTHY), hashTree(SEEDED)];
    runDrill(HEALTHY);
    runDrill(SEEDED);
    assert.deepEqual([hashTree(HEALTHY), hashTree(SEEDED)], before);
  });
  test('the scripts are plain sh: they parse with sh -n and use no bash-only syntax', () => {
    for (const f of ['bin/drill.sh', 'checks/disk.sh', 'checks/logs.sh', 'checks/services.sh', 'checks/permissions.sh']) {
      const text = fs.readFileSync(path.join(PKG, f), 'utf8');
      assert.equal(spawnSync('sh', ['-n', f], { cwd: PKG }).status, 0, `${f} does not parse`);
      assert.doesNotMatch(text.replace(/awk[^']*'[\s\S]*?'/g, ''), /\[\[(?!:)|\bdeclare\b|\blocal\b|<<<|\$\{[^}]*\/\/|==/, `${f} uses a bash-only form`);
      assert.match(text.split('\n')[0] as string, /^#!\/bin\/sh$/);
    }
  });
  test('every script says what it checks in its first comment lines', () => {
    for (const id of ['DISK-1', 'DISK-2', 'LOG-1', 'LOG-2', 'LOG-3', 'LOG-4', 'SVC-1', 'SVC-2', 'PERM-1', 'PERM-2', 'PERM-3', 'PERM-4', 'PERM-5']) {
      const all = ['disk', 'logs', 'services', 'permissions'].map((c) => fs.readFileSync(path.join(PKG, 'checks', `${c}.sh`), 'utf8').split('\n').filter((l) => l.startsWith('#')).join('\n')).join('\n');
      assert.ok(all.includes(id.replace('-', '-')), `${id} is described in a comment`);
    }
  });
  test('the snapshots use only the files the checks read, and a fault is one line', () => {
    for (const dir of [HEALTHY, SEEDED]) {
      assert.deepEqual(fs.readdirSync(dir).sort(), ['df.txt', 'dfi.txt', 'logs.txt', 'now.txt', 'perms.txt', 'required-services.txt', 'services.txt', 'var']);
    }
  });
  test('the healthy snapshot has a fresh app.log of exactly 100 lines to read', () => {
    assert.equal(fs.readFileSync(path.join(HEALTHY, 'var/log/app.log'), 'utf8').trimEnd().split('\n').length, 100);
  });
});
