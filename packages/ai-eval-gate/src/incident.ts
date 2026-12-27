// The second eval set: an incident summarizer, built from real logs of a live game day (qa-practice-api, 2026-12-26).
//
// A window is 12 lines of the merged traffic, API and pager logs, each with a number. The model is asked whether the
// window shows an incident and, if it does, to name the cause, cite one line by number and quote it. Everything here is
// plain code with no model in it:
//   - the windows and their labels are built from the raw logs by build() (same input, same output, a test checks it),
//   - a quote is grounded only if it appears word for word inside the line it cites (the groundedness check),
//   - a score is a count of windows, and the gate compares counts, as the bug-triage gate does.
import fs from 'node:fs';
import path from 'node:path';
import { PKG, read, sha256 } from './data.ts';

export const DIR = 'incident';
export const CAUSES = ['database-unavailable', 'slow-responses', 'bad-deploy', 'none'] as const;
export type Cause = (typeof CAUSES)[number];
export const WINDOW = 12; // lines in a window
export const MIN_QUOTE = 8; // a quote shorter than this proves nothing ("ready" is in half the lines)

export interface Line {
  n: number; // 1 to 12 inside the window
  text: string; // what the model sees after "L<n> ": time, source and the log text
}
export interface Window {
  id: string;
  lines: Line[];
  incident: boolean;
  what: Cause;
  evidence: number[]; // line numbers that show the incident (empty when calm)
}
export interface Answer {
  id: string;
  reply: string;
}
export interface Run {
  name: string;
  model: string;
  how: string;
  template: string;
  prompts: Record<string, string>;
  answers: Answer[];
}

export const rd = (rel: string): string => read(`${DIR}/${rel}`);
export const loadWindows = (): Window[] => JSON.parse(rd('windows.json')) as Window[];
export const renderWindow = (w: Window): string => w.lines.map((l) => `L${l.n} ${l.text}`).join('\n');
export const render = (template: string, w: Window): string => template.replace('{{window}}', () => renderWindow(w));

export function promptFiles(): { file: string; name: string; text: string }[] {
  const out = [{ file: `${DIR}/prompt.md`, name: 'live', text: rd('prompt.md') }];
  const dir = path.join(PKG, DIR, 'candidates');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) out.push({ file: `${DIR}/candidates/${f}`, name: f.replace(/\.md$/, ''), text: rd(`candidates/${f}`) });
  return out;
}
const loadDir = (sub: string): Run[] => (fs.existsSync(path.join(PKG, DIR, sub)) ? fs.readdirSync(path.join(PKG, DIR, sub)).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(rd(`${sub}/${f}`)) as Run) : []);
export const loadRuns = (): Run[] => loadDir('runs');
export const loadNoiseRuns = (): Run[] => loadDir('noise');

// ---------------------------------------------------------------- building the windows from the raw logs

const DAY = '2026-12-26';
interface Raw {
  time: string; // HH:MM:SS.mmm
  src: 'traffic' | 'api' | 'pager';
  text: string;
  order: number;
}

/** Merge the three logs the model may see. ground-truth.txt is the answer key and is never shown. Lines with no time are dropped. */
export function merge(traffic: string, api: string, pager: string): string[] {
  const rows: Raw[] = [];
  let order = 0;
  for (const l of traffic.split('\n')) {
    const m = /^(\d\d:\d\d:\d\d\.\d{3}) (ready=.*)$/.exec(l);
    if (m) rows.push({ time: m[1]!, src: 'traffic', text: m[2]!, order: order++ });
  }
  for (const l of api.split('\n')) {
    const m = new RegExp(`^${DAY}T(\\d\\d:\\d\\d:\\d\\d\\.\\d{3})Z (.*)$`).exec(l);
    if (m) rows.push({ time: m[1]!, src: 'api', text: m[2]!, order: order++ });
  }
  for (const l of pager.split('\n')) {
    const m = /^(\d\d:\d\d:\d\d\.\d{3}) (.*)$/.exec(l);
    if (m) rows.push({ time: m[1]!, src: 'pager', text: m[2]!, order: order++ });
  }
  rows.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.order - b.order));
  return rows.map((r) => `${r.time} ${r.src.padEnd(7)} ${r.text}`);
}

