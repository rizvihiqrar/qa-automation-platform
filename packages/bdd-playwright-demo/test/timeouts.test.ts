// Cucumber gives every hook and step 5 s unless told otherwise. The Before hook opens a browser, and on
// a cold CI runner the first launch took longer: "Products page displays all available items" failed
// with "function timed out" on 2026-12-07 (Dependabot PR #249). These tests keep the longer limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Read as text with the comments cut out, so a comment cannot satisfy the check.
const world = readFileSync(new URL('../support/world.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

// Playwright waits 30 s for an action or a page load. Cucumber must wait longer, or it gives up first and
// the report says "function timed out" instead of naming the locator that was not found.
test('the default step and hook timeout is longer than 30 s, so a cold browser launch can finish and Playwright reports its own hangs', () => {
  const value = /setDefaultTimeout\(\s*(\d[\d_]*)\s*\)/.exec(world)?.[1];
  assert.ok(value, 'support/world.ts must call setDefaultTimeout with a plain number such as 60_000, or Cucumber waits only 5 s');
  assert.ok(Number(value.replaceAll('_', '')) > 30_000, `setDefaultTimeout is ${value}`);
});

test('setDefaultTimeout is imported from Cucumber, not defined locally', () => {
  assert.match(world, /import\s*\{[^}]*\bsetDefaultTimeout\b[^}]*\}\s*from\s*'@cucumber\/cucumber'/);
});
