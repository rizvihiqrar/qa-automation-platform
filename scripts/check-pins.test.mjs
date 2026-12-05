import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const packages = fs
  .readdirSync(path.join(ROOT, 'packages'))
  .filter((p) => fs.existsSync(path.join(ROOT, 'packages', p, 'requirements.txt')));

test('every line of every Python requirements file is an exact pin', () => {
  assert.ok(packages.length >= 3);
  for (const p of [...packages, 'pip-audit']) {
    const lines = fs.readFileSync(path.join(ROOT, p === 'pip-audit' ? 'scripts' : 'packages', p, 'requirements.txt'), 'utf8').split(/\r?\n/);
    for (const line of lines.filter((l) => l && !l.startsWith('#'))) {
      assert.match(line, /^[\w.-]+(\[[\w,-]+\])?==[\w.]+( ; .+)?$/, `${p}: ${line}`);
    }
  }
});

test('every CI job that installs a requirements file then checks nothing is left unpinned', () => {
  const lines = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8').split(/\r?\n/);
  const installs = lines.flatMap((l, i) => (l.includes('pip install -r requirements.txt') ? [i] : []));
  assert.ok(installs.length >= 5);
  for (const i of installs) {
    assert.match(lines[i + 1], /run: python \.\.\/\.\.\/scripts\/check-pins\.py requirements\.txt$/, `ci.yml line ${i + 1}`);
  }
});
