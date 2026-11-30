// The operating cadence page (docs/program-management/operating-cadence): runs the
// review checklist over the invented decisions and gates, and writes the tables.
//   node scripts/operating-cadence.mjs [--write]
import { read, readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/operating-cadence';
export const load = () => readJson(`${DIR}/cadence.json`);

const blank = (v) => !String(v ?? '').trim();

// A gate cites a job of the workflow, or one row of its package matrix. Exactly one
// line must be it, spacing aside, so a commented or removed one is noticed even
// when the same package has other rows.
export function evidenceProblem({ file, job, row }, readFile = read) {
  if (!file || !(job || row)) return 'evidence needs a file and a job or a matrix row';
  let text;
  try { text = readFile(file); } catch { return `evidence file ${file} does not exist`; }
  const squash = (line) => line.replace(/\s+/g, ' ').trimEnd();
  const wanted = job ? `  ${job}:` : `- ${row}`;
  const hits = text.split('\n').filter((line) => (job ? line.trimEnd() : squash(line).trimStart()) === wanted);
  return hits.length === 1 ? null : `"${job ?? row}" is on ${hits.length} lines of ${file}, not 1`;
}

// The checklist. Each rule lists the items it looks at and says which of them fail.
export const RULES = [
  { id: 'R1', text: 'Every forum has a chair, a frequency, a record and something it decides', of: (d) => d.forums, fails: (f) => blank(f.chair) || blank(f.every) || blank(f.record) || !f.decides?.length },
  { id: 'R2', text: 'Every kind of decision belongs to exactly one forum', of: (d) => d.types.map((id) => ({ id })), fails: (t, d) => d.forums.filter((f) => f.decides?.includes(t.id)).length !== 1 },
  { id: 'R3', text: 'Every decision has an owner', of: (d) => d.decisions, fails: (x) => blank(x.owner) },
  { id: 'R4', text: 'Every decision was taken by the forum that holds its kind', of: (d) => d.decisions, fails: (x, d) => !d.forums.find((f) => f.id === x.forum)?.decides?.includes(x.type) },
  { id: 'R5', text: 'Every decision has a written record', of: (d) => d.decisions, fails: (x) => blank(x.record) },
  { id: 'R6', text: 'Every gate has an owner, an entry condition and an exit condition', of: (d) => d.gates, fails: (g) => blank(g.owner) || blank(g.entry) || blank(g.exit) },
  { id: 'R7', text: 'Every gate links to a job that produces its evidence', of: (d) => d.gates, fails: (g) => !g.evidence },
];

export const findings = (data) => RULES.flatMap((r) => r.of(data).filter((item) => r.fails(item, data)).map((item) => ({ item: item.id, rule: r.id })));

const key = (f) => `${f.item} ${f.rule}`;

// The sample has faults put in on purpose, listed under "seeded". The page is only
// true while the checklist finds exactly those.
export function problems(data = load(), readFile = read) {
  const out = [];
  for (const list of [data.forums, data.decisions, data.gates]) {
    const ids = list.map((x) => x.id);
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`${id}: used twice`);
  }
  const found = findings(data).map(key);
  const seeded = data.seeded.map(key);
  for (const f of found) if (!seeded.includes(f)) out.push(`${f}: found, but not one of the faults put in on purpose`);
  for (const s of seeded) if (!found.includes(s)) out.push(`${s}: put in on purpose, but the checklist did not find it`);
  for (const d of data.decisions) {
    if (!data.types.includes(d.type)) out.push(`${d.id}: unknown kind of decision ${d.type}`);
    if (!data.forums.some((f) => f.id === d.forum)) out.push(`${d.id}: unknown forum ${d.forum}`);
  }
  for (const g of data.gates.filter((x) => x.evidence)) {
    const bad = evidenceProblem(g.evidence, readFile);
    if (bad) out.push(`${g.id}: ${bad}`);
  }
  return out;
}

export function pages(data = load()) {
  const found = findings(data);
  const forum = (id) => data.forums.find((f) => f.id === id).name;
  const forums = table(['Forum', 'Every', 'Chair', 'Decides', 'Written record'], data.forums.map((f) => [f.name, f.every, f.chair, (f.decides ?? []).join(', '), f.record]));
  const ownership = table(['Team', 'Owns', 'Does not own'], data.ownership.map((o) => [o.team, o.owns, o.not]));
  const gates = table(['Gate', 'Starts when', 'Passes when', 'Owner', 'Evidence'], data.gates.map((g) => [
    `${g.id} ${g.name}`, g.entry, g.exit, g.owner,
    g.evidence ? `[CI job](../../../${g.evidence.file})` : 'None',
  ]));
  const decisions = table(['Decision', 'Date', 'Forum', 'What was decided', 'Owner', 'Record'], data.decisions.map((d) => [
    d.id, d.date, forum(d.forum), d.decision, d.owner || 'None', d.record || 'None',
  ]));
  const checklist = table(['Rule', 'Check', 'Looked at', 'Failed'], RULES.map((r) => [
    r.id, r.text, r.of(data).length, found.filter((f) => f.rule === r.id).map((f) => f.item).join(', ') || 'None',
  ]));
  const unrecorded = found.filter((f) => f.rule === 'R5').length;
  const bare = found.filter((f) => f.rule === 'R7').length;
  const result = `**Result:** ${unrecorded} of ${data.decisions.length} decisions in the sample have no written record, and ${bare} of ${data.gates.length} gates have no evidence.`;
  return { [`${DIR}/README.md`]: { forums, ownership, gates, decisions, checklist, result } };
}

runCli(import.meta.url, { problems, pages });
