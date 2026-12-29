import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { parse } from 'yaml';
import { checkPlan, parsePlan } from '../src/plan.ts';
import { PKG } from '../src/paths.ts';
import { planJson, scratchCopy, terraform, terraformAvailable } from '../src/terraform.ts';
import { fixture } from './helpers.ts';

// These tests run the real Terraform: validate, plan, apply, drift, destroy. They write only to scratch folders.
// They are skipped, with a message, when terraform is not installed. In CI a missing tool is a failing test instead,
// because a skipped test counts as a pass.
const available = terraformAvailable();
const skip = available ? false : 'terraform is not installed';
if (!available && process.env.CI) {
  test('terraform is installed (required in CI)', () => {
    assert.fail('terraform is not installed; the live tests cannot be skipped in CI');
  });
}

const failed = (json: string): string[] => checkPlan(parsePlan(json)).filter((f) => !f.pass).map((f) => f.id);

describe('the real stack under Terraform', { skip }, () => {
  let dir = '';
  let out = '';
  before(() => {
    dir = scratchCopy(path.join(PKG, 'infra'));
    out = path.join(dir, 'out');
    const init = terraform(dir, ['init', '-input=false', '-no-color']);
    assert.equal(init.code, 0, init.err || init.out);
  });

  test('the files are formatted and valid', () => {
    assert.equal(terraform(path.join(PKG, 'infra'), ['fmt', '-check', '-diff', '-no-color']).code, 0);
    assert.equal(terraform(dir, ['validate', '-no-color']).code, 0);
  });
  test('the plan passes all eight rules and equals the committed fixture, once the run-to-run fields are dropped', () => {
    const p = planJson(dir);
    assert.equal(p.code, 0, p.err);
    assert.deepEqual(failed(p.json), []);
    const live = JSON.parse(p.json);
    delete live.timestamp;
    assert.deepEqual(live, fixture('clean'), 'run npm run fixtures if the stack changed on purpose');
  });
  test('apply writes both environments, and the compose file is the one the rules read', () => {
    assert.equal(terraform(dir, ['apply', '-input=false', '-auto-approve', '-no-color', 'tfplan']).code, 0);
    for (const env of ['dev', 'staging']) {
      for (const f of ['docker-compose.yml', 'settings.env', 'secrets.env']) assert.ok(fs.existsSync(path.join(out, env, f)), `${env}/${f}`);
    }
    const compose = parse(fs.readFileSync(path.join(out, 'dev', 'docker-compose.yml'), 'utf8'));
    assert.equal(compose.services['desk-queue'].image, 'desk-queue:1.0.0');
    assert.deepEqual(compose.services['desk-queue'].ports, ['127.0.0.1:18080:8080']);
  });
  test('each environment gets its own random 24-character password, and the plan never prints it', () => {
    const pw = (env: string): string => /^DB_PASSWORD=(.+)$/m.exec(fs.readFileSync(path.join(out, env, 'secrets.env'), 'utf8'))![1]!;
    assert.equal(pw('dev').length, 24);
    assert.notEqual(pw('dev'), pw('staging'));
    const shown = terraform(dir, ['show', '-no-color']).out;
    assert.ok(!shown.includes(pw('dev')), 'terraform show hides the sensitive file content');
  });
  test('a second plan finds nothing to do', () => {
    assert.equal(terraform(dir, ['plan', '-input=false', '-detailed-exitcode', '-no-color']).code, 0);
  });
  test('editing a generated file by hand is drift: the plan sees it, rule TF-2 flags the change, and apply puts it back', () => {
    const file = path.join(out, 'dev', 'docker-compose.yml');
    const original = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, original.replace('desk-queue:1.0.0', 'desk-queue:latest'));
    const drift = terraform(dir, ['plan', '-input=false', '-detailed-exitcode', '-no-color', '-out=drift']);
    assert.equal(drift.code, 2, 'exit code 2 means changes are waiting');
    assert.match(drift.out, /local_file\.compose\["dev"\]/);
    const json = terraform(dir, ['show', '-json', 'drift']).out;
    assert.deepEqual(failed(json), ['TF-2']);
    assert.match(checkPlan(parsePlan(json)).find((f) => f.id === 'TF-2')!.detail, /compose\["dev"\] was changed outside Terraform/);
    assert.equal(terraform(dir, ['apply', '-input=false', '-auto-approve', '-no-color', 'drift']).code, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  });
  test('an unpinned image is refused by the variable check before any plan is made', () => {
    const r = terraform(dir, ['plan', '-input=false', '-no-color', '-var', 'image=desk-queue:latest']);
    assert.notEqual(r.code, 0);
    assert.match(r.out + r.err, /Pin the image to a tag/);
  });
  test('a plan to destroy the stack fails TF-2 and the committed destroy fixture says the same', () => {
    const p = planJson(dir, ['-destroy']);
    assert.equal(p.code, 0, p.err);
    assert.deepEqual(failed(p.json), ['TF-2']);
    assert.deepEqual(failed(JSON.stringify(fixture('destroy'))), ['TF-2']);
  });
});

describe('the seeded stack under Terraform', { skip }, () => {
  test('gives a plan that fails the same seven rules as the committed fixture', () => {
    const p = planJson(scratchCopy(path.join(PKG, 'examples', 'seeded')));
    assert.equal(p.code, 0, p.err);
    assert.deepEqual(failed(p.json), ['TF-1', 'TF-3', 'TF-4', 'TF-5', 'TF-6', 'TF-7', 'TF-8']);
    assert.deepEqual(failed(JSON.stringify(fixture('seeded'))), failed(p.json));
  });
});
