// Seven checks on a GitHub Actions workflow file, read as text. No YAML library: the file layout is regular enough
// that the top-level keys, the job names and a few fields can be read by indentation.

export interface Job {
  name: string;
  needs: string[];
  fields: Record<string, string>;
  /** Every line of the job, for the rules that search it. */
  body: string[];
}

export interface Workflow {
  top: Record<string, string>;
  /** Raw lines of each top-level block, by key. */
  blocks: Record<string, string[]>;
  jobs: Job[];
}

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const WORKFLOW_RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'WF-1', title: 'The workflow asks for read-only access by default' },
  { id: 'WF-2', title: 'Every action is pinned to a version, not a branch' },
  { id: 'WF-3', title: 'Deploy can only start after the Release Gate job' },
  { id: 'WF-4', title: 'The gate waits for build, test and scan' },
  { id: 'WF-5', title: 'Deploy uses a named environment and never runs two at once' },
  { id: 'WF-6', title: 'It cannot be started by a pull request from a fork' },
  { id: 'WF-7', title: 'Every job has a time limit and no job prints a secret' },
];

const indentOf = (l: string): number => l.length - l.trimStart().length;
const stripComment = (l: string): string => l.replace(/\s+#.*$/, '');
const meaningful = (l: string): boolean => l.trim() !== '' && !l.trim().startsWith('#');

function parseList(value: string): string[] {
  const v = value.trim();
  if (v === '') return [];
  if (v.startsWith('[')) return v.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  return [v.replace(/^['"]|['"]$/g, '')];
}

export function parseWorkflow(text: string): Workflow {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const wf: Workflow = { top: {}, blocks: {}, jobs: [] };
  let currentTop = '';
  let inJobs = false;
  let job: Job | null = null;
  let needsList = false;
  for (const raw of lines) {
    if (!meaningful(raw)) continue;
    const line = stripComment(raw);
    const ind = indentOf(line);
    const t = line.trim();
    if (ind === 0) {
      const m = /^([A-Za-z_][\w-]*|"on"|'on'):\s*(.*)$/.exec(t);
      if (!m) continue;
      currentTop = m[1]!.replace(/["']/g, '');
      wf.top[currentTop] = m[2]!;
      wf.blocks[currentTop] = [];
      inJobs = currentTop === 'jobs';
      job = null;
      continue;
    }
    wf.blocks[currentTop]?.push(line);
    if (!inJobs) continue;
    if (ind === 2) {
      const m = /^([\w-]+):\s*$/.exec(t);
      if (m) {
        job = { name: m[1]!, needs: [], fields: {}, body: [] };
        wf.jobs.push(job);
        needsList = false;
      }
      continue;
    }
    if (!job) continue;
    job.body.push(line);
    if (ind === 4 && needsList && t.startsWith('- ')) job.needs.push(t.slice(2).trim().replace(/^['"]|['"]$/g, ''));
    else if (ind === 4) {
      needsList = false;
      const m = /^([\w-]+):\s*(.*)$/.exec(t);
      if (m) {
        job.fields[m[1]!] = m[2]!;
        if (m[1] === 'needs') {
          job.needs = parseList(m[2]!);
          needsList = m[2]!.trim() === '';
        }
      }
    } else if (needsList && ind > 4 && t.startsWith('- ')) job.needs.push(t.slice(2).trim().replace(/^['"]|['"]$/g, ''));
    else if (ind > 4 && needsList && !t.startsWith('- ')) needsList = false;
  }
  return wf;
}

// All jobs that must have finished before this one starts, directly or through other jobs.
export function ancestors(wf: Workflow, name: string, seen = new Set<string>()): Set<string> {
  const job = wf.jobs.find((j) => j.name === name);
  if (!job) return seen;
  for (const n of job.needs) if (!seen.has(n)) {
    seen.add(n);
    ancestors(wf, n, seen);
  }
  return seen;
}

export function checkWorkflow(text: string): Finding[] {
  const wf = parseWorkflow(text);
  const findings: Finding[] = [];
  const add = (id: string, pass: boolean, detail: string): void => {
    findings.push({ id, title: WORKFLOW_RULES.find((r) => r.id === id)!.title, pass, detail });
  };
  const allLines = text.replace(/\r\n?/g, '\n').split('\n').filter(meaningful).map(stripComment);
  const deploy = wf.jobs.find((j) => j.name === 'deploy');
  const gate = wf.jobs.find((j) => j.name === 'gate');

  // WF-1: a top-level permissions block with contents: read and nothing broader.
  const perms = wf.blocks['permissions'];
  if (wf.top['permissions'] === undefined) add('WF-1', false, 'there is no top-level permissions block, so jobs get the repository default');
  else if (wf.top['permissions'].trim() === 'write-all') add('WF-1', false, 'permissions: write-all');
  else {
    const writes = (perms ?? []).filter((l) => /:\s*write\s*$/.test(l)).map((l) => l.trim());
    const hasRead = wf.top['permissions'].trim() === 'read-all' || (perms ?? []).some((l) => /^\s*contents:\s*read\s*$/.test(l));
    add('WF-1', writes.length === 0 && hasRead, writes.length ? `write access at the top: ${writes.join(', ')}` : hasRead ? 'contents: read' : 'contents: read is not set');
  }

  // WF-2
  const loose: string[] = [];
  let uses = 0;
  for (const l of allLines) {
    const m = /^\s*(?:-\s+)?uses:\s*([^\s]+)/.exec(l);
    if (!m) continue;
    uses += 1;
    const ref = m[1]!;
    if (ref.startsWith('./') || ref.startsWith('docker://')) continue;
    const at = ref.indexOf('@');
    const version = at < 0 ? '' : ref.slice(at + 1);
    if (!/^(v?[0-9][\w.-]*|[0-9a-f]{40})$/.test(version)) loose.push(`${ref}`);
  }
  add('WF-2', loose.length === 0, loose.length === 0 ? `${uses} actions pinned` : `not pinned: ${loose.join(', ')}`);

  // WF-3
  if (!deploy) add('WF-3', false, 'there is no deploy job');
  else if (!gate) add('WF-3', false, 'there is no gate job');
  else {
    const needsGate = ancestors(wf, 'deploy').has('gate');
    const ifCond = deploy.fields['if'] ?? '';
    const bypass = /\b(always|cancelled|failure)\s*\(/.test(ifCond);
    const ignored = [gate, ...wf.jobs.filter((j) => ancestors(wf, 'deploy').has(j.name))].filter((j, i, a) => a.indexOf(j) === i).filter((j) => j.body.some((l) => /^\s*continue-on-error:\s*true\s*$/.test(l)) || (j.fields['continue-on-error'] ?? '') === 'true').map((j) => j.name);
    const problems = [needsGate ? '' : 'deploy does not need gate', bypass ? `deploy runs on "${ifCond.trim()}", so it can start after a failed gate` : '', ignored.length ? `continue-on-error: true on ${ignored.join(', ')} lets a failure pass` : ''].filter(Boolean);
    add('WF-3', problems.length === 0, problems.length === 0 ? 'deploy needs gate' : problems.join('; '));
  }

  // WF-4
  if (!gate) add('WF-4', false, 'there is no gate job');
  else {
    const before = ancestors(wf, 'gate');
    const missing = ['build', 'test', 'scan'].filter((n) => !before.has(n));
    add('WF-4', missing.length === 0, missing.length === 0 ? 'gate needs build, test and scan' : `the gate does not wait for: ${missing.join(', ')}`);
  }

  // WF-5
  if (!deploy) add('WF-5', false, 'there is no deploy job');
  else {
    const body = deploy.body.join('\n');
    const env = (deploy.fields['environment'] ?? '').trim() !== '' || /^\s{6}name:\s*\S+/m.test(body.split('environment:')[1] ?? '');
    const group = /concurrency:[\s\S]*?group:\s*\S+/.test(body) || /^\s{4}concurrency:\s*\S+/m.test(body);
    const cancels = /cancel-in-progress:\s*true/.test(body);
    const problems = [env ? '' : 'no environment', group ? '' : 'no concurrency group', cancels ? 'cancel-in-progress would stop a deploy half way' : ''].filter(Boolean);
    add('WF-5', problems.length === 0, problems.length === 0 ? 'environment and one-at-a-time group' : problems.join('; '));
  }

  // WF-6
  const on = (wf.blocks['on'] ?? []).concat(wf.top['on'] ? [wf.top['on']] : []).join('\n');
  const prt = /pull_request_target/.test(on);
  add('WF-6', !prt, prt ? 'pull_request_target runs with secrets on code from a fork' : 'no pull_request_target');

  // WF-7
  const noLimit = wf.jobs.filter((j) => (j.fields['timeout-minutes'] ?? '') === '').map((j) => j.name);
  const printed = allLines.filter((l) => /\b(echo|printf|cat)\b[^\n]*\$\{\{\s*secrets\./.test(l)).length;
  const problems7 = [noLimit.length ? `no timeout-minutes on: ${noLimit.join(', ')}` : '', printed ? `${printed} line(s) print a secret` : ''].filter(Boolean);
  add('WF-7', problems7.length === 0, problems7.length === 0 ? `${wf.jobs.length} jobs limited, no secret printed` : problems7.join('; '));
  return findings;
}

export function formatFindings(findings: Finding[]): string {
  const failed = findings.filter((f) => !f.pass).length;
  return [...findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id}  ${f.title}: ${f.detail}`), `${findings.length - failed} of ${findings.length} passed`].join('\n');
}
