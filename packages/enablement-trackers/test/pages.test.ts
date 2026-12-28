import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { checkClose, parseCalendar, parseTasks } from '../src/close.ts';
import { SAMPLE_AS_OF } from '../src/generate.ts';
import { checkHealth, parseAnswers, parseQuestions } from '../src/health.ts';
import { checkOnboarding, parseOnboarding } from '../src/onboarding.ts';
import { closePage, healthPage, indexPage, navFor, onboardingPage, PAGE_FILES } from '../src/pages.ts';
import { aJson, ob, person, role, step, j, questions, task, cal } from './helpers.ts';
import { PKG, readSample } from './helpers.ts';

const onb = checkOnboarding(parseOnboarding(readSample('onboarding.json')));
const clo = checkClose(parseTasks(readSample('close-tasks.csv')), parseCalendar(readSample('close-calendar.json')), SAMPLE_AS_OF);
const qs = parseQuestions(readSample('health-questions.json'));
const hea = checkHealth(qs, parseAnswers(readSample('health-answers.json'), qs));
const nav = navFor(['index', 'onboarding', 'close', 'health']);
const pages: Record<string, string> = { index: indexPage({ onboarding: onb, close: clo, health: hea }, nav), onboarding: onboardingPage(onb, nav), close: closePage(clo, nav), health: healthPage(hea, nav) };
const count = (text: string, re: RegExp): number => [...text.matchAll(re)].length;

