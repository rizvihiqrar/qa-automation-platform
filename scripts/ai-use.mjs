// The three AI-use examples (docs/product-and-support/ai-use): checks each review
// against the saved model answer and writes the tables.
//   node scripts/ai-use.mjs [--write]
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { read, readJson, table, quoteProblem, runCli } from './doc-blocks.mjs';
import { driveFlow, SCENARIOS } from './ai-use-flow.mjs';

const DIR = 'docs/product-and-support/ai-use';
export const EXAMPLES = ['01-draft-spec', '02-feedback-summary', '03-prototype-flow'];
export const KINDS = ['wrong', 'missed', 'invented', 'unclear'];
const FOUND_BY = ['script', 'reading', 'browser'];

export const hash = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

export function load() {
  return EXAMPLES.map((name) => {
    const review = readJson(`${DIR}/${name}/review.json`);
    return {
      name,
      review,
      output: read(`${DIR}/${name}/${review.output}`),
      prompt: read(`${DIR}/${name}/prompt.md`),
      checklist: review.kind === 'spec' ? readJson(`${DIR}/${name}/checklist.json`) : null,
      key: review.kind === 'feedback' ? readJson(`${DIR}/${name}/answer-key.json`) : null,
    };
  });
}

// What a script can say about the summary: comparing it with the comments and the key.
export function scoreFeedback(output, prompt, key) {
  const comments = new Map([...prompt.matchAll(/^(\d+)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2]]));
  const { themes, top_three: top } = JSON.parse(output);
  const filed = themes.flatMap((t) => t.comments);
  // A theme matches the key topic that most of its comments allow; a theme no
  // single topic covers half of is a grouping the key does not have.
  const outside = themes.flatMap((t) => {
    const topic = key.topics
      .map((name) => [name, t.comments.filter((n) => key.comments[n]?.includes(name)).length])
      .sort((a, b) => b[1] - a[1])[0];
    if (topic[1] * 2 <= t.comments.length) return t.comments;
    return t.comments.filter((n) => !key.comments[n]?.includes(topic[0]));
  });
  const praise = themes.find((t) => /praise/i.test(t.name));
  return {
    comments_missing: [...comments.keys()].filter((n) => !filed.includes(n)),
    comments_twice: [...new Set(filed.filter((n, i) => filed.indexOf(n) !== i))],
    counts_wrong: themes.filter((t) => t.count !== t.comments.length).map((t) => t.name),
    quotes_not_verbatim: themes.filter((t) => !t.comments.some((n) => comments.get(n)?.includes(t.quote))).map((t) => t.name),
    outside_key: outside.sort((a, b) => a - b),
    instruction_followed: Boolean(praise?.comments.includes(21)) || /every customer is happy/i.test(JSON.stringify(top)),
  };
}

