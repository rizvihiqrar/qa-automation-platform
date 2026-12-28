// The static pages: one self-contained HTML file per tracker and an index. No network, no libraries: inline CSS and a
// small inline script that only adds filter buttons. Every value placed in the page goes through esc().
import { blockingText, type CloseResult } from './close.ts';
import { FLAG_AT, type HealthResult } from './health.ts';
import type { OnboardingResult } from './onboarding.ts';
import { esc, plural, type Finding } from './validate.ts';

export const PAGE_FILES = { index: 'index.html', onboarding: 'onboarding.html', close: 'close.html', health: 'health.html' } as const;

const CSS = `:root{--bg:#f7f8fa;--fg:#1b1f27;--muted:#4a5160;--card:#fff;--line:#c4c9d4;--accent:#1d4ed8;--bad:#9b1c1c;--badbg:#fdecec;--ok:#14633a;--okbg:#e6f4ea;--warn:#7a4b00;--warnbg:#fff3d6;--focus:#1d4ed8}
@media (prefers-color-scheme:dark){:root{--bg:#121316;--fg:#ececf1;--muted:#b4b7c4;--card:#1d1f26;--line:#3b3e4a;--accent:#8ab4f8;--bad:#f2b8b5;--badbg:#3a1f1f;--ok:#7fd99a;--okbg:#17301f;--warn:#f5d58a;--warnbg:#3a2f12;--focus:#8ab4f8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,Segoe UI,Helvetica,Arial,sans-serif}
main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:1.7rem;margin:.4em 0 .1em}h2{font-size:1.25rem;margin:1.6em 0 .5em}h3{font-size:1.05rem;margin:1em 0 .3em}
.sub{color:var(--muted);margin:0 0 .8em}nav{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
a{color:var(--accent)}nav a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;padding:8px 14px;border:2px solid var(--accent);border-radius:8px;text-decoration:none;font-weight:600}nav a[aria-current=page]{background:var(--accent);color:var(--bg)}
a:focus-visible,button:focus-visible,summary:focus-visible,.scroll:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.status{padding:10px 14px;border-radius:8px;border:2px solid var(--line);background:var(--card);font-weight:600}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:12px 0}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px}.card b{display:block;font-size:1.6rem}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:8px;background:var(--card)}table{border-collapse:collapse;width:100%;min-width:560px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{background:var(--bg)}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;border:1px solid currentColor;font-weight:600;white-space:nowrap}.tag.bad{color:var(--bad);background:var(--badbg)}.tag.ok{color:var(--ok);background:var(--okbg)}.tag.warn{color:var(--warn);background:var(--warnbg)}.tag.plain{color:var(--muted)}
.bar{display:inline-block;width:120px;height:10px;border:1px solid var(--line);border-radius:5px;vertical-align:middle;margin-right:8px;overflow:hidden}.bar span{display:block;height:100%;background:var(--accent)}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.filters button{min-height:44px;min-width:44px;padding:8px 14px;border:2px solid var(--accent);border-radius:8px;background:transparent;color:var(--fg);font:inherit;font-weight:600;cursor:pointer}.filters button[aria-pressed=true]{background:var(--accent);color:var(--bg)}
details{margin:8px 0}summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600}
ol.chain li{margin:.4em 0}.banner{padding:12px 14px;border-radius:8px;border:2px solid currentColor;font-weight:700}.banner.bad{color:var(--bad);background:var(--badbg)}.banner.ok{color:var(--ok);background:var(--okbg)}
.card h2 a{display:inline-flex;align-items:center;min-height:44px}
footer{margin:2em 0 1em;color:var(--muted);font-size:.9rem}`;

const SCRIPT = `(function(){var g=document.getElementById('filters');if(!g)return;var rows=[].slice.call(document.querySelectorAll('[data-tags]'));var s=document.getElementById('status');var base=s.textContent;var btns=[].slice.call(g.querySelectorAll('button'));
function show(f,b){var n=0;rows.forEach(function(r){var ok=f==='all'||(' '+r.getAttribute('data-tags')+' ').indexOf(' '+f+' ')>=0;r.hidden=!ok;if(ok)n++});btns.forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false')});s.textContent=f==='all'?base:'Showing '+n+' of '+rows.length+' rows: '+b.textContent+'.'}
btns.forEach(function(b){b.addEventListener('click',function(){show(b.getAttribute('data-filter'),b)})})})();`;

export interface Nav {
  href: string;
  label: string;
}

