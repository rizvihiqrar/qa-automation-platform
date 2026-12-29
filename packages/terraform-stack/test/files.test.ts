import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkPlan } from '../src/plan.ts';
import { fixture, read } from './helpers.ts';

describe('the stack files', () => {
  const main = read('infra/main.tf');
  test('pin both providers with a version range and a Terraform version', () => {
    assert.match(main, /hashicorp\/local",\s*version = "~> 2\.5"/);
    assert.match(main, /hashicorp\/random", version = "~> 3\.6"/);
    assert.match(main, /required_version = ">= 1\.9"/);
  });
  test('have a lock file with checksums for Linux, Windows and macOS, so CI and a laptop agree', () => {
    const lock = read('infra/.terraform.lock.hcl');
    assert.match(lock, /provider "registry\.terraform\.io\/hashicorp\/local"/);
    assert.match(lock, /provider "registry\.terraform\.io\/hashicorp\/random"/);
    assert.ok((lock.match(/"h1:/g) ?? []).length >= 6, 'at least three platforms per provider');
  });
  test('refuse an unpinned image with a validation rule', () => {
    assert.match(main, /validation \{/);
    assert.match(main, /Pin the image to a tag/);
  });
  test('keep the password out of the plain files: it is read only by the sensitive file', () => {
    const uses = main.match(/random_password\.db\[each\.key\]\.result/g) ?? [];
    assert.equal(uses.length, 1);
    assert.match(main, /resource "local_sensitive_file" "secrets"[\s\S]*random_password\.db/);
  });
  test('write every file under the output folder variable, so tests never touch the repo', () => {
    for (const m of main.matchAll(/filename\s*=\s*"([^"]+)"/g)) assert.ok(m[1]!.startsWith('${var.output_dir}/'), m[1]);
  });
  test('bind the compose port to 127.0.0.1 and run as user 1000 with a read-only disk', () => {
    assert.match(main, /"127\.0\.0\.1:\$\{each\.value\.port\}:8080"/);
    assert.match(main, /user\s*=\s*"1000"/);
    assert.match(main, /read_only\s*=\s*true/);
  });
});

describe('the committed plans', () => {
  test('have no machine paths and no run-to-run timestamp, so they only change when the stack does', () => {
    for (const n of ['clean', 'destroy', 'seeded']) {
      const text = read(`fixtures/plan-${n}.json`);
      assert.ok(!/[A-Za-z]:\\|\/Users\/|\/home\//.test(text), `${n} holds a machine path`);
      assert.ok(!('timestamp' in fixture(n)), `${n} has a timestamp`);
    }
  });
  test('the clean plan creates eight resources: four for each of two environments', () => {
    assert.equal(fixture('clean').resource_changes.length, 8);
    assert.equal(checkPlan(fixture('clean')).find((f) => f.id === 'TF-8')!.detail, '8 of 10 creates');
  });
  test('the seeded stack makes five environments', () => {
    assert.equal(read('examples/seeded/main.tf').match(/= 80\d\d/g)?.length, 5);
  });
});
