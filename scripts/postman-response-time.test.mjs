// A Postman collection that calls a public API over the internet must not fail on a slow reply.
// postman-api-collection failed once on CI (run 52486751129, 2026-12-29, passed on re-run): the
// "Response time under 2000ms" assertion saw a slow reply from dummyjson.com. Latency of a third
// party is not what these tests check, so a limit below 5000 ms is flaky by design. This test reads
// every Postman collection and fails when a response-time limit is lower than that.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_LIMIT_MS = 5000;

function collections(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collections(full));
    else if (entry.name.endsWith('.postman_collection.json')) found.push(full);
  }
  return found;
}

export function lowLimits(source) {
  const bad = [];
  for (const m of source.matchAll(/responseTime\)?\.to\.be\.(?:below|lessThan|under)\(\s*(\d+)\s*\)/g)) {
    if (Number(m[1]) < MIN_LIMIT_MS) bad.push(Number(m[1]));
  }
  return bad;
}

test('the checker flags a 2000 ms limit and accepts 5000 ms', () => {
  assert.deepEqual(lowLimits('pm.expect(pm.response.responseTime).to.be.below(2000)'), [2000]);
  assert.deepEqual(lowLimits('pm.expect(pm.response.responseTime).to.be.below(5000)'), []);
});

test('no Postman collection has a response-time limit under 5000 ms', () => {
  const files = collections(path.join(ROOT, 'packages'));
  assert.ok(files.length > 0, 'found no Postman collections');
  for (const file of files) {
    assert.deepEqual(lowLimits(fs.readFileSync(file, 'utf8')), [], `${path.relative(ROOT, file)} has a low response-time limit`);
  }
});
