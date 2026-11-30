// The change readiness page (docs/program-management/change-readiness): scores an
// invented survey by team, checks the change plan around the lowest team and the
// 30-day adoption figures, and writes the tables.
//   node scripts/change-readiness.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/change-readiness';
export const load = () => readJson(`${DIR}/rollout.json`);

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// One row per team. A team with too few answers is given no scores at all, so
// that no figure on the page can be traced to a person.
export function scores(data) {
  return data.teams.map((team) => {
    if (team.responses.length < data.smallest_group) return { id: team.id, name: team.name, count: team.responses.length, areas: null, overall: null };
    let at = 0;
    const areas = data.areas.map((area) => {
      const from = at;
      at += area.questions.length;
      return { id: area.id, score: mean(team.responses.flatMap((r) => r.slice(from, at))) };
    });
    return { id: team.id, name: team.name, count: team.responses.length, areas, overall: mean(areas.map((a) => a.score)) };
  });
}

const near = (a, b) => Math.abs(a - b) < 1e-9;

// The lowest team and its two lowest areas, or why they cannot be named.
export function lowest(data) {
  const shown = scores(data).filter((t) => t.areas).sort((a, b) => a.overall - b.overall);
  if (!shown.length) return { problem: 'no team has enough answers to be scored' };
  const [team, next] = shown;
  if (next && near(team.overall, next.overall)) return { problem: `${team.name} and ${next.name} tie for lowest: choose by hand` };
  const areas = [...team.areas].sort((a, b) => a.score - b.score);
  if (areas[2] && near(areas[1].score, areas[2].score)) return { problem: `${team.name}: the second and third lowest areas tie: choose by hand` };
  return { team, areas: areas.slice(0, 2).map((a) => a.id) };
}

const percent = ([done, total]) => (100 * done) / total;

export function adoption(data) {
  return data.teams.map((team) => {
    const rates = team.weeks.map(percent);
    const last = rates.at(-1);
    // Shown rounded down, so a team under the line never reads as on it, and the
    // change is the difference of the two figures a reader sees.
    const shown = rates.map((r) => Math.floor(r + 1e-9));
    return { id: team.id, name: team.name, rates, shown, change: shown.at(-1) - shown[0], flagged: last < data.adoption_flag_below_percent, reopened: team.reopened_percent };
  });
}

export function problems(data = load()) {
  const out = [];
  const questions = data.areas.reduce((n, a) => n + a.questions.length, 0);
  for (const team of data.teams) {
    if (team.responses.some((r) => r.length !== questions || r.some((v) => !Number.isInteger(v) || v < 1 || v > 5))) out.push(`${team.id}: each response needs ${questions} answers from 1 to 5`);
    if (team.weeks.length !== 4 || team.weeks.some(([done, total]) => !(total > 0 && done >= 0 && done <= total))) out.push(`${team.id}: four weeks, each with tickets in the new workflow out of a total above 0`);
  }
  if (out.length) return out;
  if (!(data.survey_date < data.go_live && data.go_live < data.check_date)) out.push('dates: the survey comes before go-live and the check after it');
  const low = lowest(data);
  if (low.problem) out.push(low.problem);
  else {
    const planned = data.plan.map((p) => p.area).sort().join(', ');
    const wanted = [...low.areas].sort().join(', ');
    if (planned !== wanted) out.push(`plan: ${low.team.name} is lowest in ${wanted}, but the plan covers ${planned}`);
  }
  for (const p of data.plan) {
    if (!p.owner || !p.done_when) out.push(`plan ${p.area}: needs an owner and a way to tell it is done`);
    if (!(p.by > data.survey_date && p.by < data.go_live)) out.push(`plan ${p.area}: due between the survey and go-live`);
  }
  for (const s of data.stakeholders) {
    if (!data.messages.some((m) => m.to.includes(s.id) && m.date < data.go_live)) out.push(`${s.id}: hears nothing before go-live`);
  }
  for (const m of data.messages) {
    if (!m.owner) out.push(`message ${m.date}: needs an owner`);
    for (const id of m.to) if (!data.stakeholders.some((s) => s.id === id)) out.push(`message ${m.date}: unknown stakeholder ${id}`);
  }
  for (const team of data.teams) {
    if (!data.training.some((t) => t.team === team.id && t.date < data.go_live && t.owner)) out.push(`${team.id}: no training with an owner before go-live`);
  }
  for (const r of data.risks) if (!r.owner || !r.action) out.push(`risk "${r.risk}": needs an owner and an action`);
  for (const m of data.monitor) if (!m.owner || !(m.when > data.go_live)) out.push(`monitor "${m.what}": needs an owner and a date after go-live`);
  for (const c of data.concerns) {
    if (!data.stakeholders.some((s) => s.id === c.from)) out.push(`${c.id}: unknown stakeholder ${c.from}`);
    if (!c.owner) out.push(`${c.id}: needs an owner`);
    if (c.closed && !(c.answer && c.closed >= c.raised && c.closed <= data.check_date)) out.push(`${c.id}: closed, so it needs an answer and a date from the day raised to the check`);
    if (!c.closed && !(c.next > data.check_date)) out.push(`${c.id}: open, so it needs a next date after the check`);
  }
  return out;
}

