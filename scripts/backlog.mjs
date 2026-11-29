// The qa-practice-api backlog (docs/product-and-support/backlog): checks
// backlog.json against the repo and writes the tables on the two pages.
//   node scripts/backlog.mjs [--write]
import { readJson, table, quoteProblem, testProblem, runCli, read } from './doc-blocks.mjs';

const DIR = 'docs/product-and-support/backlog';
export const load = () => readJson(`${DIR}/backlog.json`);

export const score = (s) => (s.value + s.risk) / s.effort;

// Open stories by score, highest first; a tie goes to the lower id.
export const priority = (data) => data.stories.filter((s) => s.status === 'open')
  .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));

export function problems(data = load(), readFile = read) {
  const out = [];
  const ids = new Set();
  const merged = new Map(data.review.merged.map((m) => [m.pr, m]));
  for (const s of data.stories) {
    const say = (msg) => out.push(`${s.id}: ${msg}`);
    if (ids.has(s.id)) say('id used twice');
    ids.add(s.id);
    if (!/^As (a|an|the) .+, I want .+, so that .+\.$/.test(s.story)) say('story is not written as "As a ..., I want ..., so that ..."');
    if (!['done', 'open', 'blocked'].includes(s.status)) say(`unknown status ${s.status}`);
    if (s.rewrite && (!s.rewrite.first_draft || !s.rewrite.reason)) say('a rewrite needs the first draft and the reason');
    for (const c of s.criteria) {
      const bad = c.test && testProblem(c.test, readFile);
      if (bad) say(bad);
    }
    if (s.status === 'done') {
      if (!merged.has(s.pr)) say(`done, but #${s.pr} is not in the review's merged list`);
      if (!s.criteria.length || s.criteria.some((c) => !c.test || c.test.expected_to_fail)) say('done, so every criterion needs a passing test');
      continue;
    }
    const bad = quoteProblem(s.source, readFile);
    if (bad) say(bad);
    if (s.criteria.some((c) => c.test && !c.test.expected_to_fail)) say('not done, yet a criterion cites a passing test');
    for (const k of ['value', 'risk', 'effort']) if (![1, 2, 3].includes(s[k])) say(`${k} must be 1, 2 or 3`);
    if (s.status === 'open' && !s.criteria.length) say('open, so it needs acceptance criteria');
    // A story waiting on a decision gets no criteria: writing them would answer the question.
    if (s.status === 'blocked' && (!s.blocked_by || s.criteria.length)) say('blocked: name the decision, and write no criteria yet');
  }
  const { from, to, carried, learned } = data.review;
  for (const m of data.review.merged) if (m.date < from || m.date > to) out.push(`review: #${m.pr} is dated outside ${from} to ${to}`);
  for (const c of carried) {
    for (const pr of [c.planned_with, c.shipped_in]) if (!merged.has(pr)) out.push(`review: carried item "${c.item}" names #${pr}, which is not in the merged list`);
    if (merged.get(c.shipped_in)?.date <= merged.get(c.planned_with)?.date) out.push(`review: "${c.item}" shipped no later than the work it was carried from`);
  }
  for (const l of learned) {
    const bad = quoteProblem(l.source, readFile);
    if (bad) out.push(`review: ${bad}`);
  }
  return out;
}

const repoLink = (file) => `../../../${file}`;
const pr = (n) => `[#${n}](https://github.com/rizvihiqrar/qa-automation-platform/pull/${n})`;

export function pages(data = load()) {
  const by = (status) => data.stories.filter((s) => s.status === status);
  const criteria = data.stories.flatMap((s) => s.criteria);
  const rewritten = data.stories.filter((s) => s.rewrite);
  const ordered = priority(data);

  const summary = table(['', ''], [
    ['Stories', data.stories.length],
    ['Done, every criterion with a passing test', by('done').length],
    ['Open, in priority order', by('open').length],
    ['Blocked on a product decision', by('blocked').length],
    ['Acceptance criteria', criteria.length],
    ['Stories rewritten after review', rewritten.length],
  ]);

  const order = table(['Order', 'Story', 'Value', 'Risk', 'Effort', 'Score'],
    ordered.map((s, i) => [i + 1, `[${s.id}](#${s.id.toLowerCase()}) ${s.title}`, s.value, s.risk, s.effort, score(s).toFixed(1)]));

  const criterion = (c) => {
    if (!c.test) return `- ${c.text}`;
    const label = c.test.expected_to_fail ? 'pinned as a gap by' : 'tested by';
    return `- ${c.text} (${label} [${c.test.file.split('/').pop()}](${repoLink(c.test.file)}))`;
  };
  const story = (s) => [
    `### ${s.id}`, '',
    `**${s.title}** (${s.status}${s.pr ? `, ${pr(s.pr)}` : ''})`, '',
    s.story, '',
    ...s.criteria.map(criterion),
    ...(s.blocked_by ? [`Waiting on: ${s.blocked_by}`] : []),
    ...(s.source ? ['', `Source: [${s.source.file.split('/').pop()}](${repoLink(s.source.file)})`] : []),
  ].join('\n');
  const stories = [...by('done'), ...ordered, ...by('blocked')].map(story).join('\n\n');

  const rewrites = table(['Story', 'First draft', 'Why it was rewritten'],
    rewritten.map((s) => [s.id, s.rewrite.first_draft, s.rewrite.reason]));

  const { merged, carried, learned } = data.review;
  const planned = merged.filter((m) => m.planned);
  const delivered = [
    `${merged.length} pull requests changed the service (dependency updates not counted): ${planned.length} were planned and ${merged.length - planned.length} were pulled in during the window.`,
    '',
    table(['Date', 'Pull request', 'What shipped', 'Planned'], merged.map((m) => [m.date, pr(m.pr), m.what, m.planned ? 'yes' : 'no'])),
  ].join('\n');
  const carry = table(['Item', 'Planned with', 'Shipped in'], carried.map((c) => [c.item, pr(c.planned_with), pr(c.shipped_in)]));
  const lessons = learned.map((l) => `- ${l.what} ([source](${repoLink(l.source.file)}))`).join('\n');
  const next = ordered.slice(0, 3).map((s, i) => `${i + 1}. [${s.id}](README.md#${s.id.toLowerCase()}) ${s.title}`).join('\n');

  return {
    [`${DIR}/README.md`]: { summary, order, rewrites, stories },
    [`${DIR}/sprint-review.md`]: { delivered, carried: carry, learned: lessons, next },
  };
}

runCli(import.meta.url, { problems, pages });
