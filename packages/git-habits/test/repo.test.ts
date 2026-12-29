import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { NotARepoError, auditRepo } from '../src/repo.ts';
import { PKG, commit, git, makeRepo, write } from '../src/fixture.ts';

const failing = (dir: string): string[] => auditRepo(dir).filter((r) => r.status === 'FAIL').map((r) => r.id);

describe('a repository on disk', () => {
  test('the tidy repository passes all six habits', () => {
    const results = auditRepo(makeRepo('tidy'));
    assert.deepEqual(results.map((r) => `${r.id}:${r.status}`), ['GIT-1:PASS', 'GIT-2:PASS', 'GIT-3:PASS', 'GIT-4:PASS', 'GIT-5:PASS', 'GIT-6:PASS']);
  });
  test('the seeded repository fails exactly the five seeded habits', () => assert.deepEqual(failing(makeRepo('seeded')), ['GIT-1', 'GIT-3', 'GIT-4', 'GIT-5', 'GIT-6']));
  test('the seeded repository keeps GIT-2, so a fix that breaks a good habit shows', () => {
    assert.equal(auditRepo(makeRepo('seeded')).find((r) => r.id === 'GIT-2')?.status, 'PASS');
  });
  test('a repository with no commits yet still audits, and says there is nothing to read', () => {
    const results = auditRepo(makeRepo('empty'));
    assert.match(results.find((r) => r.id === 'GIT-4')?.text ?? '', /no commits/);
    assert.deepEqual(results.filter((r) => r.status === 'FAIL').map((r) => r.id), ['GIT-1', 'GIT-2', 'GIT-5']);
  });
});

describe('each habit, broken in a real repository', () => {
  test('deleting the pull request template fails GIT-1 only', () => {
    const dir = makeRepo('tidy');
    fs.rmSync(path.join(dir, '.github/pull_request_template.md'));
    assert.deepEqual(failing(dir), ['GIT-1']);
  });
  test('a template in the repository root is found too', () => {
    const dir = makeRepo('tidy');
    fs.renameSync(path.join(dir, '.github/pull_request_template.md'), path.join(dir, 'pull_request_template.md'));
    assert.deepEqual(failing(dir), []);
  });
  test('CODEOWNERS in the root or in docs is found too', () => {
    for (const where of ['CODEOWNERS', 'docs/CODEOWNERS']) {
      const dir = makeRepo('tidy');
      fs.mkdirSync(path.join(dir, path.dirname(where)), { recursive: true });
      fs.renameSync(path.join(dir, '.github/CODEOWNERS'), path.join(dir, where));
      assert.deepEqual(failing(dir), [], where);
    }
  });
  test('deleting CODEOWNERS fails GIT-2 only', () => {
    const dir = makeRepo('tidy');
    fs.rmSync(path.join(dir, '.github/CODEOWNERS'));
    assert.deepEqual(failing(dir), ['GIT-2']);
  });
  test('a badly named branch fails GIT-3 only and is named', () => {
    const dir = makeRepo('tidy');
    git(dir, 'branch', 'Johns_Branch');
    assert.deepEqual(failing(dir), ['GIT-3']);
    assert.match(auditRepo(dir).find((r) => r.id === 'GIT-3')?.text ?? '', /Johns_Branch/);
  });
  test('the branch you are standing on is checked too', () => {
    const dir = makeRepo('tidy');
    git(dir, 'checkout', '-q', '-b', 'quick-fix');
    assert.deepEqual(failing(dir), ['GIT-3']);
  });
  test('a bad commit subject fails GIT-4 only', () => {
    const dir = makeRepo('tidy');
    commit(dir, 'oops.');
    assert.deepEqual(failing(dir), ['GIT-4']);
  });
  test('only the last 20 commits are read: a bad one 21 back is not held against the repo', () => {
    const dir = makeRepo('empty');
    fs.cpSync(path.join(PKG, 'templates/.github'), path.join(dir, '.github'), { recursive: true });
    write(dir, '.gitignore', 'node_modules\n.env\n');
    commit(dir, 'wip');
    for (let i = 0; i < 20; i++) commit(dir, `Add the numbered change ${String(i).padStart(2, '0')} to notes`);
    assert.equal(auditRepo(dir).find((r) => r.id === 'GIT-4')?.status, 'PASS');
    commit(dir, 'wip');
    assert.equal(auditRepo(dir).find((r) => r.id === 'GIT-4')?.status, 'FAIL');
  });
  test('merge commits are not judged (their subject is written by the tool)', () => {
    const dir = makeRepo('tidy');
    git(dir, 'checkout', '-q', '-b', 'feature/side');
    commit(dir, 'Add a side change in its own branch', 'side.txt');
    git(dir, 'checkout', '-q', 'main');
    commit(dir, 'Add a main change while the side branch waits');
    git(dir, 'merge', '--no-ff', '-q', '-m', 'Merge it', 'feature/side');
    assert.equal(auditRepo(dir).find((r) => r.id === 'GIT-4')?.status, 'PASS');
  });
  test('a .gitignore without .env fails GIT-5 only', () => {
    const dir = makeRepo('tidy');
    write(dir, '.gitignore', 'node_modules/\n');
    git(dir, 'add', '-A');
    assert.deepEqual(failing(dir), ['GIT-5']);
  });
  test('a committed .env fails GIT-6 only', () => {
    const dir = makeRepo('tidy');
    write(dir, '.env', 'TOKEN=made-up\n');
    git(dir, 'add', '-f', '.env');
    git(dir, 'commit', '-q', '-m', 'Add the local settings by mistake');
    assert.deepEqual(failing(dir), ['GIT-6']);
  });
  test('a .env that is on disk but not tracked is not held against the repo', () => {
    const dir = makeRepo('tidy');
    write(dir, '.env', 'TOKEN=made-up\n');
    assert.deepEqual(failing(dir), []);
  });
});

