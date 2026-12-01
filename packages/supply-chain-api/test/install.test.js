// The JMeter install in CI: one version everywhere, the fast mirror tried before the slow archive
// (the first CI run of 2026-12-01 spent about 9 minutes downloading from the archive).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const script = fs.readFileSync(new URL('../scripts/install-jmeter.sh', import.meta.url), 'utf8');
const ci = fs.readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const version = /^VERSION=(\S+)$/m.exec(script)?.[1];

test('the cache step and the install script name the same JMeter version', () => {
  assert.ok(version, 'VERSION= in install-jmeter.sh');
  assert.match(ci, new RegExp(`path: \\$\\{\\{ runner\\.temp \\}\\}/jmeter/apache-jmeter-${version.replace(/\./g, '\\.')}\\.tgz`));
  assert.match(ci, new RegExp(`key: jmeter-${version.replace(/\./g, '\\.')}\\b`));
});

test('the download is checked against a pinned SHA-512, and the mirror is tried before the archive', () => {
  assert.match(script, /^SHA512=[0-9a-f]{128}$/m);
  assert.match(script, /sha512sum -c/);
  assert.ok(script.indexOf('https://dlcdn.apache.org/') < script.indexOf('https://archive.apache.org/'), 'mirror first');
});

test('the JMETER-LESSON and the plan name the same JMeter version as CI', () => {
  const lesson = fs.readFileSync(new URL('../JMETER-LESSON.md', import.meta.url), 'utf8');
  const plan = fs.readFileSync(new URL('../jmeter/supply-chain.jmx', import.meta.url), 'utf8');
  assert.match(lesson, new RegExp(`apache-jmeter-${version.replace(/\./g, '\\.')}`));
  assert.match(plan, new RegExp(`jmeter="${version.replace(/\./g, '\\.')}"`));
});
