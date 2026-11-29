// The AI tool assessment (docs/program-management/ai-governance): checks the risks
// against the first draft and the code, and writes the tables.
//   node scripts/ai-governance.mjs [--write]
import { read, readJson, table, quoteProblem, sourceProblem, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/ai-governance';
export const load = () => ({ ...readJson(`${DIR}/assessment.json`), draft: readJson(`${DIR}/first-draft.json`) });

export const rating = (r) => r.likelihood * r.impact;
// Highest first; a tie goes to the lower id.
export const ranked = (data) => [...data.risks].sort((a, b) => rating(b) - rating(a) || a.id.localeCompare(b.id));

export function problems(data = load(), readFile = read) {
  const out = [];
  const byId = new Map(data.risks.map((r) => [r.id, r]));
  if (byId.size !== data.risks.length) out.push('a risk id is used twice');
  // The first draft is the baseline for the measure, so nothing in it may be dropped or reworded.
  for (const d of data.draft.risks) {
    const r = byId.get(d.id);
    if (!r) out.push(`${d.id}: in the first draft, missing from the assessment`);
    else if (r.risk !== d.risk) out.push(`${d.id}: reworded since the first draft`);
  }
  const drafted = new Set(data.draft.risks.map((d) => d.id));
  for (const r of data.risks) {
    const say = (msg) => out.push(`${r.id}: ${msg}`);
    if (r.found !== (drafted.has(r.id) ? 'first draft' : 'code review')) say(`found is "${r.found}", which the first draft does not agree with`);
    for (const k of ['likelihood', 'impact']) if (![1, 2, 3].includes(r[k])) say(`${k} must be 1, 2 or 3`);
    if (!['controlled', 'partly', 'open'].includes(r.status)) say(`unknown status ${r.status}`);
    if (r.status !== 'open' && (!r.control || !r.evidence?.length)) say(`${r.status}, so it needs a control and evidence`);
    if (r.status === 'controlled' && r.action) say('controlled, so it has no open action');
    if (r.status !== 'controlled' && !r.action) say(`${r.status}, so it needs an action`);
    // A risk found in the code must show the line: that line leaving is how a fix is noticed.
    if (r.found === 'code review' && !r.evidence?.length) say('found in the code, so it needs the line');
    for (const source of r.evidence ?? []) {
      const bad = sourceProblem(source, readFile);
      if (bad) say(bad);
    }
    if (!data.policy.some((p) => p.risks.includes(r.id))) say('no policy rule covers it');
  }
  for (const p of data.policy) {
    // With no risks, "every risk is controlled" would be true of nothing.
    if (!p.risks.length) { out.push(`${p.id}: names no risk`); continue; }
    const mine = p.risks.map((id) => byId.get(id));
    if (mine.some((r) => !r)) { out.push(`${p.id}: names a risk that does not exist`); continue; }
    // "yes" only when every risk is controlled; "no" only when something is open.
    const expected = mine.every((r) => r.status === 'controlled') ? 'yes' : mine.some((r) => r.status === 'open') ? 'no' : 'partly';
    if (p.met !== expected) out.push(`${p.id}: marked "${p.met}", but its risks make it "${expected}"`);
  }
  for (const f of data.facts) {
    const bad = quoteProblem(f.source, readFile);
    if (bad) out.push(`fact "${f.question}": ${bad}`);
  }
  return out;
}

export function counts(data) {
  const n = (key, value) => data.risks.filter((r) => r[key] === value).length;
  return {
    first: n('found', 'first draft'),
    missed: n('found', 'code review'),
    controlled: n('status', 'controlled'),
    partly: n('status', 'partly'),
    open: n('status', 'open'),
    met: data.policy.filter((p) => p.met === 'yes').length,
  };
}

const repoLink = (file) => `../../../${file}`;
const name = (file) => file.split('/').pop();
const links = (list) => (list ?? []).map((s) => `[${name(s.file)}](${repoLink(s.file)})`).filter((v, i, all) => all.indexOf(v) === i).join(', ');

export function pages(data = load()) {
  const c = counts(data);
  const summary = table(['', ''], [
    ['Risks in the first draft, written from the README', c.first],
    ['Risks the first draft missed, found by reading the code', c.missed],
    ['Controlled', c.controlled],
    ['Partly controlled', c.partly],
    ['Open', c.open],
    ['Policy rules met in full', `${c.met} of ${data.policy.length}`],
  ]);
  const facts = table(['Question', 'Answer', 'Shown in'], data.facts.map((f) => [f.question, f.answer, links([f.source])]));
  const policy = table(['Rule', 'What it says', 'Risks', 'Met'], data.policy.map((p) => [p.id, p.rule, p.risks.join(', '), p.met]));
  const risks = table(['Risk', 'What could happen', 'Found by', 'Rating', 'Status', 'Control or action'], ranked(data).map((r) => [
    r.id, r.risk, r.found, `${r.likelihood} x ${r.impact} = ${rating(r)}`, r.status,
    [r.control, r.action && `**Action:** ${r.action}`, links(r.evidence)].filter(Boolean).join(' '),
  ]));
  return { [`${DIR}/README.md`]: { summary, facts, policy, risks } };
}

runCli(import.meta.url, { problems, pages });
