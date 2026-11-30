// The eval runs tests a model wrote. They must not get the API key or any other
// secret: not in their own environment, and not through the process that starts them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testRunEnv, credentialsHeld, scoreRun, parseEvalArgs, generateAll, modelsSummary } from '../src/eval.ts';
import type { MessagesClient } from '../src/generator.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = path.join(PACKAGE_DIR, 'eval', 'runs');
const SECRETS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'GITHUB_TOKEN', 'ACTIONS_RUNTIME_TOKEN', 'NPM_TOKEN', 'SOME_NEW_SECRET'];

// Written here, not by a model, and it opens no browser.
const SPEC = [
  "import { test, expect } from '@playwright/test';",
  "test('no secret in the environment @smoke', () => {",
  `  const seen = ${JSON.stringify(SECRETS)}.filter((name) => process.env[name] !== undefined);`,
  '  expect(seen).toEqual([]);',
  '});',
  '',
].join('\n');

// A run folder under eval/runs (where @playwright/test resolves), removed afterwards.
function withRunDir(body: (runDir: string) => void): void {
  const runDir = fs.mkdtempSync(path.join(RUNS, 'env-check-'));
  try {
    body(runDir);
  } finally {
    fs.rmSync(runDir, { recursive: true, force: true });
  }
}

const cli = (args: string[], env: Record<string, string>) => spawnSync(process.execPath, ['src/eval.ts', ...args], {
  cwd: PACKAGE_DIR,
  encoding: 'utf8',
  env: { ...testRunEnv(process.env), ...env },
});

test('testRunEnv keeps what a test run needs and drops every secret', () => {
  const kept = {
    Path: '/bin', HOME: '/home/x', CI: 'true', SAUCEDEMO_PASSWORD: 'demo', PLAYWRIGHT_BROWSERS_PATH: '/pw',
    NODE_EXTRA_CA_CERTS: '/ca.pem', LD_LIBRARY_PATH: '/lib',
  };
  const source = { ...kept, ...Object.fromEntries(SECRETS.map((name) => [name, 'do-not-pass'])) };
  assert.deepEqual(testRunEnv(source), kept);
});

// A real Playwright run through scoreRun, as the eval makes it.
test('a spec run by the eval cannot read the API key', () => {
  const saved = Object.fromEntries(SECRETS.map((name) => [name, process.env[name]]));
  try {
    for (const name of SECRETS) process.env[name] = 'do-not-pass';
    withRunDir((runDir) => {
      fs.writeFileSync(path.join(runDir, 'env.spec.js'), SPEC);
      const { totals } = scoreRun(runDir, 'env-check');
      assert.deepEqual([totals.testsRun, totals.testsPassed], [1, 1]);
    });
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('--score refuses to start while an API key is set, and runs nothing', () => {
  assert.deepEqual(credentialsHeld({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: '', HOME: '/h' }), ['ANTHROPIC_API_KEY']);
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) {
    withRunDir((runDir) => {
      fs.writeFileSync(path.join(runDir, 'env.spec.js'), SPEC);
      const res = cli(['--score', runDir], { [name]: 'do-not-pass' });
      assert.equal(res.status, 1);
      assert.match(res.stderr, new RegExp(`Unset ${name} before scoring`));
      assert.deepEqual(fs.readdirSync(runDir), ['env.spec.js']);
    });
  }
});

// With no feature files there is nothing to send, so no call is made.
test('--generate saves the run and tests nothing', () => {
  const inputs = fs.mkdtempSync(path.join(os.tmpdir(), 'no-features-'));
  const label = `env-check-generate-${process.pid}`;
  const runDir = path.join(RUNS, label);
  try {
    const res = cli(['--generate', '--label', label, '--inputs', inputs], { ANTHROPIC_API_KEY: 'sk-ant-not-a-key' });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, new RegExp(`--score \\S*${label} --label ${label}`));
    assert.deepEqual(fs.readdirSync(runDir), ['meta.json']);
  } finally {
    fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(inputs, { recursive: true, force: true });
  }
});

test('a re-score is labelled with the run folder, not the day', () => {
  assert.equal(parseEvalArgs(['--score', 'eval/runs/run-1'], '2026-11-29').label, 'run-1');
  assert.equal(parseEvalArgs(['--score', 'eval/runs/run-1', '--label', 'named']).label, 'named');
  assert.equal(parseEvalArgs(['--generate'], '2026-11-29').label, '2026-11-29');
});

test('a run records the model that answered each file, so a fallback on an early one shows', async () => {
  const inputs = fs.mkdtempSync(path.join(os.tmpdir(), 'features-'));
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
  const answers = ['fallback-model', 'asked-model', 'asked-model'];
  const client: MessagesClient = {
    beta: { messages: { create: async () => ({ model: answers.shift()!, stop_reason: 'end_turn', content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 1, output_tokens: 1 } }) } },
  };
  try {
    for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(inputs, `${name}.txt`), name);
    await generateAll(inputs, runDir, client);
    const meta = JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'));
    assert.deepEqual(meta.models, { a: 'fallback-model', b: 'asked-model', c: 'asked-model' });
    assert.equal(meta.model, 'asked-model, fallback-model');
  } finally {
    fs.rmSync(inputs, { recursive: true, force: true });
    fs.rmSync(runDir, { recursive: true, force: true });
  }
});

test('a run with one model names it once, and a run with no files names none', () => {
  assert.equal(modelsSummary({ a: 'm', b: 'm' }), 'm');
  assert.equal(modelsSummary({}), 'none');
});

// A client that answers the first calls and then stops early, counting every call.
function failingAfter(good: number): MessagesClient & { calls: number } {
  const client = {
    calls: 0,
    beta: { messages: { create: async () => ({ model: 'asked-model', stop_reason: ++client.calls > good ? 'pause_turn' : 'end_turn', content: [{ type: 'text' as const, text: 'x' }], usage: { input_tokens: 1, output_tokens: 1 } }) } },
  };
  return client;
}

test('a run that fails partway records the specs it saved, and its folder is not used again', async () => {
  const inputs = fs.mkdtempSync(path.join(os.tmpdir(), 'features-'));
  const runDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'run-')), 'run-1');
  try {
    for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(inputs, `${name}.txt`), name);
    await assert.rejects(generateAll(inputs, runDir, failingAfter(2)), /pause_turn/);
    assert.deepEqual(fs.readdirSync(runDir).sort(), ['a.spec.js', 'b.spec.js', 'meta.json']);
    const meta = () => JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'));
    assert.deepEqual(meta().models, { a: 'asked-model', b: 'asked-model' });

    // Each leftover on its own: the record without specs, then a spec without a record.
    for (const leftover of ['meta.json', 'old.spec.js']) {
      for (const file of fs.readdirSync(runDir)) fs.rmSync(path.join(runDir, file));
      fs.writeFileSync(path.join(runDir, leftover), '{}');
      const again = failingAfter(9);
      await assert.rejects(generateAll(inputs, runDir, again), /already holds a run/, leftover);
      assert.equal(again.calls, 0, 'refused before any paid call');
      assert.deepEqual(fs.readdirSync(runDir), [leftover], 'nothing was written');
    }
    fs.rmSync(path.join(runDir, 'old.spec.js'));
    await generateAll(inputs, runDir, failingAfter(9));
    assert.equal(Object.keys(meta().models).length, 3, 'an empty folder is fine');
  } finally {
    fs.rmSync(inputs, { recursive: true, force: true });
    fs.rmSync(path.dirname(runDir), { recursive: true, force: true });
  }
});
