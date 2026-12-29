import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Practice User', GIT_AUTHOR_EMAIL: 'practice@example.com', GIT_COMMITTER_NAME: 'Practice User', GIT_COMMITTER_EMAIL: 'practice@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

export function git(dir: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: ENV });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

export function write(dir: string, file: string, text: string): void {
  const f = path.join(dir, file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
}

export function commit(dir: string, subject: string, file = 'notes.txt'): void {
  fs.appendFileSync(path.join(dir, file), `${subject}\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', subject);
}

// A new repository in a temporary folder. 'tidy' follows all six habits. 'seeded' breaks five of them on purpose (GIT-2 is left alone).
export function makeRepo(kind: 'tidy' | 'seeded' | 'empty'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `git-habits-${kind}-`));
  git(dir, 'init', '-q', '-b', 'main');
  if (kind === 'empty') return dir;
  const templates = path.join(PKG, 'templates');
  fs.cpSync(path.join(templates, '.github'), path.join(dir, '.github'), { recursive: true });
  write(dir, '.gitignore', 'node_modules/\n.env\n');
  write(dir, 'README.md', '# Practice service\n');
  if (kind === 'tidy') {
    commit(dir, 'Add the practice service and its README');
    commit(dir, 'Add a health endpoint with a test');
    commit(dir, 'Document how to run the service locally');
    git(dir, 'branch', 'feature/add-report');
    git(dir, 'branch', 'fix/login-redirect-loop');
  } else {
    write(dir, '.github/pull_request_template.md', '## What changed\n\n## Why\n\n## How it was tested\n');
    write(dir, '.gitignore', 'dist/\n');
    write(dir, '.env', 'API_TOKEN=made-up-value\n');
    commit(dir, 'Add the practice service and its README');
    commit(dir, 'wip');
    commit(dir, 'fixed some stuff in the login page.');
    commit(dir, 'Rewrite the whole login flow, move the session handling into a new module, and update every test that touched it');
    git(dir, 'branch', 'my-branch');
    git(dir, 'branch', 'Fix/Login Redirect'.replace(' ', '-'));
  }
  return dir;
}
