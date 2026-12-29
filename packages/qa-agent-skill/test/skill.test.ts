import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { InputError, lintSkill, parseSkill } from '../src/skill.ts';

const real = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8');
const rules = (t: string): string[] => lintSkill(parseSkill(t)).map((f) => f.rule);

test('the real skill file lints clean', () => assert.deepEqual(lintSkill(parseSkill(real)), []));
test('parse reads name, description, five categories and rules', () => {
  const s = parseSkill(real);
  assert.equal(s.name, 'triage-failing-test');
  assert.equal(s.categories.length, 5);
  assert.deepEqual(s.categories[0]!.signs, ['timeout', 'exceeded', 'timed out']);
  assert.equal(s.rules.length, 2);
});
test('a file without a header is an input error', () => assert.throws(() => parseSkill('# no header'), InputError));
test('a bad name is flagged', () => assert.ok(rules(real.replace('name: triage-failing-test', 'name: Triage Test')).includes('name')));
test('a description without Use when is flagged', () => assert.ok(rules(real.replace('Use when a test', 'If a test')).includes('when-to-use')));
test('a description without Not for is flagged', () => assert.ok(rules(real.replace('Not for writing', 'Skip writing')).includes('when-not')));
test('a vague phrase is flagged', () => assert.ok(rules(real.replace('Reads the failure log', 'Helps with various things')).includes('vague')));
test('a missing section is flagged', () => assert.ok(rules(real.replace('## Rules', '## Notes')).includes('section')));
test('a category without a next step is flagged', () => assert.ok(rules(real.replace(/\| Check how long[^\n]*\|/, '|  |')).includes('categories')));
test('a duplicate category is flagged', () => assert.ok(rules(real.replace('| selector |', '| timeout |')).includes('categories')));
test('a body over 80 lines is flagged', () => assert.ok(rules(real + '\nx\n'.repeat(80)).includes('length')));
test('an empty description is flagged', () => assert.ok(rules(real.replace(/description: .*/, 'description:')).includes('description')));
test('a description over 400 characters is flagged', () => assert.ok(rules(real.replace('Not for writing', `${'x '.repeat(200)}Not for writing`)).includes('description')));
test('a name over 64 characters is flagged', () => assert.ok(rules(real.replace('name: triage-failing-test', `name: ${'a'.repeat(65)}`)).includes('name')));
test('a category without signs is flagged', () => assert.ok(rules(real.replace('| timeout, exceeded, timed out |', '|  |')).includes('categories')));
test('two absolute words in the description are flagged', () => assert.ok(rules(real.replace('Use when', 'Always use when it fails, never otherwise. Use when')).includes('absolutes')));