describe('every page', () => {
  for (const [name, html] of Object.entries(pages)) {
    test(`${name}: is a complete HTML document with a language and a title`, () => { assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/); assert.match(html, /<title>[^<]+<\/title>/); assert.ok(html.endsWith('</html>\n')); });
    test(`${name}: has one h1 and one role="status" paragraph`, () => { assert.equal(count(html, /<h1>/g), 1); assert.equal(count(html, /role="status"/g), 1); });
    test(`${name}: loads nothing from the network`, () => { assert.doesNotMatch(html, /https?:\/\//); assert.doesNotMatch(html, /\ssrc=|<link |@import|url\(/); });
    test(`${name}: has light and dark colours`, () => assert.match(html, /prefers-color-scheme:dark/));
    test(`${name}: has a visible focus style`, () => assert.match(html, /:focus-visible\{outline:3px/));
    test(`${name}: uses LF line endings only`, () => assert.ok(!html.includes('\r')));
    test(`${name}: has a nav with the four pages and marks the current one`, () => { assert.equal(count(html, /<nav aria-label="Pages">/g), 1); assert.equal(count(html, /aria-current="page"/g), 1); for (const f of Object.values(PAGE_FILES)) assert.ok(html.includes(`href="${f}"`)); });
    test(`${name}: says made-up data in the footer`, () => assert.match(html, /Made-up data/));
    test(`${name}: nav and buttons meet the 44px target`, () => assert.match(html, /nav a\{[^}]*min-height:44px;min-width:44px/));
    test(`${name}: headings are Title Case`, () => { for (const m of html.matchAll(/<h[123]>([^<]+)<\/h[123]>/g)) { const words = (m[1] as string).split(' ').filter((w) => w.length > 3 && /^[a-z]/.test(w)); assert.deepEqual(words, [], `"${m[1]}"`); } });
  }
});

describe('the onboarding page', () => {
  const html = pages.onboarding as string;
  test('shows a row per person', () => assert.equal(count(html, /data-tags="(gaps|clear)"/g), 7));
  test('the people with gaps are the findings', () => assert.equal(count(html, /data-tags="gaps"/g), 2));
  test('the status says 7 people and 8 findings', () => assert.match(html, /7 people, 34% of path steps done on average, 2 people below a skill target, 8 findings\./));
  test('every gap says Gap in words, not colour alone', () => assert.equal(count(html, /Gap: /g), 2));
  test('the check-in plan marks 2 missing check-ins in words', () => assert.equal(count(html, /<span class="tag bad">Missing<\/span>/g), 2));
  test('the findings table has a row per finding', () => assert.equal(count(html.split('<h2>Findings</h2>')[1] ?? '', /<tr>/g), 9));
  test('the filter buttons are Title Case and start with All pressed', () => assert.match(html, /aria-pressed="true">All People<\/button><button type="button" data-filter="gaps" aria-pressed="false">People With Gaps/));
  test('every person shows steps done of total', () => assert.match(html, /4 of 7 steps done \(57%\)/));
  test('the skills matrix has a column per skill', () => assert.equal(count(html.split('<h2>Skills Matrix</h2>')[1]?.split('</tr>')[0] ?? '', /<th scope="col">/g), 7));
  test('a clean file says Clean', () => assert.match(onboardingPage(checkOnboarding(parseOnboarding(j(ob()))), []), /Clean<\/span> No problems found/));
  test('with no nav there is no nav element', () => assert.doesNotMatch(onboardingPage(onb, []), /<nav/));
});

describe('the close page', () => {
  const html = pages.close as string;
  test('shows a row per task', () => assert.equal(count(html, /data-tags="(done|open)/g), 20));
  test('marks 2 tasks overdue in words', () => assert.equal(count(html, /<span class="tag bad">Overdue<\/span>/g), 2));
  test('the status says business day 7 and 4 of 20 done', () => assert.match(html, /business day 7 of the close: 4 of 20 tasks done, 2 tasks overdue, 7 findings/));
  test('says what blocks the close in plain words', () => assert.match(html, /12 unfinished tasks hold up the sign-off, C-20 Controller Sign-Off\./));
  test('lists the longest chain as numbered steps', () => assert.equal(count(html.split('<ol class="chain">')[1]?.split('</ol>')[0] ?? '', /<li>/g), 6));
  test('lists the holidays', () => { assert.match(html, /Lantern Eve/); assert.match(html, /Founders Day/); });
  test('tasks are sorted by due day', () => { const days = [...html.matchAll(/<td>Day (\d+), /g)].map((m) => Number(m[1])); assert.deepEqual(days, [...days].sort((a, b) => a - b)); });
  test('a task with no owner shows No Owner', () => assert.match(html, /No Owner/));
  test('three filter buttons in Title Case', () => assert.deepEqual([...html.matchAll(/data-filter="[a-z]+" aria-pressed="\w+">([^<]+)</g)].map((m) => m[1]), ['All Tasks', 'Unfinished Tasks', 'Overdue Tasks']));
  test('the overdue filter tags match the findings', () => assert.equal(count(html, /data-tags="open overdue"/g), 2));
  test('a finished close says nothing blocks it', () => assert.match(closePage(checkClose([task('T9', { status: 'done' })], cal(), '2027-03-01'), []), /Nothing blocks the close/));
  test('a cycle on the page says the chain cannot be worked out', () => assert.match(closePage(checkClose([task('T1', { dependsOn: ['T9'] }), task('T9', { dependsOn: ['T1'] })], cal(), '2027-03-01'), []), /circular dependency is fixed/));
});

describe('the health page', () => {
  const html = pages.health as string;
  test('is flagged in words for 3 no answers', () => assert.match(html, /<div class="banner bad">Flagged: 3 no answers<\/div>/));
  test('shows what each no means with a next step', () => assert.equal(count(html, /<b>Next step:<\/b>/g), 3));
  test('shows a row per question', () => assert.equal(count(html.split('<h2>Results</h2>')[1]?.split('<h2>Findings</h2>')[0] ?? '', /<tr>/g), 9));
  test('says 8 of 16 points', () => assert.match(html, /8 of 16 points/));
  test('2 no answers is Not Flagged', () => assert.match(healthPage(checkHealth(qs, parseAnswers(readSample('health-answers-boundary.json'), qs)), []), /Not Flagged: 2 no answers/));
  test('a sometimes answer says worth watching', () => assert.match(html, /Worth watching/));
  test('a yes answer says nothing to do', () => assert.match(html, /Nothing to do/));
  test('the scoring note says 3 or more flag and 2 do not', () => assert.match(html, /3 or more no answers flag the process; 2 do not/));
});

describe('the index page', () => {
  const html = pages.index as string;
  test('links to the three trackers', () => { for (const f of ['onboarding.html', 'close.html', 'health.html']) assert.ok(html.includes(`<a href="${f}">`)); });
  test('says 16 problems across 3 trackers', () => assert.match(html, /16 problems found across 3 trackers/));
});

describe('escaping', () => {
  const evil = '<img src=x onerror=alert(1)>"&\'';
  test('onboarding: names, titles, owners and skills are escaped', () => {
    const o = ob({ company: evil, skills: [{ id: 'k1', name: evil }, { id: 'k2', name: 'S2' }], roles: [role({ name: evil, steps: [step({ title: evil, owner: evil })] })], people: [person({ name: evil, skills: { k1: 0 } })] });
    const html = onboardingPage(checkOnboarding(parseOnboarding(j(o))), []);
    assert.doesNotMatch(html, /<img/); assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;'));
  });
  test('close: task names, owners and holiday names are escaped', () => {
    const html = closePage(checkClose([task('T9', { name: evil, owner: evil })], cal({ company: evil, holidays: [{ date: '2027-03-17', name: evil }] }), '2027-03-01'), []);
    assert.doesNotMatch(html, /<img/); assert.ok(html.includes('&lt;img'));
  });
  test('health: process, question text and next step are escaped', () => {
    const q = questions().map((x) => ({ ...x, text: evil, nextStep: evil, meansIfNo: evil }));
    const html = healthPage(checkHealth(q, parseAnswers(aJson(Array(8).fill('no'), { process: evil, answered_by: evil }), q)), []);
    assert.doesNotMatch(html, /<img/); assert.ok(html.includes('&lt;img'));
  });
  test('a script tag in a name never becomes a second script', () => {
    const html = closePage(checkClose([task('T9', { name: '</script><script>x()</script>' })], cal(), '2027-03-01'), []);
    assert.equal(count(html, /<script>/g), 1);
  });
});

describe('the checked-in report', () => {
  for (const name of ['index.html', 'onboarding.html', 'close.html', 'health.html']) test(`examples/report/${name} is what the generator makes, byte for byte`, () => assert.ok(Buffer.from(fs.readFileSync(path.join(PKG, 'examples', 'report', name))).equals(Buffer.from(pages[name.replace('.html', '')] as string))));
});
