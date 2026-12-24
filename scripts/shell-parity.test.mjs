// The Langfuse traces page is built in packages/llm-judge-check, so it carries its own copy of the dashboard shell
// (colours, top bar, theme button, Top button). This keeps that copy from drifting away from the dashboard's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pageStyle } from '../packages/ci-dashboard/src/render.js';

const tracesSource = fs.readFileSync(new URL('../packages/llm-judge-check/src/traces-page.ts', import.meta.url), 'utf8');
const dashboardCss = pageStyle();
const norm = (s) => s.replace(/\s+/g, ' ').trim();

test('the traces page uses the same palette as the dashboard, light and dark', () => {
  for (const token of ['--page: #f9f9f7', '--surface-1: #fcfcfb', '--text-primary: #0b0b0b', '--text-secondary: #52514e', '--grid: #e1e0d9', '--link: #3d5a73',
    '--page: #0e1013', '--surface-1: #15181d', '--text-primary: #f0efec', '--text-secondary: #c3c2b7', '--grid: #262b33', '--link: #86b6c6', '--series-1: #3987e5', '--warning: #fab219', '--amber-text: #8a5a00', '--amber-text: #fab219']) {
    assert.ok(dashboardCss.includes(token), `${token} is in the dashboard`);
    assert.ok(tracesSource.includes(token), `${token} is in the traces page`);
  }
});

test('the traces page copies the dashboard rules for the top bar, theme button and Top button word for word', () => {
  const lines = tracesSource.split('\n');
  for (const start of ['.topbar {', '.topbar-in {', '.crumbs {', '.toplinks {', '.theme-btn {', '.totop {', '.totop[hidden]', '.tools {', '.tools input[type=search], .tools select {', '.pills {', '.pill {', '.pill[aria-pressed=true]', '.pill .n {', '.tools .shown {']) {
    const own = lines.find((l) => l.startsWith(start));
    assert.ok(own, `the traces page has a ${start} rule`);
    assert.ok(norm(dashboardCss).includes(norm(own)), `the dashboard has the same ${start} rule`);
  }
});

test('both carry the same Top button behaviour', () => {
  const behaviour = "top.hidden = scrollY < Math.max(400, innerHeight * 0.6)";
  assert.ok(tracesSource.includes(behaviour));
  assert.ok(fs.readFileSync(new URL('../packages/ci-dashboard/src/shell.js', import.meta.url), 'utf8').includes(behaviour));
});

test('the traces page hides [hidden] things for real, as the dashboard does', () => {
  assert.ok(norm(dashboardCss).includes('[hidden] { display: none !important; }'));
  assert.ok(norm(tracesSource).includes('[hidden] { display: none !important; }'));
});

test('both style table links the same way: faint underline, solid on hover or keyboard focus', () => {
  const rule = 'td a, .dr-list a { text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); } td a:hover, td a:focus-visible, .dr-list a:hover, .dr-list a:focus-visible { text-decoration-color: currentColor; }';
  assert.ok(norm(dashboardCss).includes(rule), 'the dashboard has the rule');
  assert.ok(norm(tracesSource).includes(rule), 'the traces page has the same rule');
});
