// The NIST CSF 2.0 self-assessment (docs/program-management/nist-csf): checks the
// scores' evidence against the repo and writes the tables.
//   node scripts/nist-csf.mjs [--write]
import { read, readJson, table, quoteProblem, testProblem, sourceProblem, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/nist-csf';
export const load = () => ({ ...readJson(`${DIR}/assessment.json`), claims: readJson(`${DIR}/claims.json`) });

export const FUNCTIONS = [['GV', 'Govern'], ['ID', 'Identify'], ['PR', 'Protect'], ['DE', 'Detect'], ['RS', 'Respond'], ['RC', 'Recover']];
// NIST CSWP 29, Table 1 (February 2024).
export const CATEGORIES = [
  'GV.OC', 'GV.RM', 'GV.RR', 'GV.PO', 'GV.OV', 'GV.SC', 'ID.AM', 'ID.RA', 'ID.IM',
  'PR.AA', 'PR.AT', 'PR.DS', 'PR.PS', 'PR.IR', 'DE.CM', 'DE.AE',
  'RS.MA', 'RS.AN', 'RS.CO', 'RS.MI', 'RC.RP', 'RC.CO',
];

// A finished plan item takes each category it names up one step: from nothing to
// "started", or from "started" to "in place". It never reaches 3, which needs an
// automatic check and is scored in the category itself.
export function after(data) {
  const now = Object.fromEntries(data.categories.map((c) => [c.id, c.before]));
  for (const p of data.plan.filter((x) => x.status === 'done')) {
    for (const id of p.raises) if (id in now && now[id] < 2) now[id] += 1;
  }
  return now;
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

export function byFunction(data) {
  const now = after(data);
  return FUNCTIONS.map(([id, name]) => {
    const mine = data.categories.filter((c) => c.id.startsWith(`${id}.`));
    return { id, name, count: mine.length, before: mean(mine.map((c) => c.before)), after: mean(mine.map((c) => now[c.id])) };
  });
}

export function problems(data = load(), readFile = read) {
  const out = [];
  const ids = data.categories.map((c) => c.id);
  for (const id of CATEGORIES) if (ids.filter((x) => x === id).length !== 1) out.push(`${id}: must be scored exactly once`);
  for (const id of ids) if (!CATEGORIES.includes(id)) out.push(`${id}: not a CSF 2.0 category`);
  for (const c of data.categories) {
    const say = (msg) => out.push(`${c.id}: ${msg}`);
    if (![0, 1, 2, 3].includes(c.before)) say('score must be 0 to 3');
    const evidence = c.evidence ?? [];
    if (c.before === 0 && (evidence.length || c.check)) say('scored 0, so it can cite nothing');
    if (c.before > 0 && !evidence.length) say(`scored ${c.before}, so it needs evidence`);
    if (c.before === 3 && !c.check) say('scored 3, so it needs the automatic check');
    if (c.before < 3 && !c.gap) say('below 3, so it needs its gap written down');
    for (const source of [...evidence, ...(c.check ? [c.check] : [])]) {
      const bad = sourceProblem(source, readFile);
      if (bad) say(bad);
    }
  }
  const done = data.plan.filter((p) => p.status === 'done');
  const open = data.plan.filter((p) => p.status === 'open');
  if (done.length + open.length !== data.plan.length) out.push('plan: every item is done or open');
  for (const p of done) {
    if (!p.files?.length) out.push(`${p.id}: done, so it needs the files that show it`);
    for (const f of p.files ?? []) {
      const bad = quoteProblem(f, readFile);
      if (bad) out.push(`${p.id}: ${bad}`);
    }
    // Lowest first: what was built first must have scored 0, the lowest there is.
    for (const id of p.built_first ? p.raises : []) {
      const c = data.categories.find((x) => x.id === id);
      if (c?.before !== 0) out.push(`${p.id}: raises ${id}, which was not among the lowest scores`);
    }
  }
  for (const p of data.plan) for (const id of p.raises) if (!CATEGORIES.includes(id)) out.push(`${p.id}: unknown category ${id}`);
  for (const { claim, test } of data.claims) {
    const bad = testProblem(test, readFile);
    if (bad) out.push(`claim "${claim}": ${bad}`);
  }
  return out;
}

const repoLink = (file) => `../../../${file}`;
const name = (file) => file.split('/').pop();

export function pages(data = load()) {
  const now = after(data);
  const functions = byFunction(data);
  const all = (pick) => mean(data.categories.map(pick)).toFixed(2);
  const summary = table(['Function', 'Categories', 'Before', 'Now'], [
    ...functions.map((f) => [`${f.name} (${f.id})`, f.count, f.before.toFixed(2), f.after.toFixed(2)]),
    ['**All categories**', data.categories.length, `**${all((c) => c.before)}**`, `**${all((c) => now[c.id])}**`],
  ]);
  const scale = table(['Score', 'Meaning'], data.scale.map((s) => [s.score, s.meaning]));
  // A score a plan item raised links to the files that item produced.
  const built = (id) => data.plan.filter((p) => p.status === 'done' && p.raises.includes(id)).flatMap((p) => p.files ?? []);
  const detail = table(['Category', 'Before', 'Now', 'Evidence', 'Gap when assessed'], data.categories.map((c) => [
    `${c.id} ${c.name}`, c.before, now[c.id],
    [...(c.evidence ?? []), ...(c.check ? [c.check] : []), ...built(c.id)].map((s) => `[${name(s.file)}](${repoLink(s.file)})`)
      .filter((v, i, list) => list.indexOf(v) === i).join(', '),
    c.gap ?? '',
  ]));
  const plan = table(['Item', 'What', 'Categories', 'Status'], data.plan.map((p) => [p.id, p.title, p.raises.join(', '), p.status]));
  const claims = table(['Claim', 'Proven by'], data.claims.map((c) => [c.claim, `[${name(c.test.file)}](${repoLink(c.test.file)})`]));
  return {
    [`${DIR}/README.md`]: { summary, scale, plan, detail },
    [`${DIR}/incident-plan.md`]: { claims },
  };
}

runCli(import.meta.url, { problems, pages });
