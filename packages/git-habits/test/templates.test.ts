import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { BRANCH_PATTERN, PR_HEADINGS, checkCodeowners, checkPrTemplate } from '../src/rules.ts';
import { PKG } from '../src/fixture.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, 'templates', f), 'utf8').replace(/\r\n/g, '\n');

describe('the templates keep the habits they teach', () => {
  test('the pull request template passes GIT-1 and has exactly the four sections', () => {
    assert.equal(checkPrTemplate(read('.github/pull_request_template.md')).status, 'PASS');
    assert.deepEqual([...read('.github/pull_request_template.md').matchAll(/^## (.+)$/gm)].map((m) => m[1]), PR_HEADINGS);
  });
  test('the CODEOWNERS example passes GIT-2', () => assert.equal(checkCodeowners(read('.github/CODEOWNERS')).status, 'PASS'));
  test('every type in the branch naming guide is one the pattern accepts, and the rules table is complete', () => {
    const types = [...read('branch-naming.md').matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1] as string);
    assert.deepEqual(types, ['feature', 'fix', 'docs', 'chore', 'test']);
    for (const t of types) assert.ok(BRANCH_PATTERN.test(`${t}/example`), t);
    assert.ok(!BRANCH_PATTERN.test('hotfix/example'));
  });
  test('the good and bad examples in the branch naming guide behave as the guide says', () => {
    const text = read('branch-naming.md');
    assert.ok(BRANCH_PATTERN.test('fix/login-redirect-loop') && text.includes('`fix/login-redirect-loop` is good'));
    for (const bad of ['Fixes', 'my-branch', 'fix/Login Redirect']) {
      assert.ok(text.includes(`\`${bad}\``), bad);
      assert.ok(!BRANCH_PATTERN.test(bad), bad);
    }
  });
  test('the protected branch checklist names PROT-1 to PROT-8 once each, in order', () => {
    assert.deepEqual([...read('protected-branch-checklist.md').matchAll(/\*\*(PROT-\d)\*\*/g)].map((m) => m[1]), ['PROT-1', 'PROT-2', 'PROT-3', 'PROT-4', 'PROT-5', 'PROT-6', 'PROT-7', 'PROT-8']);
  });
  test('the review checklist has 8 boxes, all unticked', () => {
    const boxes = [...read('review-checklist.md').matchAll(/^- \[( |x)\] /gm)];
    assert.equal(boxes.length, 8);
    assert.ok(boxes.every((b) => b[1] === ' '));
  });
  test('the bug report template has front matter and the four sections it promises', () => {
    const t = read('.github/ISSUE_TEMPLATE/bug_report.md');
    assert.match(t, /^---\nname: Bug report\nabout: .+\nlabels: bug\n---\n/);
    for (const h of ['What happened', 'What you expected', 'Steps to reproduce', 'Environment']) assert.ok(t.includes(`## ${h}`), h);
  });
  test('the example settings files are valid JSON in the shape of the API answer', () => {
    for (const f of ['protection-good.json', 'protection-weak.json']) {
      const data = JSON.parse(fs.readFileSync(path.join(PKG, 'examples', f), 'utf8')) as Record<string, unknown>;
      assert.deepEqual(Object.keys(data).sort(), ['allow_deletions', 'allow_force_pushes', 'enforce_admins', 'required_conversation_resolution', 'required_pull_request_reviews', 'required_status_checks']);
    }
  });
  test('the templates hold no company names or made-up real addresses', () => {
    for (const f of ['.github/pull_request_template.md', '.github/CODEOWNERS', 'branch-naming.md', 'review-checklist.md', 'protected-branch-checklist.md']) assert.doesNotMatch(read(f), /@(?!your-team\/)[a-z]+\.com|https?:\/\//i, f);
  });
});
