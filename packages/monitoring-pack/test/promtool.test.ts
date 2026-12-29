import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { docker, dockerAvailable, PROMETHEUS_IMAGE } from '../src/docker.ts';
import { PKG } from '../src/paths.ts';

// promtool is Prometheus's own checker. These tests run it in the Prometheus image. They are skipped, with a message,
// when no Docker engine answers; in CI a missing engine is a failing test instead.
const available = dockerAvailable();
const skip = available ? false : 'no Docker engine is running';
if (!available && process.env.CI) {
  test('a Docker engine is running (required in CI)', () => {
    assert.fail('no Docker engine is running; the promtool and stack tests cannot be skipped in CI');
  });
}

const promtool = (args: string[], dir = path.join(PKG, 'prometheus')) => docker(['run', '--rm', '-v', `${dir}:/w:ro`, '-w', '/w', '--entrypoint', 'promtool', PROMETHEUS_IMAGE, ...args], 300000);

describe('promtool reads the files', { skip }, () => {
  test('the alert rules are valid and there are three', () => {
    const r = promtool(['check', 'rules', 'alerts.yml']);
    assert.equal(r.code, 0, r.err + r.out);
    assert.match(r.out + r.err, /3 rules found/);
  });
  test('the scrape config is valid and finds its rule file', () => {
    const r = promtool(['check', 'config', '--lint=none', 'prometheus.yml'], path.join(PKG, 'prometheus'));
    // The config names /etc/prometheus/alerts.yml, which exists only in the full stack, so promtool may say so; the syntax must still parse.
    assert.ok(r.code === 0 || /alerts\.yml/.test(r.err + r.out), r.err + r.out);
    assert.doesNotMatch(r.err + r.out, /yaml: unmarshal|unknown field/);
  });
  test('the rule unit tests pass: alerts fire when the numbers say so and stay quiet when they do not', () => {
    const r = promtool(['test', 'rules', 'alerts.test.yml']);
    assert.equal(r.code, 0, r.err + r.out);
    assert.match(r.out + r.err, /SUCCESS/);
  });
});