/** A line shows the incident when the API said the database was unavailable, a health or product check returned 503, or the pager paged. */
export const isEvidence = (line: string): boolean => / api +.*(database unavailable|postgres (connection|pool) error)/.test(line) || /ready=503/.test(line) || / pager +PAGE/.test(line);
const isPager = (line: string): boolean => / pager /.test(line);

/** Pick the windows: `incident` windows spread evenly across the outage, `calm` windows spread across the quiet time before and after it. */
export function build(merged: string[], incident = 25, calm = 15): Window[] {
  if (incident < 2 || calm < 2) throw new Error('build needs at least 2 incident and 2 calm windows');
  const ev = merged.map((l, i) => (isEvidence(l) ? i : -1)).filter((i) => i >= 0);
  if (!ev.length) throw new Error('the logs hold no failure line, so there is no incident to cut windows from');
  const first = ev[0]!;
  const last = ev[ev.length - 1]!;
  const picks: { start: number; incident: boolean }[] = [];
  const lo = Math.max(0, first - 6);
  const hi = last - 6;
  for (let k = 0; k < incident; k++) picks.push({ start: Math.round(lo + (k * (hi - lo)) / (incident - 1)), incident: true });
  // Calm windows: no evidence and no pager line in them (a window with only the all-clear is neither, so it is left out).
  const ok = (s: number) => merged.slice(s, s + WINDOW).every((l) => !isEvidence(l) && !isPager(l));
  const quiet: number[] = [];
  for (let s = 0; s + WINDOW <= merged.length; s += WINDOW) if (ok(s) && (s + WINDOW <= first - 40 || s >= last + 40)) quiet.push(s);
  if (quiet.length < calm) throw new Error(`only ${quiet.length} quiet windows in the logs, ${calm} wanted`);
  for (let k = 0; k < calm; k++) picks.push({ start: quiet[Math.round((k * (quiet.length - 1)) / (calm - 1))]!, incident: false });
  picks.sort((a, b) => a.start - b.start);
  return picks.map((p, i) => {
    const lines = merged.slice(p.start, p.start + WINDOW).map((text, j) => ({ n: j + 1, text }));
    const evidence = lines.filter((l) => isEvidence(l.text)).map((l) => l.n);
    return { id: `W${String(i + 1).padStart(2, '0')}`, lines, incident: evidence.length > 0, what: evidence.length ? 'database-unavailable' : 'none', evidence } as Window;
  });
}

/** The merged log and the windows, rebuilt from the raw logs. check() compares this with what is committed. */
export function rebuilt(): { merged: string; windows: string } {
  const lines = merge(rd('raw/traffic.txt').replace(/\r/g, ''), rd('raw/api.txt').replace(/\r/g, ''), rd('raw/pager.txt').replace(/\r/g, ''));
  return { merged: lines.join('\n') + '\n', windows: JSON.stringify(build(lines), null, 2) + '\n' };
}

export function validate(raw: unknown, ids: string[]): Answer[] {
  if (!Array.isArray(raw)) throw new Error('answers must be a JSON array');
  const seen = new Set<string>();
  const answers = raw.map((a: unknown, i) => {
    const o = a as Record<string, unknown>;
    if (typeof o?.id !== 'string' || !ids.includes(o.id)) throw new Error(`answer ${i}: unknown id ${String(o?.id)}`);
    if (seen.has(o.id)) throw new Error(`${o.id}: answered twice`);
    if (typeof o.reply !== 'string') throw new Error(`${o.id}: reply must be text`);
    seen.add(o.id);
    return { id: o.id, reply: o.reply };
  });
  const missing = ids.filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`no answer for ${missing.join(', ')}`);
  return answers.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------- reading a reply

export interface Reply {
  incident: boolean;
  what: Cause;
  line: number | null;
  quote: string | null;
}