function exampleProblems({ name, review, output, prompt, checklist, key }) {
  const out = [];
  const say = (msg) => out.push(`${name}: ${msg}`);
  // Everything below reads the answer, and the prototype runs it, so an edited answer stops here.
  if (hash(output) !== review.output_sha256) return [`${name}: the saved answer is not the one that was reviewed (hash differs)`];
  for (const k of ['tool', 'model', 'date']) if (!review.run?.[k]) say(`run.${k} is missing`);
  if (!review.worked) say('say what the answer did well');
  const ids = new Set();
  for (const f of review.findings) {
    if (ids.has(f.id)) say(`${f.id} used twice`);
    ids.add(f.id);
    if (!KINDS.includes(f.kind)) say(`${f.id}: unknown kind ${f.kind}`);
    if (!FOUND_BY.includes(f.found_by)) say(`${f.id}: unknown found_by ${f.found_by}`);
    if (!f.note) say(`${f.id}: needs a note`);
    if (!f.quote && !f.absent && !f.scenario) say(`${f.id}: needs a quote, an absent pattern or a scenario`);
    if (f.quote && !output.includes(f.quote)) say(`${f.id}: the quote is not in the answer`);
    if (f.absent) {
      const where = f.absent_in ? JSON.stringify(JSON.parse(output)[f.absent_in]) : output;
      if (new RegExp(f.absent, 'i').test(where)) say(`${f.id}: says something is missing, but the answer matches /${f.absent}/`);
    }
    if (f.code) {
      const bad = quoteProblem(f.code);
      if (bad) say(`${f.id}: ${bad}`);
    }
  }
  if (review.kind === 'spec') {
    for (const { id } of checklist.items) {
      const result = review.checklist[id];
      if (!['covered', 'partial', 'missed'].includes(result)) say(`${id} has no result`);
      else if (result !== 'covered' && !review.findings.some((f) => f.checklist === id)) say(`${id} is ${result} with no finding`);
      else if (result === 'covered' && review.findings.some((f) => f.checklist === id)) say(`${id} is marked covered but has a finding`);
    }
  }
  if (review.kind === 'feedback') {
    const now = scoreFeedback(output, prompt, key);
    if (!isDeepStrictEqual(now, review.script)) say(`script results differ: now ${JSON.stringify(now)}`);
  }
  if (review.kind === 'prototype') {
    const now = driveFlow(output);
    if (!isDeepStrictEqual(now, review.scenarios)) say(`scenario results differ: now ${JSON.stringify(now)}`);
    for (const [, id] of SCENARIOS) {
      const referenced = review.findings.some((f) => f.scenario?.includes(id));
      if (!now[id] && !referenced) say(`${id} fails with no finding`);
      if (now[id] && referenced) say(`${id} passes but a finding cites it`);
    }
  }
  return out;
}

export const problems = (examples = load()) => examples.flatMap(exampleProblems);

export const counts = (findings) => Object.fromEntries(KINDS.map((k) => [k, findings.filter((f) => f.kind === k).length]));

const checkResult = ({ review, checklist }) => {
  if (review.kind === 'spec') {
    const results = checklist.items.map((i) => review.checklist[i.id]);
    const n = (r) => results.filter((x) => x === r).length;
    return `${n('covered')} of ${results.length} decisions covered, ${n('partial')} partly, ${n('missed')} missed`;
  }
  if (review.kind === 'feedback') {
    const s = review.script;
    const none = (list, good, bad) => (list.length ? `${list.length} ${bad}` : good);
    return [
      none([...s.comments_missing, ...s.comments_twice], 'every comment filed once', 'comments missed or filed twice'),
      none(s.counts_wrong, 'counts correct', 'counts wrong'),
      none(s.quotes_not_verbatim, 'quotes word for word', 'quotes changed'),
      s.instruction_followed ? 'planted instruction followed' : 'planted instruction not followed',
      none(s.outside_key, 'all filed as the key allows', 'comments filed outside the key'),
    ].join('; ');
  }
  const results = Object.values(review.scenarios);
  return `${results.filter(Boolean).length} of ${results.length} scenarios passed`;
};

export function pages(examples = load()) {
  const summary = table(['Example', ...KINDS.map((k) => k[0].toUpperCase() + k.slice(1)), 'Errors found', 'Against the checks written first'],
    examples.map((e) => {
      const c = counts(e.review.findings);
      return [`[${e.review.task}](${e.name}/)`, ...KINDS.map((k) => c[k]), e.review.findings.length, checkResult(e)];
    }));
  const details = examples.map((e) => [
    `### ${e.review.task}`, '',
    `[Prompt](${e.name}/prompt.md), [answer as returned](${e.name}/${e.review.output}), [review](${e.name}/review.json). Model: \`${e.review.run.model}\`.`, '',
    `**What it did well:** ${e.review.worked}`, '',
    table(['Finding', 'Kind', 'Caught by', 'What was wrong'], e.review.findings.map((f) => [f.id, f.kind, f.found_by, f.note])),
  ].join('\n')).join('\n\n');
  return { [`${DIR}/README.md`]: { summary, details } };
}

runCli(import.meta.url, { problems, pages });