describe('what git reports and the audit must still read', () => {
  test('a secret in a folder with a non-ASCII name is found (git prints such paths quoted unless told not to)', () => {
    const dir = makeRepo('tidy');
    write(dir, 'caf\u00e9/.env', 'TOKEN=made-up\n');
    git(dir, 'add', '-f', '-A');
    git(dir, 'commit', '-q', '-m', 'Add a settings file in a folder with an accent');
    assert.deepEqual(failing(dir), ['GIT-6']);
    assert.match(auditRepo(dir).find((r) => r.id === 'GIT-6')?.text ?? '', /caf\u00e9\/\.env/);
  });
  test('a badly named branch that exists only on the remote is found', () => {
    const dir = makeRepo('tidy');
    git(dir, 'update-ref', 'refs/remotes/origin/my-branch', 'HEAD');
    assert.deepEqual(failing(dir), ['GIT-3']);
    assert.match(auditRepo(dir).find((r) => r.id === 'GIT-3')?.text ?? '', /my-branch/);
  });
  test('a remote branch with a good name, and origin/HEAD, are not a problem', () => {
    const dir = makeRepo('tidy');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'update-ref', 'refs/remotes/origin/fix/a-real-fix', 'HEAD');
    git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    assert.deepEqual(failing(dir), []);
  });
  test('the same branch name locally and on the remote is listed once', () => {
    const dir = makeRepo('tidy');
    git(dir, 'branch', 'Bad_Name');
    git(dir, 'update-ref', 'refs/remotes/origin/Bad_Name', 'HEAD');
    assert.match(auditRepo(dir).find((r) => r.id === 'GIT-3')?.text ?? '', /: Bad_Name$/);
  });
});

describe('what it will not do', () => {
  test('a folder that is not a repository is a clear error', () => {
    const dir = fs.mkdtempSync(path.join(path.dirname(makeRepo('empty')), 'plain-'));
    assert.throws(() => auditRepo(dir), NotARepoError);
    assert.throws(() => auditRepo(dir), /no \.git folder/);
  });
  test('a folder that does not exist is a clear error', () => assert.throws(() => auditRepo(path.join(makeRepo('empty'), 'nope')), /is not a folder/));
  test('a file instead of a folder is a clear error', () => {
    const dir = makeRepo('tidy');
    assert.throws(() => auditRepo(path.join(dir, 'README.md')), /is not a folder/);
  });
  test('it only reads: the files and the git history are the same afterwards', () => {
    const dir = makeRepo('seeded');
    const snap = (): string => crypto.createHash('sha256').update(git(dir, 'status', '--porcelain=v2', '--branch')).update(git(dir, 'for-each-ref')).update(git(dir, 'log', '--format=%H')).update(fs.readdirSync(dir).join(',')).digest('hex');
    const before = snap();
    auditRepo(dir);
    assert.equal(snap(), before);
  });
});