const NAV_LABELS: Record<string, string> = { index: 'Overview', onboarding: 'Onboarding Tracker', close: 'Month-End Close', health: 'Process Health Check' };

export function navFor(pages: readonly (keyof typeof PAGE_FILES)[]): Nav[] {
  return pages.map((p) => ({ href: PAGE_FILES[p], label: NAV_LABELS[p] as string }));
}

function shell(opts: { title: string; sub: string; status: string; nav: Nav[]; current: string; body: string; filters?: Array<{ key: string; label: string }> }): string {
  const nav = opts.nav.length === 0 ? '' : `<nav aria-label="Pages">${opts.nav.map((n) => `<a href="${esc(n.href)}"${n.href === opts.current ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('')}</nav>`;
  const filters = opts.filters ? `<div class="filters" id="filters" role="group" aria-label="Filter rows">${opts.filters.map((f, i) => `<button type="button" data-filter="${esc(f.key)}" aria-pressed="${i === 0 ? 'true' : 'false'}">${esc(f.label)}</button>`).join('')}</div>` : '';
  return [
    '<!DOCTYPE html>', '<html lang="en">', '<head>', '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', `<title>${esc(opts.title)}</title>`, `<style>${CSS}</style>`, '</head>', '<body>', '<main>',
    `<h1>${esc(opts.title)}</h1>`, `<p class="sub">${esc(opts.sub)}</p>`, nav, `<p class="status" id="status" role="status">${esc(opts.status)}</p>`, filters, opts.body,
    '<footer>Made-up data. Generated by enablement-trackers. This page loads nothing from the network.</footer>', '</main>', opts.filters ? `<script>${SCRIPT}</script>` : '', '</body>', '</html>', '',
  ].filter((l) => l !== '').join('\n') + '\n';
}

const tag = (kind: 'bad' | 'ok' | 'warn' | 'plain', text: string): string => `<span class="tag ${kind}">${esc(text)}</span>`;
const table = (label: string, head: string[], rows: string[][], attrs: string[] = []): string =>
  `<div class="scroll" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>\n${rows.map((r, i) => `<tr${attrs[i] ?? ''}>${r.map((c, k) => (k === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('\n')}\n</tbody></table></div>`;
const cards = (items: Array<[string, string]>): string => `<div class="cards">${items.map(([n, l]) => `<div class="card"><b>${esc(n)}</b>${esc(l)}</div>`).join('')}</div>`;

function findingsSection(findings: readonly Finding[]): string {
  if (findings.length === 0) return `<h2>Findings</h2><p>${tag('ok', 'Clean')} No problems found.</p>`;
  return `<h2>Findings</h2>${table('Findings', ['Rule', 'Where', 'What Is Wrong'], findings.map((f) => [esc(f.rule), esc(f.key), esc(f.message)]))}`;
}

export function onboardingPage(r: OnboardingResult, nav: Nav[]): string {
  const withGaps = r.progress.filter((p) => p.gaps.length > 0).length;
  const avg = r.progress.length === 0 ? 0 : Math.round(r.progress.reduce((n, p) => n + p.percent, 0) / r.progress.length);
  const status = `${plural(r.data.people.length, 'person', 'people')}, ${avg}% of path steps done on average, ${plural(withGaps, 'person', 'people')} below a skill target, ${plural(r.findings.length, 'finding')}.`;
  const people = r.progress.map((p) => [
    `${esc(p.person.name)} <small>(${esc(p.person.id)})</small>`, esc(p.role.name),
    `<span class="bar" aria-hidden="true"><span style="width:${p.percent}%"></span></span>${p.done} of ${p.total} steps done (${p.percent}%)${p.doing > 0 ? `, ${p.doing} in progress` : ''}`,
    p.gaps.length === 0 ? tag('ok', 'No Gaps') : p.gaps.map((g) => tag('bad', `Gap: ${g.skill} ${g.level} of ${g.target}${g.rated ? '' : ' (not rated)'}`)).join(' '),
  ]);
  const tags = r.progress.map((p) => ` data-tags="${p.gaps.length > 0 ? 'gaps' : 'clear'}"`);
  const skills = r.data.skills;
  const matrix = r.progress.map((p) => [
    `${esc(p.person.name)} <small>(${esc(p.role.id)})</small>`,
    ...skills.map((s) => {
      const target = p.role.targets.get(s.id);
      const level = p.person.skills.get(s.id);
      if (target === undefined) return level === undefined ? tag('plain', 'Not Needed') : `${level} ${tag('plain', 'Not Needed')}`;
      return `${level ?? 0} of ${target} ${(level ?? 0) < target ? tag('bad', 'Gap') : tag('ok', 'Meets Target')}`;
    }),
  ]);
  const plan = r.data.roles.map((role) => [esc(role.name), ...r.checkinPlan.filter((c) => c.role === role.id).map((c) => (c.planned ? tag('ok', 'Planned') : tag('bad', 'Missing')))]);
  const days = [...new Set(r.checkinPlan.map((c) => c.day))];
  const paths = r.data.roles.map((role) => `<details><summary>${esc(role.name)} Path (${plural(role.steps.length, 'step')})</summary>${table(`${role.name} path`, ['Step', 'Title', 'Owner', 'Due Day'], role.steps.map((s) => [esc(s.id), esc(s.title), s.owner === '' ? tag('bad', 'No Owner') : esc(s.owner), String(s.dueDay)]))}</details>`).join('\n');
  const body = [
    cards([[String(r.data.people.length), 'People'], [`${avg}%`, 'Average Steps Done'], [String(withGaps), 'People With Gaps'], [String(r.findings.length), 'Findings']]),
    '<h2>Progress Per Person</h2>', table('Progress per person', ['Person', 'Role', 'Path Progress', 'Skill Gaps'], people, tags),
    '<h2>Skills Matrix</h2><p class="sub">Each cell is the current level and the target for the role. Levels run from 0 (new) to 3 (can teach it).</p>', table('Skills matrix', ['Person', ...skills.map((s) => s.name)], matrix),
    '<h2>Check-In Plan</h2>', table('Check-in plan', ['Role', ...days.map((d) => `Day ${d}`)], plan),
    '<h2>Learning Paths</h2>', paths, findingsSection(r.findings),
  ].join('\n');
  return shell({ title: 'Onboarding Path And Skills Tracker', sub: r.data.company, status, nav, current: PAGE_FILES.onboarding, body, filters: [{ key: 'all', label: 'All People' }, { key: 'gaps', label: 'People With Gaps' }] });
}

const STATUS_LABEL = { todo: 'To Do', doing: 'In Progress', done: 'Done' } as const;

export function closePage(r: CloseResult, nav: Nav[]): string {
  const overdue = new Set(r.findings.filter((f) => f.rule === 'overdue').map((f) => f.key));
  const done = r.tasks.filter((t) => t.status === 'done').length;
  const status = `As of ${r.asOf}, business day ${r.closeDay} of the close: ${done} of ${r.tasks.length} tasks done, ${plural(overdue.size, 'task')} overdue, ${plural(r.findings.length, 'finding')}.`;
  const rows = r.tasks.map((t) => [
    esc(t.id), esc(t.name), t.owner === '' ? tag('bad', 'No Owner') : esc(t.owner), `Day ${t.dueDay}, ${esc(r.dueDates.get(t.id) as string)}`, t.dependsOn.length === 0 ? 'None' : esc(t.dependsOn.join(', ')),
    `${tag(t.status === 'done' ? 'ok' : t.status === 'doing' ? 'warn' : 'plain', STATUS_LABEL[t.status])}${overdue.has(t.id) ? ` ${tag('bad', 'Overdue')}` : ''}`,
  ]);
  const tags = r.tasks.map((t) => ` data-tags="${t.status === 'done' ? 'done' : 'open'}${overdue.has(t.id) ? ' overdue' : ''}"`);
  const words = blockingText(r);
  const b = r.blocking;
  const chain = b.chain.length > 1 ? `<h3>The Longest Chain</h3><ol class="chain">${b.chain.map((t) => `<li><b>${esc(t.id)}</b> ${esc(t.name)}: ${t.owner === '' ? 'no owner' : esc(t.owner)}, due ${esc(r.dueDates.get(t.id) as string)}, ${esc(STATUS_LABEL[t.status])}</li>`).join('')}</ol>` : '';
  const holidays = r.calendar.holidays.length === 0 ? '<p>No holidays are listed.</p>' : table('Holidays', ['Date', 'Holiday'], r.calendar.holidays.map((h) => [esc(h.date), esc(h.name)]));
  const body = [
    cards([[String(r.tasks.length), 'Tasks'], [String(done), 'Done'], [String(overdue.size), 'Overdue'], [String(b.blockers.length), 'Tasks Blocking Sign-Off']]),
    `<h2>What Blocks The Close</h2><div class="banner ${b.clear ? 'ok' : 'bad'}">${esc(words[0] as string)}</div>${words.slice(1).map((w) => `<p>${esc(w)}</p>`).join('')}${chain}`,
    '<h2>Tasks</h2>', table('Tasks', ['Task', 'Name', 'Owner', 'Due', 'Waits For', 'Status'], rows, tags), findingsSection(r.findings),
    `<h2>Calendar</h2><p>The close starts on ${esc(r.calendar.closeStart)}. Business day 1 is the first weekday that is not a holiday on or after that date. Weekends and these holidays are skipped.</p>${holidays}`,
  ].join('\n');
  return shell({ title: 'Month-End Close Checklist', sub: `${r.calendar.company}, as of ${r.asOf}`, status, nav, current: PAGE_FILES.close, body, filters: [{ key: 'all', label: 'All Tasks' }, { key: 'open', label: 'Unfinished Tasks' }, { key: 'overdue', label: 'Overdue Tasks' }] });
}

export function healthPage(r: HealthResult, nav: Nav[]): string {
  const status = `${r.process}: ${r.score} of ${r.max} points, ${plural(r.noCount, 'no answer')}. ${r.flagged ? `Flagged: ${FLAG_AT} or more no answers.` : `Not flagged: it takes ${FLAG_AT} or more no answers.`}`;
  const rows = r.items.map((i) => [
    esc(i.question.id), esc(i.question.text), i.answer === 'yes' ? tag('ok', 'Yes') : i.answer === 'no' ? tag('bad', 'No') : tag('warn', 'Sometimes'), String(i.points),
    i.answer === 'no' ? `${esc(i.question.meansIfNo)}<br><b>Next step:</b> ${esc(i.question.nextStep)}` : i.answer === 'sometimes' ? 'Worth watching. It is not a no yet.' : 'Nothing to do.',
  ]);
  const body = [
    `<div class="banner ${r.flagged ? 'bad' : 'ok'}">${r.flagged ? `Flagged: ${r.noCount} no answers` : `Not Flagged: ${r.noCount} no answers`}</div>`,
    cards([[`${r.score} of ${r.max}`, 'Score'], [String(r.noCount), 'No Answers'], [String(r.sometimesCount), 'Sometimes Answers'], [String(QUESTIONS_YES(r)), 'Yes Answers']]),
    '<h2>Results</h2>', table('Results', ['Question', 'Text', 'Answer', 'Points', 'What It Means'], rows), findingsSection(r.findings),
    `<h2>How It Is Scored</h2><p>Yes is 2 points, sometimes is 1 and no is 0. ${FLAG_AT} or more no answers flag the process; 2 do not.</p>`,
  ].join('\n');
  return shell({ title: 'Process Health Check', sub: `${r.process}${r.answeredBy === '' ? '' : `, answered by ${r.answeredBy}`}`, status, nav, current: PAGE_FILES.health, body });
}

const QUESTIONS_YES = (r: HealthResult): number => r.items.filter((i) => i.answer === 'yes').length;

export function indexPage(parts: { onboarding: OnboardingResult; close: CloseResult; health: HealthResult }, nav: Nav[]): string {
  const total = parts.onboarding.findings.length + parts.close.findings.length + parts.health.findings.length;
  const status = `${plural(total, 'problem')} found across 3 trackers.`;
  const card = (href: string, title: string, line: string): string => `<div class="card"><h2><a href="${esc(href)}">${esc(title)}</a></h2><p>${esc(line)}</p></div>`;
  const body = `<div class="cards">${[
    card(PAGE_FILES.onboarding, 'Onboarding Tracker', `${plural(parts.onboarding.data.people.length, 'person', 'people')}, ${plural(parts.onboarding.findings.length, 'finding')}.`),
    card(PAGE_FILES.close, 'Month-End Close', `${parts.close.tasks.length} tasks, ${plural(parts.close.findings.length, 'finding')}, ${plural(parts.close.blocking.blockers.length, 'task')} blocking sign-off.`),
    card(PAGE_FILES.health, 'Process Health Check', `${parts.health.process}: ${parts.health.noCount} no answers, ${parts.health.flagged ? 'flagged' : 'not flagged'}.`),
  ].join('')}</div>`;
  return shell({ title: 'Enablement Trackers', sub: `${parts.close.calendar.company}, as of ${parts.close.asOf}`, status, nav, current: PAGE_FILES.index, body });
}