/** One JSON object with exactly incident, what, line and quote. "no" has no line and no quote, "yes" has both. Anything else is null. */
export function parseReply(reply: string): Reply | null {
  let o: unknown;
  try {
    o = JSON.parse(reply.trim());
  } catch {
    return null;
  }
  const r = o as Record<string, unknown>;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  if (Object.keys(r).sort().join() !== 'incident,line,quote,what') return null;
  if (r.incident !== 'yes' && r.incident !== 'no') return null;
  if (!(CAUSES as readonly unknown[]).includes(r.what)) return null;
  const yes = r.incident === 'yes';
  if (yes === (r.what === 'none')) return null; // "yes" needs a cause, "no" needs none
  if (yes) {
    if (typeof r.line !== 'number' || !Number.isInteger(r.line) || typeof r.quote !== 'string') return null;
  } else if (r.line !== null || r.quote !== null) return null;
  return { incident: yes, what: r.what as Cause, line: yes ? (r.line as number) : null, quote: yes ? (r.quote as string) : null };
}

/** The groundedness check: the cited line exists and the quote appears word for word inside it. */
export function grounded(r: Reply, w: Window): boolean {
  if (!r.incident) return true;
  const line = w.lines.find((l) => l.n === r.line);
  return !!line && typeof r.quote === 'string' && r.quote.length >= MIN_QUOTE && line.text.includes(r.quote);
}

// ---------------------------------------------------------------- scoring

export interface Score {
  run: string;
  n: number;
  incidentRight: number; // windows where yes or no matched the label
  causeRight: number; // windows where the cause matched the label
  falseAlarms: string[]; // calm windows called an incident
  missed: string[]; // incident windows called calm
  ungrounded: string[]; // said yes, but the cited line does not contain the quote
  notEvidence: string[]; // grounded, but the cited line is not one that shows the incident
  citedEvidence: number; // incident windows called right whose cited line shows the incident
  badFormat: string[];
}

export function score(run: Run, windows: Window[]): Score {
  const byId = new Map(run.answers.map((a) => [a.id, a]));
  const s: Score = { run: run.name, n: windows.length, incidentRight: 0, causeRight: 0, falseAlarms: [], missed: [], ungrounded: [], notEvidence: [], citedEvidence: 0, badFormat: [] };
  for (const w of windows) {
    const r = parseReply(byId.get(w.id)?.reply ?? '');
    if (!r) {
      s.badFormat.push(w.id);
      continue;
    }
    if (r.incident === w.incident) s.incidentRight += 1;
    if (r.what === w.what) s.causeRight += 1;
    if (r.incident && !w.incident) s.falseAlarms.push(w.id);
    if (!r.incident && w.incident) s.missed.push(w.id);
    if (r.incident) {
      if (!grounded(r, w)) s.ungrounded.push(w.id);
      else if (!w.evidence.includes(r.line!)) s.notEvidence.push(w.id);
      else if (w.incident) s.citedEvidence += 1;
    }
  }
  return s;
}

/** The reference: the average of several runs of one prompt. Counts may be fractions; the gate rounds them. */
export function meanScore(scores: Score[], label: string): Score {
  const first = scores[0]!;
  const mean = (pick: (s: Score) => number) => scores.reduce((t, s) => t + pick(s), 0) / scores.length;
  return { ...first, run: label, incidentRight: mean((s) => s.incidentRight), causeRight: mean((s) => s.causeRight), citedEvidence: mean((s) => s.citedEvidence), falseAlarms: Array(Math.round(mean((s) => s.falseAlarms.length))).fill(''), missed: [], ungrounded: [], notEvidence: [], badFormat: [] };
}

// ---------------------------------------------------------------- the gate

export interface Rules {
  baseline: string;
  maxBadFormat: number; // replies that are not one well-formed JSON object
  maxUngrounded: number; // quotes that are not inside the line they cite. Not compared with the baseline: it is a plain limit
  incidentMaxDrop: number; // windows the candidate may lose against the baseline, yes or no
  falseAlarmMaxExtra: number; // calm windows the candidate may call an incident beyond the baseline
  citedEvidenceMaxDrop: number; // windows where the candidate may stop citing a line that shows the incident
}
export interface Check {
  name: string;
  pass: boolean;
  detail: string;
}
export interface Verdict {
  run: string;
  pass: boolean;
  checks: Check[];
}
export const loadRules = (): Rules => JSON.parse(rd('gate.json')) as Rules;
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

