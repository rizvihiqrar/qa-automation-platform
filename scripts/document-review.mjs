// The document review page (docs/program-management/document-review): a checklist for a
// set of documents that must agree (a specification, a guide, an installation sheet),
// and a script that applies the parts of it a machine can. The set is invented and has
// six planted mistakes; the page says how many the script finds.
//   node scripts/document-review.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/document-review';
export const load = () => readJson(`${DIR}/document-set.json`);

// The register entry that is current for a document: its last one.
const current = (data, id) => data.register.filter((r) => r.doc === id).at(-1);

// The first document that states a figure owns it; the others must agree with it.
export function figureFindings(data) {
  const owner = new Map();
  const found = [];
  for (const doc of data.documents) {
    for (const f of doc.figures) {
      const first = owner.get(f.key);
      if (!first) {
        owner.set(f.key, { doc: doc.id, ...f });
        continue;
      }
      if (f.unit !== first.unit) {
        found.push({ kind: 'figure-unit', ref: `${doc.id}:${f.key}`, text: `${doc.id}: ${f.label.toLowerCase()} is given in ${f.unit}, but ${first.doc} gives it in ${first.unit}` });
      } else if (f.value !== first.value) {
        found.push({ kind: 'figure-value', ref: `${doc.id}:${f.key}`, text: `${doc.id}: ${f.label.toLowerCase()} is ${f.value} ${f.unit}, but ${first.doc} says ${first.value} ${first.unit}` });
      }
    }
  }
  return found;
}

export function referenceFindings(data) {
  const found = [];
  for (const doc of data.documents) {
    for (const r of doc.refs) {
      const target = data.documents.find((d) => d.id === r.to);
      const ref = `${doc.id}:${r.from}>${r.to} ${r.section}`;
      if (!target || !target.sections.includes(r.section)) {
        found.push({ kind: 'missing-target', ref, text: `${doc.id} section ${r.from} points to ${r.to} section ${r.section}, which does not exist` });
      } else if (r.revision !== target.revision) {
        found.push({ kind: 'stale-ref', ref, text: `${doc.id} section ${r.from} cites ${r.to} revision ${r.revision}, but ${r.to} is now at revision ${target.revision}` });
      }
    }
  }
  return found;
}

export function revisionFindings(data) {
  const found = [];
  for (const doc of data.documents) {
    const entry = current(data, doc.id);
    if (!entry || entry.revision !== doc.revision || entry.date !== doc.date) {
      const said = entry ? `revision ${entry.revision} of ${entry.date}` : 'nothing';
      found.push({ kind: 'register', ref: doc.id, text: `${doc.id} says revision ${doc.revision} of ${doc.date}, but the register says ${said}` });
    }
  }
  for (const r of data.register) {
    if (r.date > data.issue_date) found.push({ kind: 'late-date', ref: `${r.doc} ${r.revision}`, text: `${r.doc} revision ${r.revision} is dated ${r.date}, after the pack was issued on ${data.issue_date}` });
  }
  for (const id of new Set(data.register.map((r) => r.doc))) {
    const own = data.register.filter((r) => r.doc === id);
    for (let i = 1; i < own.length; i++) {
      if (own[i].date < own[i - 1].date) found.push({ kind: 'out-of-order', ref: `${id} ${own[i].revision}`, text: `${id} revision ${own[i].revision} is dated before revision ${own[i - 1].revision}` });
    }
  }
  return found;
}

export const review = (data) => [...figureFindings(data), ...referenceFindings(data), ...revisionFindings(data)];
const key = (f) => `${f.kind} ${f.ref}`;

export function problems(data = load()) {
  const out = [];
  const ids = data.documents.map((d) => d.id);
  if (new Set(ids).size !== ids.length) out.push('documents: two share an id');
  for (const r of data.register) if (!ids.includes(r.doc)) out.push(`register: ${r.doc} is not a document in the set`);
  for (const d of data.documents) {
    if (new Set(d.sections).size !== d.sections.length) out.push(`${d.id}: two sections share a number`);
    for (const r of d.refs) if (!d.sections.includes(r.from)) out.push(`${d.id}: a reference starts in section ${r.from}, which it does not have`);
    const keys = d.figures.map((f) => f.key);
    if (new Set(keys).size !== keys.length) out.push(`${d.id}: states a figure twice`);
  }
  if (out.length) return out;
  const found = review(data).map(key);
  const planted = data.seeded.map(key);
  for (const f of planted) if (!found.includes(f)) out.push(`seeded: the review missed ${f}`);
  for (const f of found) if (!planted.includes(f)) out.push(`seeded: the review raised ${f}, which was not planted`);
  return out;
}

const KINDS = {
  'figure-value': 'A figure differs between documents',
  'figure-unit': 'A figure is in a different unit',
  'missing-target': 'A reference points at nothing',
  'stale-ref': 'A reference cites an old revision',
  register: 'A document and the register disagree',
  'late-date': 'A revision is dated after the issue',
  'out-of-order': 'Revision dates go backwards',
};

export function pages(data = load()) {
  const found = review(data);
  const planted = data.seeded.length;
  const caught = data.seeded.filter((s) => found.some((f) => key(f) === key(s))).length;
  const summary = table(['', ''], [
    ['Documents in the set', data.documents.length],
    ['Figures compared', data.documents.reduce((n, d) => n + d.figures.length, 0)],
    ['Cross-references followed', data.documents.reduce((n, d) => n + d.refs.length, 0)],
    ['Mistakes planted in the set', planted],
    ['Caught by the script', `${caught} of ${planted}`],
    ['Raised that were not planted', found.filter((f) => !data.seeded.some((s) => key(s) === key(f))).length],
  ]);
  const register = table(['Document', 'Revision', 'Date'], data.register.map((r) => [r.doc, r.revision, r.date]));
  const documents = table(['ID', 'Title', 'Revision', 'Date', 'Sections'], data.documents.map((d) => [d.id, d.title, d.revision, d.date, d.sections.join(', ')]));
  const keys = [...new Set(data.documents.flatMap((d) => d.figures.map((f) => f.key)))];
  const label = (k) => data.documents.flatMap((d) => d.figures).find((f) => f.key === k).label;
  const figures = table(['Figure', ...data.documents.map((d) => d.id)], keys.map((k) => [
    label(k), ...data.documents.map((d) => { const f = d.figures.find((x) => x.key === k); return f ? `${f.value} ${f.unit}` : '–'; }),
  ]));
  const refs = table(['From', 'Section', 'Points to', 'Cites revision'], data.documents.flatMap((d) => d.refs.map((r) => [d.id, r.from, `${r.to} section ${r.section}`, r.revision])));
  const findings = table(['#', 'Finding', 'What the script saw'], found.map((f, i) => [i + 1, KINDS[f.kind], f.text]));
  return { [`${DIR}/README.md`]: { summary, register, documents, figures, refs, findings } };
}

runCli(import.meta.url, { problems, pages });
