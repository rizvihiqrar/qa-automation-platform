export type Result = { status: 'PASS' | 'FAIL'; id: string; text: string };

const pass = (id: string, text: string): Result => ({ status: 'PASS', id, text });
const fail = (id: string, text: string): Result => ({ status: 'FAIL', id, text });
const verdict = (id: string, problems: string[], ok: string): Result => (problems.length > 0 ? fail(id, problems.join('; ')) : pass(id, ok));

export const BRANCH_PATTERN = /^(feature|fix|docs|chore|test)\/[a-z0-9][a-z0-9-]*$/;
export const LONG_LIVED = ['main', 'master', 'develop'];
export const PR_HEADINGS = ['What changed', 'Why', 'How it was tested', 'Risk and rollback'];
export const JUNK_SUBJECTS = ['work in progress', 'fix stuff', 'update stuff', 'minor changes', 'misc changes', 'misc fixes', 'some changes', 'more changes', 'various fixes', 'update code'];
export const SUBJECT_MIN = 10;
export const SUBJECT_MAX = 72;
export const SECRET_FILE = /(^|\/)(\.env(\.[\w-]+)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|key|p12|pfx))$/;
export const IGNORE_PATTERNS = ['node_modules', '.env'];

// GIT-1: a pull request template with the four sections.
export function checkPrTemplate(content: string | undefined): Result {
  if (content === undefined) return fail('GIT-1', 'no .github/pull_request_template.md');
  const visible = content.replace(/<!--[\s\S]*?-->/g, '').replace(/^(`{3,}|~{3,})[\s\S]*?^\1[^\n]*$/gm, '');
  const headings = [...visible.matchAll(/^#{1,6}\s+(.+?):?\s*$/gm)].map((m) => (m[1] as string).trim().toLowerCase());
  const missing = PR_HEADINGS.filter((h) => !headings.includes(h.toLowerCase()));
  return verdict('GIT-1', missing.length > 0 ? [`the pull request template has no "${missing.join('", "')}" heading (the wording must match, a colon at the end is fine)`] : [], 'the pull request template has all 4 sections');
}

// GIT-2: CODEOWNERS with a rule that covers every path, naming an owner.
export function checkCodeowners(content: string | undefined): Result {
  if (content === undefined) return fail('GIT-2', 'no CODEOWNERS file');
  const rules = content.split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter((l) => l !== '');
  const at = rules.findIndex((l) => /^\*\s+\S*@\S+/.test(l));
  if (at < 0) return fail('GIT-2', 'CODEOWNERS has no "*" rule with an owner, so some paths have no reviewer');
  const catchAll = rules[at] as string;
  const ownerless = rules.slice(at + 1).filter((l) => l.split(/\s+/).length === 1);
  if (ownerless.length > 0) return fail('GIT-2', `a rule after the "*" line has no owner, so the last match leaves those paths without one: ${ownerless.join(', ')}`);
  return pass('GIT-2', `CODEOWNERS covers every path (${catchAll.split(/\s+/).slice(1).join(' ')}) with ${rules.length} rules`);
}

// GIT-3: local branch names follow <type>/<short-description>.
export function checkBranchNames(names: string[]): Result {
  const checked = names.filter((n) => !LONG_LIVED.includes(n));
  const bad = checked.filter((n) => !BRANCH_PATTERN.test(n));
  if (bad.length > 0) return fail('GIT-3', `branch names that break <type>/<short-description>: ${bad.join(', ')}`);
  return pass('GIT-3', checked.length === 0 ? 'no working branches to check' : `${checked.length} working branches follow <type>/<short-description>`);
}

// GIT-4: commit subjects are 10 to 72 characters, do not end with a full stop and are not junk like "wip".
export function checkCommitSubjects(subjects: string[]): Result {
  const problems: string[] = [];
  for (const s of subjects) {
    const shown = `"${s.length > 30 ? s.slice(0, 27) + '...' : s}"`;
    if (s.length < SUBJECT_MIN) problems.push(`${shown} is under ${SUBJECT_MIN} characters`);
    else if (s.length > SUBJECT_MAX) problems.push(`${shown} is over ${SUBJECT_MAX} characters`);
    else if (s.endsWith('.')) problems.push(`${shown} ends with a full stop`);
    else if (JUNK_SUBJECTS.includes(s.trim().toLowerCase())) problems.push(`${shown} says nothing`);
  }
  return verdict('GIT-4', problems, subjects.length === 0 ? 'no commits to check' : `${subjects.length} commit subjects are ${SUBJECT_MIN} to ${SUBJECT_MAX} characters with no full stop`);
}

// GIT-5: .gitignore keeps node_modules and .env out.
export function checkGitignore(content: string | undefined): Result {
  if (content === undefined) return fail('GIT-5', 'no .gitignore');
  const lines = content.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
  const norm = (l: string): string => l.replace(/^\*\*\//, '').replace(/^\//, '').replace(/\/\*?$/, '');
  const reincluded = lines.filter((l) => l.startsWith('!')).map((l) => norm(l.slice(1)));
  const covers: Record<string, string[]> = { node_modules: ['node_modules'], '.env': ['.env', '.env*', '.env.*', '*.env'] };
  const missing = IGNORE_PATTERNS.filter((p) => !lines.some((l) => !l.startsWith('!') && (covers[p] as string[]).includes(norm(l))) || reincluded.some((r) => (covers[p] as string[]).includes(r)));
  return verdict('GIT-5', missing.length > 0 ? [`.gitignore does not list ${missing.join(' and ')}`] : [], '.gitignore keeps node_modules and .env out');
}

// GIT-6: no secret-looking file is tracked.
export function checkTrackedFiles(paths: string[]): Result {
  const bad = paths.filter((p) => SECRET_FILE.test(p) && !/\.(example|sample|template)$/.test(p));
  return verdict('GIT-6', bad.length > 0 ? [`tracked files that look like secrets: ${bad.join(', ')}`] : [], `none of the ${paths.length} tracked files looks like a secret`);
}

type Flag = { enabled?: boolean } | undefined;
export type Protection = {
  required_status_checks?: { strict?: boolean; contexts?: string[] } | null;
  enforce_admins?: Flag;
  required_pull_request_reviews?: { dismiss_stale_reviews?: boolean; required_approving_review_count?: number } | null;
  allow_force_pushes?: Flag;
  allow_deletions?: Flag;
  required_conversation_resolution?: Flag;
};

// PROT-1 to PROT-8: the branch protection settings, as GitHub reports them.
export function checkProtection(p: Protection): Result[] {
  const obj = <T>(v: unknown): T | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as T) : undefined);
  const reviews = obj<NonNullable<Protection['required_pull_request_reviews']>>(p.required_pull_request_reviews);
  const checks = obj<NonNullable<Protection['required_status_checks']>>(p.required_status_checks);
  const count = typeof reviews?.required_approving_review_count === 'number' ? reviews.required_approving_review_count : 0;
  const contexts = Array.isArray(checks?.contexts) ? (checks?.contexts as string[]).map(String) : [];
  return [
    count >= 1 ? pass('PROT-1', `pull requests need ${count} approving ${count === 1 ? 'review' : 'reviews'}`) : fail('PROT-1', reviews ? 'a pull request is required but needs 0 approving reviews' : 'a pull request is not required'),
    reviews?.dismiss_stale_reviews === true ? pass('PROT-2', 'new commits dismiss earlier approvals') : fail('PROT-2', 'earlier approvals stay valid after new commits'),
    contexts.length > 0 ? pass('PROT-3', `${contexts.length} required status ${contexts.length === 1 ? 'check' : 'checks'}: ${contexts.join(', ')}`) : fail('PROT-3', 'no status check is required before merging'),
    checks?.strict === true ? pass('PROT-4', 'the branch must be up to date before merging') : fail('PROT-4', 'a branch that is behind can still merge'),
    p.enforce_admins?.enabled === true ? pass('PROT-5', 'the rules apply to administrators') : fail('PROT-5', 'administrators can skip the rules'),
    p.allow_force_pushes?.enabled === false ? pass('PROT-6', 'force pushes are blocked') : fail('PROT-6', 'force pushes are allowed'),
    p.allow_deletions?.enabled === false ? pass('PROT-7', 'the branch cannot be deleted') : fail('PROT-7', 'the branch can be deleted'),
    p.required_conversation_resolution?.enabled === true ? pass('PROT-8', 'review conversations must be resolved') : fail('PROT-8', 'open review conversations do not block a merge'),
  ];
}