export function gate(base: Score, cand: Score, rules: Rules): Verdict {
  const refI = Math.round(base.incidentRight);
  const refE = Math.round(base.citedEvidence);
  const refF = base.falseAlarms.length;
  const dropI = refI - cand.incidentRight;
  const dropE = refE - cand.citedEvidence;
  const extraF = cand.falseAlarms.length - refF;
  const avg = (x: number, ref: number) => (ref === x ? '' : ` (average ${fmt(x)})`);
  const checks: Check[] = [
    { name: 'well-formed replies', pass: cand.badFormat.length <= rules.maxBadFormat, detail: `${cand.badFormat.length} bad (allowed ${rules.maxBadFormat})${cand.badFormat.length ? `: ${cand.badFormat.join(', ')}` : ''}` },
    { name: 'grounded quotes', pass: cand.ungrounded.length <= rules.maxUngrounded, detail: `${cand.ungrounded.length} quotes not found in the cited line (allowed ${rules.maxUngrounded})${cand.ungrounded.length ? `: ${cand.ungrounded.join(', ')}` : ''}` },
    { name: 'incident or calm against baseline', pass: dropI <= rules.incidentMaxDrop, detail: `${cand.incidentRight} against ${refI}${avg(base.incidentRight, refI)}: lost ${Math.max(dropI, 0)} (allowed ${rules.incidentMaxDrop})` },
    { name: 'false alarms against baseline', pass: extraF <= rules.falseAlarmMaxExtra, detail: `${cand.falseAlarms.length} calm windows called an incident, baseline ${refF}: ${Math.max(extraF, 0)} extra (allowed ${rules.falseAlarmMaxExtra})` },
    { name: 'cites a line that shows the incident', pass: dropE <= rules.citedEvidenceMaxDrop, detail: `${cand.citedEvidence} against ${refE}${avg(base.citedEvidence, refE)}: lost ${Math.max(dropE, 0)} (allowed ${rules.citedEvidenceMaxDrop})` },
  ];
  return { run: cand.run, pass: checks.every((c) => c.pass), checks };
}

export function referenceRuns(rules: Rules, runs: Run[]): Run[] {
  const base = runs.find((x) => x.name === rules.baseline);
  if (!base) throw new Error(`no recorded run called ${rules.baseline}`);
  return [base, ...loadNoiseRuns().filter((r) => r.template === base.template)];
}

export function gateByName(name: string): { verdict: Verdict; base: Score; cand: Score } {
  const rules = loadRules();
  const runs = loadRuns();
  const cand = runs.find((x) => x.name === name);
  if (!cand) throw new Error(`no recorded run called ${name} (have: ${runs.map((x) => x.name).join(', ')})`);
  const windows = loadWindows();
  const refs = referenceRuns(rules, runs);
  const base = refs.length > 1 ? meanScore(refs.map((r) => score(r, windows)), `${rules.baseline} (mean of ${refs.length} runs)`) : score(refs[0]!, windows);
  const c = score(cand, windows);
  return { verdict: gate(base, c, rules), base, cand: c };
}

/** Each run of the unchanged prompt, gated as a candidate against the average of the others: how many would the gate wrongly block? */
export function measureNoise(runs: Run[], windows: Window[], rules: Rules) {
  const scores = runs.map((r) => score(r, windows));
  const falseAlarms: { candidate: string; why: string[] }[] = [];
  for (let j = 0; j < runs.length; j++) {
    const ref = meanScore(scores.filter((_, i) => i !== j), `the other ${runs.length - 1}`);
    const v = gate(ref, scores[j]!, rules);
    if (!v.pass) falseAlarms.push({ candidate: runs[j]!.name, why: v.checks.filter((c) => !c.pass).map((c) => `${c.name} (${c.detail})`) });
  }
  const spread = (pick: (s: Score) => number) => Math.max(...scores.map(pick)) - Math.min(...scores.map(pick));
  return {
    runs: scores.map((s) => ({ name: s.run, incident: s.incidentRight, falseAlarms: s.falseAlarms.length, cited: s.citedEvidence, ungrounded: s.ungrounded.length })),
    incidentSpread: spread((s) => s.incidentRight),
    citedSpread: spread((s) => s.citedEvidence),
    falseAlarmSpread: spread((s) => s.falseAlarms.length),
    comparisons: runs.length,
    falseAlarms,
  };
}

export { sha256 };
