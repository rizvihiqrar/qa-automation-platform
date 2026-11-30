// The sprint metrics page (docs/program-management/scrum-metrics): works out
// velocity, predictability and cycle time for two invented sprints and writes the
// tables.
//   node scripts/scrum-metrics.mjs [--write]
import { readJson, table, runCli } from './doc-blocks.mjs';

const DIR = 'docs/program-management/scrum-metrics';
export const load = () => readJson(`${DIR}/sprints.json`);

export const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function metrics(data, sprint) {
  const item = (id) => data.items.find((i) => i.id === id);
  const finished = (i) => Boolean(i.done) && i.done >= sprint.start && i.done <= sprint.end;
  const planned = sprint.planned.map(item);
  const all = [...planned, ...sprint.added.map(item)];
  const points = (list) => list.reduce((sum, i) => sum + i.points, 0);
  const done = all.filter(finished);
  return {
    planned: points(planned),
    plannedDone: points(planned.filter(finished)),
    addedDone: points(done) - points(planned.filter(finished)),
    velocity: points(done),
    predictability: Math.round((100 * points(planned.filter(finished))) / points(planned)),
    cycle: median(done.map((i) => days(i.started, i.done))),
    carried: all.filter((i) => !finished(i)).map((i) => i.id),
  };
}

// How many more sprints the remaining points need at the best and worst velocity seen.
export function forecast(data) {
  const seen = data.sprints.map((s) => metrics(data, s).velocity);
  const at = (velocity) => (velocity > 0 ? Math.ceil(data.remaining_points / velocity) : null);
  return [at(Math.max(...seen)), at(Math.min(...seen))];
}

export function outlook(data) {
  const [best, worst] = forecast(data);
  const lead = `**Forecast:** ${data.remaining_points} points remain.`;
  if (best === null) return `${lead} No sprint finished any work, so no forecast can be made.`;
  if (worst === null) return `${lead} At best that is ${best} more sprints; a sprint finished nothing, so there is no upper figure.`;
  return `${lead} At the velocities seen, that is ${best === worst ? best : `${best} to ${worst}`} more sprints.`;
}

export function problems(data = load()) {
  const out = [];
  const ids = data.items.map((i) => i.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`${id}: used twice`);
  for (const i of data.items) {
    if (!Number.isInteger(i.points) || i.points <= 0) out.push(`${i.id}: points must be a whole number above 0`);
    if (i.done && !(i.started && i.started <= i.done)) out.push(`${i.id}: done, so it needs a start on or before that day`);
  }
  for (const s of data.sprints) {
    const mine = [...s.planned, ...s.added];
    for (const id of mine) if (!ids.includes(id)) out.push(`${s.id}: no item ${id}`);
    if (new Set(mine).size !== mine.length) out.push(`${s.id}: an item is listed twice`);
    if (!s.planned.length) out.push(`${s.id}: nothing planned`);
    if (!(s.start < s.end)) out.push(`${s.id}: must end after it starts`);
  }
  if (out.length) return out;
  data.sprints.forEach((s, n) => {
    if (n && !(s.start > data.sprints[n - 1].end)) out.push(`${s.id}: starts before the sprint before it ends`);
    const next = data.sprints[n + 1];
    for (const id of metrics(data, s).carried) {
      if (next && !next.planned.includes(id)) out.push(`${id}: not finished in ${s.id} and not planned into ${next.id}`);
    }
  });
  for (const i of data.items) {
    const mine = data.sprints.filter((s) => [...s.planned, ...s.added].includes(i.id));
    if (!mine.length) out.push(`${i.id}: in no sprint`);
    for (const s of mine.filter((x) => i.done && x.start > i.done)) out.push(`${i.id}: listed in ${s.id}, which starts after it was finished`);
    if (i.done && !mine.some((s) => i.done >= s.start && i.done <= s.end)) out.push(`${i.id}: finished outside the sprints that held it`);
  }
  return out;
}

export function pages(data = load()) {
  const rows = data.sprints.map((s) => ({ s, m: metrics(data, s) }));
  const summary = table(['Sprint', 'Planned points', 'Planned and done', 'Added and done', 'Velocity', 'Predictability', 'Median cycle time (days)', 'Not finished'],
    rows.map(({ s, m }) => [`${s.id} (${s.start} to ${s.end})`, m.planned, m.plannedDone, m.addedDone, m.velocity, `${m.predictability}%`, m.cycle ?? 'None', m.carried.join(', ') || 'None']));
  const items = table(['Item', 'Work', 'Points', 'Sprints', 'Started', 'Done', 'Cycle time (days)'], data.items.map((i) => [
    i.id, i.title, i.points,
    data.sprints.filter((s) => [...s.planned, ...s.added].includes(i.id)).map((s) => (s.added.includes(i.id) ? `${s.id} (added)` : s.id)).join(', '),
    i.started ?? 'Not yet', i.done ?? 'Not yet', i.done ? days(i.started, i.done) : '',
  ]));
  return { [`${DIR}/README.md`]: { summary, items, outlook: outlook(data) } };
}

runCli(import.meta.url, { problems, pages });
