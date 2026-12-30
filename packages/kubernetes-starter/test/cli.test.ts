import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { PKG } from '../src/paths.ts';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'k8s-check-'));

describe('the command line', () => {
  test('with no options it checks the manifests folder and exits 0', () => {
    const r = run([], PKG);
    assert.equal(r.code, 0);
    assert.match(r.out, /12 of 12 rules passed/);
  });
  test('the seeded file exits 1 and lists eleven failures', () => {
    const r = run(['--file', 'examples/deployment.seeded.yaml'], PKG);
    assert.equal(r.code, 1);
    assert.match(r.out, /1 of 12 rules passed, 11 failed/);
  });
  test('--dir checks any folder, taking every yaml file in it together', () => {
    const d = tmp();
    fs.copyFileSync(path.join(PKG, 'manifests/20-service.yaml'), path.join(d, 'a.yaml'));
    fs.copyFileSync(path.join(PKG, 'manifests/40-network-policy.yaml'), path.join(d, 'm.yaml'));
    fs.copyFileSync(path.join(PKG, 'manifests/10-deployment.yaml'), path.join(d, 'z.yaml'));
    assert.equal(run(['--dir', d], PKG).code, 0);
    fs.copyFileSync(path.join(PKG, 'examples/deployment.seeded.yaml'), path.join(d, 'z.yaml'));
    assert.equal(run(['--dir', d], PKG).code, 1);
  });
  test('an unknown option exits 2 with the usage line', () => {
    const r = run(['--fix'], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /unknown option --fix/);
    assert.match(r.out, /usage: k8s-check/);
  });
  test('an option with no value exits 2', () => {
    assert.equal(run(['--file'], PKG).code, 2);
    assert.equal(run(['--dir', '--file', 'x'], PKG).code, 2);
  });
  test('a missing file or folder exits 2', () => {
    assert.match(run(['--file', 'nope.yaml'], PKG).out, /cannot read/);
    assert.equal(run(['--dir', 'nope'], PKG).code, 2);
  });
  test('a folder with no yaml files exits 2', () => {
    assert.match(run(['--dir', tmp()], PKG).out, /no \.yaml files/);
  });
  test('broken YAML exits 2 and names the file', () => {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'bad.yaml'), 'kind: Service\nmetadata: [\n');
    const r = run(['--file', path.join(d, 'bad.yaml')], PKG);
    assert.equal(r.code, 2);
    assert.match(r.out, /bad\.yaml, document 1/);
  });
  test('.yml files count too', () => {
    const d = tmp();
    fs.copyFileSync(path.join(PKG, 'manifests/00-namespace.yaml'), path.join(d, 'ns.yml'));
    assert.equal(run(['--dir', d], PKG).code, 0);
  });
});
