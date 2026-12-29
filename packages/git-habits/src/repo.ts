import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { checkBranchNames, checkCodeowners, checkCommitSubjects, checkGitignore, checkPrTemplate, checkTrackedFiles, type Result } from './rules.ts';

export const COMMITS_CHECKED = 20;

export class GitError extends Error {}

function git(dir: string, args: string[]): string {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new GitError(`git ${args.join(' ')} failed in ${dir}: ${(r.stderr ?? '').trim() || r.error?.message}`);
  return (r.stdout ?? '').replace(/\r\n/g, '\n');
}

const readIf = (dir: string, ...candidates: string[]): string | undefined => {
  for (const c of candidates) {
    const f = path.join(dir, c);
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  }
  return undefined;
};

export class NotARepoError extends Error {}

// Reads what the six GIT habits need from a repository on disk. Read-only: it runs git log, branch and ls-files.
export function auditRepo(dir: string): Result[] {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new NotARepoError(`${dir} is not a folder`);
  if (!fs.existsSync(path.join(dir, '.git'))) throw new NotARepoError(`${dir} is not a git repository (no .git folder)`);
  const local = git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).split('\n').filter((l) => l !== '');
  const remote = git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes']).split('\n').filter((l) => l !== '' && !l.endsWith('/HEAD') && l.includes('/')).map((l) => l.slice(l.indexOf('/') + 1));
  const branches = [...new Set([...local, ...remote])];
  const probe = spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: dir });
  if (probe.error) throw new GitError(`git could not be run: ${probe.error.message}`);
  const hasCommits = probe.status === 0;
  const subjects = hasCommits ? git(dir, ['log', `-${COMMITS_CHECKED}`, '--no-merges', '--format=%s']).split('\n').filter((l) => l !== '') : [];
  const tracked = hasCommits ? git(dir, ['ls-files', '-z']).split('\0').filter((l) => l !== '') : [];
  return [
    checkPrTemplate(readIf(dir, '.github/pull_request_template.md', 'pull_request_template.md', 'docs/pull_request_template.md')),
    checkCodeowners(readIf(dir, '.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS')),
    checkBranchNames(branches),
    checkCommitSubjects(subjects),
    checkGitignore(readIf(dir, '.gitignore')),
    checkTrackedFiles(tracked),
  ];
}
