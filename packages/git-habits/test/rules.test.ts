import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkBranchNames, checkCodeowners, checkCommitSubjects, checkGitignore, checkPrTemplate, checkProtection, checkTrackedFiles, type Protection } from '../src/rules.ts';

const FULL = '## What changed\n\n## Why\n\n## How it was tested\n\n## Risk and rollback\n';

describe('GIT-1 pull request template', () => {
  test('all four sections pass', () => assert.equal(checkPrTemplate(FULL).status, 'PASS'));
  test('no file fails and says so', () => assert.match(checkPrTemplate(undefined).text, /no \.github\/pull_request_template\.md/));
  for (const h of ['What changed', 'Why', 'How it was tested', 'Risk and rollback']) {
    test(`a template without "${h}" fails and names it`, () => {
      const r = checkPrTemplate(FULL.replace(`## ${h}\n`, ''));
      assert.equal(r.status, 'FAIL');
      assert.ok(r.text.includes(h));
    });
  }
  test('headings are matched without regard to case or heading level', () => assert.equal(checkPrTemplate('# WHAT CHANGED\n### why\n#### how it was TESTED\n## risk and rollback').status, 'PASS'));
  test('trailing spaces after a heading are fine', () => assert.equal(checkPrTemplate(FULL.replace('## Why', '## Why   ')).status, 'PASS'));
  test('the words in running text are not a heading', () => assert.equal(checkPrTemplate('What changed\nWhy\nHow it was tested\nRisk and rollback\n').status, 'FAIL'));
  test('a colon after a heading is fine', () => assert.equal(checkPrTemplate('## What changed:\n## Why:\n## How it was tested:\n## Risk and rollback:\n').status, 'PASS'));
  test('headings inside a code block do not count', () => assert.equal(checkPrTemplate('```md\n## What changed\n## Why\n## How it was tested\n## Risk and rollback\n```\n').status, 'FAIL'));
  test('headings inside an HTML comment do not count', () => assert.equal(checkPrTemplate('<!--\n## What changed\n## Why\n## How it was tested\n## Risk and rollback\n-->\n').status, 'FAIL'));
  test('the failure says the wording must match', () => assert.match(checkPrTemplate('## Why\n').text, /wording must match/));
  test('several missing sections are all named', () => {
    const r = checkPrTemplate('## Why\n');
    assert.match(r.text, /What changed.*How it was tested.*Risk and rollback/);
  });
});

