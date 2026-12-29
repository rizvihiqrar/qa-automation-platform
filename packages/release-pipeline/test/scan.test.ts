import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import type { Fixture } from '../src/fixture.ts';
import { scan, scanDist, SCAN_RULES, SECRET_PATTERNS } from '../src/scan.ts';
import { built, ctxOf, distOf } from './helpers.ts';

const open: Fixture[] = [];
const fresh = (): Fixture => {
  const f = built();
  open.push(f);
  return f;
};
afterEach(() => open.splice(0).forEach((f) => f.cleanup()));
const verdicts = (f: Fixture): Record<string, boolean> => Object.fromEntries(scanDist(ctxOf(f)).map((x) => [x.id, x.pass]));
const failing = (f: Fixture): string[] => Object.entries(verdicts(f)).filter(([, p]) => !p).map(([id]) => id);
const addToApp = (f: Fixture, text: string): void => fs.appendFileSync(path.join(distOf(f), 'app.mjs'), `\n${text}\n`);

describe('scan: a clean build', () => {
  test('passes all five rules', () => {
    const f = fresh();
    assert.equal(SCAN_RULES.length, 5);
    assert.deepEqual(failing(f), []);
  });
  test('writes results/scan.json with passed and a summary, for the Release Gate', () => {
    const f = fresh();
    scan(ctxOf(f));
    const j = JSON.parse(fs.readFileSync(path.join(f.work, 'results', 'scan.json'), 'utf8')) as { passed: boolean; summary: string };
    assert.equal(j.passed, true);
    assert.equal(j.summary, '5 of 5 scan rules passed');
  });
});

describe('SC-1 secrets', () => {
  const samples: Array<[string, string]> = [
    ['AWS access key id', "const k = 'AKIAIOSFODNN7EXAMPLE';"],
    ['private key block', '// -----BEGIN RSA PRIVATE KEY-----'],
    ['private key block', '// -----BEGIN PRIVATE KEY-----'],
    ['GitHub token', 'const t = "ghp_' + 'a'.repeat(36) + '";'],
    ['hard-coded password', "const password = 'hunter2hunter2';"],
    ['hard-coded password', 'const config = { apiKey: "abcdef123456" };'],
  ];
  for (const [name, line] of samples) {
    test(`finds a ${name}: ${line.slice(0, 30)}`, () => {
      const f = fresh();
      addToApp(f, line);
      assert.ok(scanDist(ctxOf(f)).find((x) => x.id === 'SC-1' && !x.pass && x.detail.includes(name)));
    });
  }
  test('lets near misses through: a short key, a short password, a placeholder with no value', () => {
    const f = fresh();
    addToApp(f, "const a = 'AKIA1234'; const password = 'abc'; const token = process.env.TOKEN; const passwordPrompt = 'Enter it';");
    assert.ok(verdicts(f)['SC-1']);
  });
  test('every pattern is tested above', () => assert.equal(new Set(samples.map((s) => s[0])).size, SECRET_PATTERNS.length));
});

describe('SC-2 environment and key files', () => {
  for (const name of ['.env', '.env.production', 'id_rsa', 'server.pem', 'tls.key', 'cert.p12', 'cert.pfx', 'sub/.env']) {
    test(`finds ${name}`, () => {
      const f = fresh();
      fs.mkdirSync(path.dirname(path.join(distOf(f), name)), { recursive: true });
      fs.writeFileSync(path.join(distOf(f), name), 'x');
      assert.ok(failing(f).includes('SC-2'));
    });
  }
  test('does not mind a file that only has env or key in its name', () => {
    const f = fresh();
    fs.writeFileSync(path.join(distOf(f), 'environment.txt'), 'x');
    fs.writeFileSync(path.join(distOf(f), 'keyboard.md'), 'x');
    assert.ok(verdicts(f)['SC-2']);
  });
});

describe('SC-3 tests and source maps', () => {
  for (const name of ['app.test.mjs', 'app.spec.js', 'app.mjs.map', 'test/app.mjs']) {
    test(`finds ${name}`, () => {
      const f = fresh();
      fs.mkdirSync(path.dirname(path.join(distOf(f), name)), { recursive: true });
      fs.writeFileSync(path.join(distOf(f), name), 'x');
      assert.ok(failing(f).includes('SC-3'));
    });
  }
});

describe('SC-4 the manifest', () => {
  test('a changed file is found', () => {
    const f = fresh();
    addToApp(f, '// changed');
    assert.deepEqual(failing(f), ['SC-4']);
  });
  test('an extra file, a missing file, a tampered checksum and a missing manifest are found', () => {
    let f = fresh();
    fs.writeFileSync(path.join(distOf(f), 'extra.txt'), 'x');
    assert.ok(failing(f).includes('SC-4'));
    f = fresh();
    fs.rmSync(path.join(distOf(f), 'VERSION'));
    assert.ok(failing(f).includes('SC-4'));
    f = fresh();
    const mf = path.join(distOf(f), 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8')) as { checksum: string };
    m.checksum = '0'.repeat(64);
    fs.writeFileSync(mf, JSON.stringify(m));
    assert.ok(failing(f).includes('SC-4'));
    f = fresh();
    fs.rmSync(path.join(distOf(f), 'manifest.json'));
    assert.ok(failing(f).includes('SC-4'));
  });
});

describe('SC-5 imports', () => {
  test('a library import is found; node: modules and relative files are fine', () => {
    let f = fresh();
    addToApp(f, "import leftPad from 'left-pad';");
    assert.ok(scanDist(ctxOf(f)).find((x) => x.id === 'SC-5' && !x.pass && x.detail.includes('left-pad')));
    f = fresh();
    addToApp(f, "import os from 'node:os';\nimport x from './other.mjs';\nimport y from '../up.mjs';");
    assert.ok(verdicts(f)['SC-5']);
  });
  test('a require of a library is found, a require of a node: module is not', () => {
    let f = fresh();
    addToApp(f, "const l = require('lodash');");
    assert.ok(failing(f).includes('SC-5'));
    f = fresh();
    addToApp(f, "const l = require('node:fs');");
    assert.ok(verdicts(f)['SC-5']);
  });
  test('a dynamic import of a library is found, of a built-in or relative file is not', () => {
    let f = fresh();
    addToApp(f, "const x = await import('lodash');");
    assert.ok(failing(f).includes('SC-5'));
    f = fresh();
    addToApp(f, "const a = await import('node:os'); const b = await import('./x.mjs');");
    assert.ok(verdicts(f)['SC-5']);
  });
  test('a side-effect import of a library is found', () => {
    const f = fresh();
    addToApp(f, "import 'polyfill';");
    assert.ok(failing(f).includes('SC-5'));
  });
});

describe('the rules do not hide each other', () => {
  test('a secret and a library together fail both', () => {
    const f = fresh();
    addToApp(f, "const k = 'AKIAIOSFODNN7EXAMPLE';\nimport z from 'zod';");
    const bad = failing(f);
    assert.ok(bad.includes('SC-1') && bad.includes('SC-5'));
  });
});
