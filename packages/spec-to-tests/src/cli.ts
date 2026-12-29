import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftAll } from './draft.ts';
import type { TestCase } from './draft.ts';
import { gate, parseApprovals } from './gate.ts';
import { renderBlocked, renderPlan } from './report.ts';
import { InputError, parseSpec } from './spec.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function opts(args: string[], known: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!known.includes(a)) throw new InputError(`Unknown option ${a}`);
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) throw new InputError(`${a} needs a value`);
    out[a.slice(2)] = v;
    i++;
  }
  return out;
}
const need = (o: Record<string, string>, k: string): string => o[k] ?? ((): never => { throw new InputError(`--${k} is required`); })();
const read = (f: string): string => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    throw new InputError(`Cannot read ${f}`);
  }
};

function parseDrafts(json: string): TestCase[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new InputError('The drafts file is not valid JSON');
  }
  const ok = (c: unknown): c is TestCase => {
    const o = c as Record<string, unknown>;
    return typeof o === 'object' && o !== null && typeof o.id === 'string' && typeof o.requirement === 'string' && typeof o.title === 'string' && Array.isArray(o.steps) && typeof o.expected === 'string' && typeof o.drafter === 'string';
  };
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every(ok)) throw new InputError('The drafts file must be a non-empty list of drafted cases (run draft first)');
  return raw;
}

function runGate(draftsFile: string, approvalsFile: string | undefined, out: string): number {
  const drafts = parseDrafts(read(draftsFile));
  const decisions = approvalsFile ? parseApprovals(read(approvalsFile)) : [];
  const g = gate(drafts, decisions);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'approval-log.json'), JSON.stringify({ blocked: g.blocked, undecided: g.undecided, questions: g.questions, log: g.log }, null, 2) + '\n');
  rmSync(join(out, 'approved-tests.md'), { force: true }); // a plan from an earlier run must not outlive a blocked one
  if (g.blocked) {
    process.stdout.write(renderBlocked(g));
    return 1;
  }
  writeFileSync(join(out, 'approved-tests.md'), renderPlan(g));
  const approved = g.rows.filter((r) => r.status === 'approved').length;
  console.log(`Released ${approved} of ${g.rows.length} cases. ${g.questions.length} ${g.questions.length === 1 ? 'question' : 'questions'} for the spec owner${g.questions.length ? ` (${g.questions.map((q) => q.requirement).join(', ')})` : ''}.`);
  return 0;
}

function main(argv: string[]): number {
  const [cmd, ...rest] = argv;
  if (cmd === 'draft') {
    const o = opts(rest, ['--spec', '--out']);
    const drafts = draftAll(parseSpec(read(need(o, 'spec'))));
    mkdirSync(dirname(resolve(need(o, 'out'))), { recursive: true });
    writeFileSync(need(o, 'out'), JSON.stringify(drafts, null, 2) + '\n');
    console.log(`Drafted ${drafts.length} cases.`);
    return 0;
  }
  if (cmd === 'gate') {
    const o = opts(rest, ['--drafts', '--approvals', '--out']);
    return runGate(need(o, 'drafts'), o.approvals, need(o, 'out'));
  }
  if (cmd === 'demo') {
    const out = join(root, 'output', 'demo');
    mkdirSync(out, { recursive: true });
    const drafts = join(out, 'drafts.json');
    writeFileSync(drafts, JSON.stringify(draftAll(parseSpec(read(join(root, 'examples', 'spec.md')))), null, 2) + '\n');
    console.log('1. Draft, and no approvals yet:');
    const blocked = runGate(drafts, undefined, join(out, 'blocked'));
    console.log('2. With the reviewer decisions:');
    const released = runGate(drafts, join(root, 'examples', 'approvals.json'), join(out, 'released'));
    return blocked === 1 && released === 0 ? 0 : 1;
  }
  throw new InputError('Use: draft --spec F --out F | gate --drafts F [--approvals F] --out DIR | demo');
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (e instanceof InputError) {
    console.error(e.message);
    process.exitCode = 2;
  } else throw e;
}