const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? 'no team');

export function pages(data = load()) {
  const all = scores(data);
  const low = lowest(data);
  const area = (id) => data.areas.find((a) => a.id === id).name;
  const questions = table(['Area', 'Questions (1 no, 5 yes)'], data.areas.map((a) => [a.name, a.questions.join(' ')]));
  const readiness = table(['Team', 'Answers', ...data.areas.map((a) => a.name), 'Overall'], all.map((t) => [
    t.name, t.count,
    ...(t.areas ? [...t.areas.map((a) => a.score.toFixed(2)), t.overall.toFixed(2)] : [...data.areas.map(() => 'Not shown'), 'Not shown']),
  ]));
  const hidden = all.filter((t) => !t.areas).map((t) => t.name);
  const privacy = `A team with fewer than ${data.smallest_group} answers gets no scores, and no total across teams is given, since a total would let the missing figures be worked back. Not shown here: ${list(hidden)}.`;
  const focus = low.problem ? low.problem : `**Lowest team shown:** ${low.team.name}, ${low.team.overall.toFixed(2)} of 5. Its two lowest areas are ${list(low.areas.map(area))}.`;
  const interview = data.interview.map((q, i) => `${i + 1}. ${q}`).join('\n');
  const plan = table(['Area', 'Action', 'Owner', 'By', 'Done when'], data.plan.map((p) => [area(p.area), p.action, p.owner, p.by, p.done_when]));
  const who = (id) => data.stakeholders.find((s) => s.id === id).who;
  const team = (id) => data.teams.find((t) => t.id === id).name;
  const dates = `Survey ${data.survey_date}, go-live ${data.go_live}, thirty-day check ${data.check_date}.`;
  const stakeholders = table(['Stakeholder', 'Cares about'], data.stakeholders.map((s) => [s.who, s.cares_about]));
  const messages = table(['Date', 'To', 'Message', 'From'], data.messages.map((m) => [m.date, m.to.map(who).join(', '), m.message, m.owner]));
  const training = table(['Team', 'Date', 'Owner'], data.training.map((t) => [team(t.team), t.date, t.owner]));
  const risks = table(['Risk', 'Owner', 'Action'], data.risks.map((r) => [r.risk, r.owner, r.action]));
  const monitor = table(['What is checked', 'When', 'Owner'], data.monitor.map((m) => [m.what, m.when, m.owner]));
  const concerns = table(['ID', 'From', 'Raised', 'Concern', 'Owner', 'Closed', 'Answer or next date'], data.concerns.map((c) => [
    c.id, who(c.from), c.raised, c.concern, c.owner, c.closed ?? 'Open', c.closed ? c.answer : `Next: ${c.next}`,
  ]));
  const closed = data.concerns.filter((c) => c.closed).length;
  const concernResult = `**Concerns:** ${closed} of ${data.concerns.length} closed by the check.`;
  const used = adoption(data);
  const usage = table(['Team', 'Week 1', 'Week 2', 'Week 3', 'Week 4', 'Change (points)', 'Reopened before', 'Reopened in week 4', 'Flag'], used.map((t) => [
    t.name, ...t.shown.map((r) => `${r}%`), `${t.change >= 0 ? '+' : ''}${t.change}`, `${t.reopened.before}%`, `${t.reopened.after}%`, t.flagged ? 'Not adopting' : 'None',
  ]));
  const flagged = used.filter((t) => t.flagged).map((t) => t.name);
  const usageResult = `**Thirty-day check:** below ${data.adoption_flag_below_percent}% in week 4: ${list(flagged)}.`;
  return { [`${DIR}/README.md`]: { questions, readiness, privacy, focus, interview, plan, dates, stakeholders, messages, training, risks, monitor, concerns, concernResult, usage, usageResult } };
}

runCli(import.meta.url, { problems, pages });
