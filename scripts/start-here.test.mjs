// The Start here check (scripts/start-here.mjs, idea A407).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { startHereProblems } from './start-here.mjs';

const GOOD = `# Thing

Intro line.

## Start here

- **What it is:** A small API with a five-stage pipeline on three CI platforms.
- **Open first:** [the latest run](https://example.com/run)
- **Run it:** \`npm ci && npm test\`

## Next section
`;

test('a README with the three bullets in order, near the top, passes', () => {
  assert.deepEqual(startHereProblems(GOOD), []);
  assert.deepEqual(startHereProblems(GOOD.replace('`npm ci && npm test`', '[the live page](https://example.com/)')), [], 'a link can stand in for a command when there is nothing to run');
});

test('deliberate breaks: each way to get it wrong is named', () => {
  assert.deepEqual(startHereProblems('# Thing\n\nNo section here.\n'), ['no "## Start here" section']);
  assert.match(startHereProblems(GOOD.replace('- **Open first:**', '- **Look at:**')).join(), /bullet 2 should start with "\*\*Open first:\*\*"/);
  assert.match(startHereProblems(GOOD.replace('- **Run it:**', '- **Run it**:')).join(), /bullet 3/);
  assert.match(startHereProblems(GOOD.replace('[the latest run](https://example.com/run)', 'the latest run')).join(), /no link/);
  assert.match(startHereProblems(GOOD.replace('`npm ci && npm test`', 'just run it')).join(), /neither a command/);
  const long = GOOD.replace('A small API with a five-stage pipeline on three CI platforms.', 'word '.repeat(26).trim() + '.');
  assert.match(startHereProblems(long).join(), /26 words, over 25/);
  assert.match(startHereProblems(GOOD.replace('platforms.', 'platforms. It is great.')).join(), /more than one sentence/);
  assert.match(startHereProblems(GOOD.replace('- **Run it:**', '- **Extra:** x\n- **Run it:**')).join(), /bullet 3|4 bullets/);
  assert.match(startHereProblems(GOOD.replace('- **What it is:**', 'Welcome.\n\n- **What it is:**')).join(), /bullet 1/, 'prose before the bullets');
  assert.deepEqual(startHereProblems(GOOD.replace('## Next section', '> a quote after the bullets\n\nProse is fine after them.')), []);
  assert.match(startHereProblems('x\n'.repeat(41) + GOOD).join(), /after the first 40 lines/);
});

test('a Start here heading inside a code block is an example, not the section', () => {
  const fenced = '# Thing\n\n```md\n' + GOOD.split('\n').slice(4).join('\n') + '\n```\n';
  assert.deepEqual(startHereProblems(fenced), ['no "## Start here" section']);
  assert.deepEqual(startHereProblems('```\nexample\n```\n\n' + GOOD), []);
});

test('this repository README has the section', () => {
  assert.deepEqual(startHereProblems(readFileSync(new URL('../README.md', import.meta.url), 'utf8')), []);
});

test('the list of repositories names the public ones that carry the section', () => {
  const repos = JSON.parse(readFileSync(new URL('./start-here-repos.json', import.meta.url), 'utf8'));
  assert.ok(repos.length >= 4);
  assert.equal(new Set(repos).size, repos.length);
  for (const r of repos) assert.match(r, /^[\w.-]+\/[\w.-]+$/);
});