describe('GIT-2 CODEOWNERS', () => {
  test('a catch-all rule with a team passes', () => assert.equal(checkCodeowners('* @org/team\n').status, 'PASS'));
  test('a catch-all with an email owner passes', () => assert.equal(checkCodeowners('* dev@example.com\n').status, 'PASS'));
  test('a catch-all after other rules passes', () => assert.equal(checkCodeowners('/docs/ @org/docs\n*   @org/team\n').status, 'PASS'));
  test('comments and blank lines are ignored', () => assert.equal(checkCodeowners('# * @org/not-a-rule\n\n* @org/team # trailing comment\n').status, 'PASS'));
  test('a commented-out catch-all does not count', () => assert.equal(checkCodeowners('# * @org/team\n/docs/ @org/docs\n').status, 'FAIL'));
  test('only specific paths fails', () => assert.match(checkCodeowners('/docs/ @org/docs\n').text, /no "\*" rule/));
  test('a star with no owner fails', () => assert.equal(checkCodeowners('*\n').status, 'FAIL'));
  test('*.js is not a catch-all', () => assert.equal(checkCodeowners('*.js @org/team\n').status, 'FAIL'));
  test('a later rule with no owner removes the owners, so it fails and is named', () => assert.match(checkCodeowners('* @org/team\n/docs/\n').text, /\/docs\//));
  test('an ownerless rule before the catch-all is overridden by it, so it passes', () => assert.equal(checkCodeowners('/docs/\n* @org/team\n').status, 'PASS'));
  test('no file fails', () => assert.match(checkCodeowners(undefined).text, /no CODEOWNERS/));
  test('an empty file fails', () => assert.equal(checkCodeowners('').status, 'FAIL'));
});

describe('GIT-3 branch names', () => {
  for (const ok of ['feature/add-report', 'fix/login-redirect-loop', 'docs/readme', 'chore/bump-node-24', 'test/flaky-wait', 'fix/a', 'fix/1-first']) {
    test(`${ok} is a good name`, () => assert.equal(checkBranchNames([ok]).status, 'PASS'));
  }
  for (const bad of ['my-branch', 'Fix/login', 'fix/Login', 'fix/login_redirect', 'fix/login redirect', 'fix/', 'feature//x', 'hotfix/x', 'fix/-x', 'feature/add-report/v2', 'fix/login.', '2026-12-29']) {
    test(`${bad} is rejected`, () => assert.equal(checkBranchNames([bad]).status, 'FAIL'));
  }
  test('main, master and develop are not checked', () => assert.equal(checkBranchNames(['main', 'master', 'develop']).status, 'PASS'));
  test('every bad name is listed once', () => assert.match(checkBranchNames(['a', 'main', 'fix/ok', 'B']).text, /a, B$/));
  test('no working branches is a pass that says so', () => assert.match(checkBranchNames(['main']).text, /no working branches/));
  test('the count in the pass line is of working branches only', () => assert.match(checkBranchNames(['main', 'fix/a', 'fix/b']).text, /^2 working branches/));
});

describe('GIT-4 commit subjects', () => {
  const s = (n: number): string => 'A'.repeat(n);
  test('10 characters pass', () => assert.equal(checkCommitSubjects([s(10)]).status, 'PASS'));
  test('9 characters fail', () => assert.match(checkCommitSubjects([s(9)]).text, /under 10/));
  test('72 characters pass', () => assert.equal(checkCommitSubjects([s(72)]).status, 'PASS'));
  test('73 characters fail', () => assert.match(checkCommitSubjects([s(73)]).text, /over 72/));
  test('a full stop at the end fails', () => assert.match(checkCommitSubjects(['Add the health endpoint.']).text, /full stop/));
  test('a full stop inside is fine', () => assert.equal(checkCommitSubjects(['Bump node to 24.1 for the build']).status, 'PASS'));
  test('"Work in progress" fails whatever the case', () => assert.match(checkCommitSubjects(['Work In Progress']).text, /says nothing/));
  test('"fix stuff" fails even though it is long enough only with padding', () => assert.equal(checkCommitSubjects(['fix stuff']).status, 'FAIL'));
  test('a subject that only starts with a junk phrase passes', () => assert.equal(checkCommitSubjects(['Fix stuff that broke the nightly build']).status, 'PASS'));
  test('every bad subject is listed, with a shortened quote', () => {
    const r = checkCommitSubjects(['wip', 'A'.repeat(80)]);
    assert.match(r.text, /"wip" is under 10 characters/);
    assert.match(r.text, /"A{27}\.\.\."/);
  });
  test('no commits is a pass that says so', () => assert.match(checkCommitSubjects([]).text, /no commits/));
  test('the pass line counts the subjects', () => assert.match(checkCommitSubjects([s(20), s(30)]).text, /^2 commit subjects/));
});

describe('GIT-5 .gitignore', () => {
  test('both entries pass', () => assert.equal(checkGitignore('node_modules/\n.env\n').status, 'PASS'));
  test('a leading slash and no slash are the same', () => assert.equal(checkGitignore('/node_modules\n.env\n').status, 'PASS'));
  test('.env* counts for .env', () => assert.equal(checkGitignore('node_modules\n.env*\n').status, 'PASS'));
  test('only node_modules fails and names .env', () => assert.match(checkGitignore('node_modules\n').text, /does not list \.env$/));
  test('neither names both', () => assert.match(checkGitignore('dist\n').text, /node_modules and \.env/));
  test('a commented entry does not count', () => assert.equal(checkGitignore('# node_modules\n.env\n').status, 'FAIL'));
  test('.environment is not .env', () => assert.equal(checkGitignore('node_modules\n.environment\n').status, 'FAIL'));
  for (const [name, text] of [['**/node_modules/', '**/node_modules/\n.env\n'], ['/node_modules/*', '/node_modules/*\n.env\n'], ['.env.*', 'node_modules\n.env.*\n'], ['*.env', 'node_modules\n*.env\n']] as const) {
    test(`${name} is accepted`, () => assert.equal(checkGitignore(text).status, 'PASS'));
  }
  test('a later !.env line brings the file back, so it fails', () => assert.equal(checkGitignore('node_modules\n.env\n!.env\n').status, 'FAIL'));
  test('a !node_modules/ line fails too', () => assert.match(checkGitignore('node_modules\n.env\n!node_modules/\n').text, /node_modules/));
  test('no file fails', () => assert.match(checkGitignore(undefined).text, /no \.gitignore/));
  test('whitespace around entries is ignored', () => assert.equal(checkGitignore('  node_modules/  \n  .env  \n').status, 'PASS'));
});

describe('GIT-6 tracked files', () => {
  for (const bad of ['.env', 'config/.env', '.env.production', 'deploy/server.pem', 'keys/id_rsa', 'id_ed25519', 'cert.p12', 'signing.key', 'a/b/store.pfx']) {
    test(`${bad} looks like a secret`, () => assert.equal(checkTrackedFiles(['README.md', bad]).status, 'FAIL'));
  }
  for (const ok of ['.env.example', 'config/.env.sample', '.env.template', 'id_rsa.pub', 'src/environment.ts', '.environment', 'docs/keyboard.md', 'monkey.md']) {
    test(`${ok} is fine`, () => assert.equal(checkTrackedFiles([ok]).status, 'PASS'));
  }
  test('every secret-looking file is named', () => assert.match(checkTrackedFiles(['.env', 'a.pem']).text, /\.env, a\.pem/));
  test('the pass line counts the files', () => assert.match(checkTrackedFiles(['a', 'b', 'c']).text, /none of the 3 tracked files/));
});

describe('PROT-1 to PROT-8 branch protection', () => {
  const good: Protection = {
    required_status_checks: { strict: true, contexts: ['checks'] },
    enforce_admins: { enabled: true },
    required_pull_request_reviews: { dismiss_stale_reviews: true, required_approving_review_count: 1 },
    allow_force_pushes: { enabled: false },
    allow_deletions: { enabled: false },
    required_conversation_resolution: { enabled: true },
  };
  const ids = (p: Protection): string[] => checkProtection(p).filter((r) => r.status === 'FAIL').map((r) => r.id);
  test('the good settings pass all eight', () => {
    assert.deepEqual(checkProtection(good).map((r) => r.id), ['PROT-1', 'PROT-2', 'PROT-3', 'PROT-4', 'PROT-5', 'PROT-6', 'PROT-7', 'PROT-8']);
    assert.deepEqual(ids(good), []);
  });
  test('one approving review passes, none fails', () => {
    assert.deepEqual(ids({ ...good, required_pull_request_reviews: { ...good.required_pull_request_reviews, required_approving_review_count: 0 } }), ['PROT-1']);
  });
  test('two approving reviews say "reviews"', () => assert.match(checkProtection({ ...good, required_pull_request_reviews: { dismiss_stale_reviews: true, required_approving_review_count: 2 } })[0]?.text ?? '', /2 approving reviews/));
  test('no pull request rule at all fails PROT-1 and PROT-2 only', () => assert.deepEqual(ids({ ...good, required_pull_request_reviews: null }), ['PROT-1', 'PROT-2']));
  test('PROT-1 says when a pull request is not required at all', () => assert.match(checkProtection({ ...good, required_pull_request_reviews: null })[0]?.text ?? '', /not required/));
  test('stale approvals left alone fail PROT-2', () => assert.deepEqual(ids({ ...good, required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: false } }), ['PROT-2']));
  test('no required checks fails PROT-3', () => assert.deepEqual(ids({ ...good, required_status_checks: { strict: true, contexts: [] } }), ['PROT-3']));
  test('required checks with no list fails PROT-3', () => assert.deepEqual(ids({ ...good, required_status_checks: { strict: true } }), ['PROT-3']));
  test('one required check is singular', () => assert.match(checkProtection(good)[2]?.text ?? '', /1 required status check: checks/));
  test('not strict fails PROT-4', () => assert.deepEqual(ids({ ...good, required_status_checks: { strict: false, contexts: ['checks'] } }), ['PROT-4']));
  test('no status checks at all fails PROT-3 and PROT-4', () => assert.deepEqual(ids({ ...good, required_status_checks: null }), ['PROT-3', 'PROT-4']));
  test('administrators exempt fails PROT-5', () => assert.deepEqual(ids({ ...good, enforce_admins: { enabled: false } }), ['PROT-5']));
  test('force pushes allowed fails PROT-6', () => assert.deepEqual(ids({ ...good, allow_force_pushes: { enabled: true } }), ['PROT-6']));
  test('deletion allowed fails PROT-7', () => assert.deepEqual(ids({ ...good, allow_deletions: { enabled: true } }), ['PROT-7']));
  test('open conversations allowed fails PROT-8', () => assert.deepEqual(ids({ ...good, required_conversation_resolution: { enabled: false } }), ['PROT-8']));
  test('an empty settings object fails everything, never passes by omission', () => assert.deepEqual(ids({}), ['PROT-1', 'PROT-2', 'PROT-3', 'PROT-4', 'PROT-5', 'PROT-6', 'PROT-7', 'PROT-8']));
  test('contexts that are a string, not a list, count as none instead of crashing', () => assert.deepEqual(ids({ ...good, required_status_checks: { strict: true, contexts: 'ci' as unknown as string[] } }), ['PROT-3']));
  test('settings of the wrong type fail instead of crashing', () => assert.deepEqual(ids({ ...good, required_status_checks: 'yes' as unknown as Protection['required_status_checks'], required_pull_request_reviews: 3 as unknown as Protection['required_pull_request_reviews'] }), ['PROT-1', 'PROT-2', 'PROT-3', 'PROT-4']));
  test('a review count that is a string is not a count', () => assert.deepEqual(ids({ ...good, required_pull_request_reviews: { dismiss_stale_reviews: true, required_approving_review_count: '2' as unknown as number } }), ['PROT-1']));
  test('a flag that is missing is not read as "blocked"', () => assert.deepEqual(ids({ ...good, allow_force_pushes: undefined, allow_deletions: undefined }), ['PROT-6', 'PROT-7']));
});
