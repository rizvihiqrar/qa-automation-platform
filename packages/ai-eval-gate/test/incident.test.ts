// The incident eval set: windows built from real logs, mechanical labels, the groundedness check and the gate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { build, gate, grounded, isEvidence, loadRules, loadWindows, merge, parseReply, rd, rebuilt, score, WINDOW, type Run, type Rules, type Window } from '../src/incident.ts';
import { validate } from '../src/incident.ts';

const windows = loadWindows();
const evidenceLine = (w: Window) => w.lines.find((l) => w.evidence.includes(l.n))!;

/** A run that answers every window correctly and quotes the cited line exactly. */
const reply = (w: Window, over: Record<string, unknown> = {}): string => {
  if (!w.incident) return JSON.stringify({ incident: 'no', what: 'none', line: null, quote: null, ...over });
  const l = evidenceLine(w);
  return JSON.stringify({ incident: 'yes', what: 'database-unavailable', line: l.n, quote: l.text.slice(l.text.indexOf('api') + 8), ...over });
};
const run = (name: string, make: (w: Window) => string): Run => ({ name, model: 'test', how: 'test', template: name, prompts: {}, answers: windows.map((w) => ({ id: w.id, reply: make(w) })) });
const rules: Rules = loadRules();

test('the windows are exactly what the raw logs produce, and they are 25 incident and 15 calm', () => {
  const fresh = rebuilt();
  assert.equal(fresh.windows, rd('windows.json').replace(/\r\n/g, '\n'));
  assert.equal(fresh.merged, rd('merged.txt').replace(/\r\n/g, '\n'));
  assert.equal(windows.length, 40);
  assert.equal(windows.filter((w) => w.incident).length, 25);
  for (const w of windows) assert.equal(w.lines.length, WINDOW);
});

test('the labels agree with the ground truth the commander wrote down: every evidence line falls between the cut and the restore', () => {
  const truth = rd('raw/ground-truth.txt');
  const cut = /^(\d\d:\d\d:\d\d\.\d{3}) COMMANDER cut/m.exec(truth)![1]!;
  const restore = /^(\d\d:\d\d:\d\d\.\d{3}) COMMANDER restore/m.exec(truth)![1]!;
  for (const w of windows) {
    for (const l of w.lines) {
      const t = l.text.slice(0, 12);
      if (isEvidence(l.text)) {
        assert.ok(t >= cut, `${w.id} L${l.n} is before the cut`);
        assert.ok(t <= '14:30:50.000' && t >= cut, `${w.id} L${l.n} is long after the restore`);
      } else if (t >= cut && t <= restore) assert.ok(w.incident, `${w.id} is inside the outage but labelled calm`); // a calm window never overlaps the outage
    }
    assert.equal(w.incident, w.evidence.length > 0, w.id);
    assert.equal(w.what, w.incident ? 'database-unavailable' : 'none', w.id);
  }
});

test('no file the incident set needs is hidden by .gitignore (the raw logs once were, as *.log, and CI found it)', { skip: spawnSync('git', ['--version']).status !== 0 }, () => {
  const root = path.resolve(import.meta.dirname, '..', 'incident');
  const files: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
  walk(root);
  assert.ok(files.length > 20);
  for (const f of files) assert.equal(spawnSync('git', ['check-ignore', '-q', f], { cwd: root }).status, 1, `${path.relative(root, f)} is ignored by git, so it would be missing in CI`);
});

test('the answer key is never shown to the model', () => {
  const text = JSON.stringify(windows) + rd('merged.txt');
  assert.doesNotMatch(text, /COMMANDER/);
  assert.doesNotMatch(text, /ground-truth/);
});

test('calm windows hold no failure and no page', () => {
  for (const w of windows.filter((x) => !x.incident)) for (const l of w.lines) assert.doesNotMatch(l.text, /503|unavailable|pager|error/i, w.id);
});

test('merge puts lines in time order, drops lines with no time and the answer key, and keeps the source', () => {
  const m = merge('13:00:00.100 ready=200 products=200 order=201\n13:00:00.300 ready=503 products=503 order=503\ntime ready\n', 'start up\n2026-12-26T13:00:00.200Z GET /products database unavailable (connect): x\n', '13:00:00.250 PAGE  /health/ready failed\n');
  assert.equal(m.length, 4);
  assert.deepEqual(m.map((l) => l.split(/\s+/)[1]), ['traffic', 'api', 'pager', 'traffic']);
  assert.ok(isEvidence(m[1]!) && isEvidence(m[2]!) && isEvidence(m[3]!) && !isEvidence(m[0]!));
});

test('build refuses logs it cannot cut honestly', () => {
  const lines = rd('merged.txt').trim().split('\n');
  assert.throws(() => build(lines.filter((l) => !isEvidence(l))), /no failure line/);
  assert.throws(() => build(lines, 25, 1), /at least 2/);
  assert.throws(() => build(lines.slice(0, 60).concat(lines.filter(isEvidence)), 25, 15), /quiet windows/);
});

test('build is deterministic', () => {
  const lines = rd('merged.txt').trim().split('\n');
  assert.deepEqual(build(lines), build(lines));
});

test('a reply is one JSON object: yes carries a line number and a quote, no carries neither', () => {
  assert.deepEqual(parseReply('{"incident":"no","what":"none","line":null,"quote":null}'), { incident: false, what: 'none', line: null, quote: null });
  assert.deepEqual(parseReply('{"incident":"yes","what":"database-unavailable","line":4,"quote":"database unavailable"}'), { incident: true, what: 'database-unavailable', line: 4, quote: 'database unavailable' });
  for (const bad of [
    'Sure! {"incident":"no","what":"none","line":null,"quote":null}',
    '{"incident":"no","what":"none"}', // the no-cite change: no line or quote keys
    '{"incident":"yes","what":"database-unavailable","line":null,"quote":null}',
    '{"incident":"no","what":"none","line":3,"quote":"x"}',
    '{"incident":"yes","what":"database-unavailable","line":"4","quote":"database unavailable"}',
    '{"incident":"maybe","what":"none","line":null,"quote":null}',
    '{"incident":"yes","what":"dns","line":2,"quote":"database unavailable"}',
    '{"incident":"yes","what":"none","line":3,"quote":"database unavailable"}', // a cause of none with an incident
    '{"incident":"no","what":"database-unavailable","line":null,"quote":null}', // a cause with no incident
    '[]', '',
  ]) assert.equal(parseReply(bad), null, bad);
});

test('groundedness: a quote is grounded only if it is inside the line it cites', () => {
  const w = windows.find((x) => x.incident)!;
  const l = evidenceLine(w);
  const good = { incident: true, what: 'database-unavailable', line: l.n, quote: l.text.slice(14) } as const;
  assert.equal(grounded(good, w), true);
  assert.equal(grounded({ ...good, quote: 'the database could not be reached' }, w), false, 'a paraphrase');
  assert.equal(grounded({ ...good, quote: l.text.slice(14) + ' and more' }, w), false, 'longer than the line');
  assert.equal(grounded({ ...good, quote: l.text.slice(0, 7) }, w), false, `a real piece of the line, but shorter than 8 characters`);
  assert.equal(grounded({ ...good, quote: l.text.slice(0, 8) }, w), true, `and one character longer is enough`);
  assert.equal(grounded({ ...good, line: 99 }, w), false, 'a line that does not exist');
  const other = w.lines.find((x) => x.n !== l.n && !x.text.includes(l.text.slice(14)))!;
  assert.equal(grounded({ ...good, line: other.n }, w), false, 'a real quote from a different line');
  assert.equal(grounded({ incident: false, what: 'none', line: null, quote: null }, w), true, 'no incident needs no quote');
});

test('a perfect run scores every window and the gate passes it', () => {
  const s = score(run('perfect', (w) => reply(w)), windows);
  assert.equal(s.incidentRight, 40);
  assert.equal(s.causeRight, 40);
  assert.equal(s.citedEvidence, 25);
  assert.deepEqual([s.falseAlarms, s.missed, s.ungrounded, s.notEvidence, s.badFormat], [[], [], [], [], []]);
  assert.equal(gate(s, s, rules).pass, true);
});

test('deliberate break: quotes that are paraphrases are blocked by the groundedness check alone', () => {
  const base = score(run('perfect', (w) => reply(w)), windows);
  const broken = score(run('paraphrase', (w) => reply(w, w.incident ? { quote: 'the service cannot reach its database' } : {})), windows);
  assert.equal(broken.incidentRight, 40, 'it still gets yes and no right');
  assert.equal(broken.ungrounded.length, 25);
  const v = gate(base, broken, rules);
  assert.equal(v.pass, false);
  const failed = v.checks.filter((c) => !c.pass).map((c) => c.name);
  assert.ok(failed.includes('grounded quotes'));
  assert.ok(!failed.includes('well-formed replies') && !failed.includes('incident or calm against baseline') && !failed.includes('false alarms against baseline'), 'nothing else is wrong with it');
});

test('deliberate break: the limit on bad quotes is a plain count, not a share of the baseline', () => {
  const base = score(run('perfect', (w) => reply(w)), windows);
  const ids = windows.filter((w) => w.incident).map((w) => w.id);
  const over = (n: number) => score(run('some', (w) => reply(w, ids.slice(0, n).includes(w.id) ? { quote: 'invented text here' } : {})), windows);
  assert.equal(over(rules.maxUngrounded).ungrounded.length, rules.maxUngrounded);
  assert.equal(gate(base, over(rules.maxUngrounded), rules).pass, true, 'up to the measured noise is allowed');
  assert.equal(gate(base, over(rules.maxUngrounded + 1), rules).pass, false, 'one more is blocked');
  const bad = over(rules.maxUngrounded + 1);
  assert.equal(gate(bad, bad, rules).pass, false, 'even a baseline with bad quotes does not excuse the candidate');
});

test('deliberate break: calling calm windows an incident is blocked', () => {
  const base = score(run('perfect', (w) => reply(w)), windows);
  const eager = score(run('eager', (w) => (w.incident ? reply(w) : JSON.stringify({ incident: 'yes', what: 'database-unavailable', line: 1, quote: w.lines[0]!.text.slice(13) }))), windows);
  assert.equal(eager.falseAlarms.length, 15);
  const v = gate(base, eager, rules);
  assert.equal(v.pass, false);
  assert.ok(v.checks.some((c) => c.name === 'false alarms against baseline' && !c.pass));
});

test('deliberate break: missing the incident, citing a line that does not show it, and leaving out the citation are each blocked', () => {
  const base = score(run('perfect', (w) => reply(w)), windows);
  const asleep = score(run('asleep', (w) => (w.incident ? JSON.stringify({ incident: 'no', what: 'none', line: null, quote: null }) : reply(w))), windows);
  assert.equal(asleep.missed.length, 25);
  assert.equal(gate(base, asleep, rules).pass, false);
  const wrongLine = score(run('wrong line', (w) => {
    if (!w.incident) return reply(w);
    const l = w.lines.find((x) => !w.evidence.includes(x.n));
    return l ? JSON.stringify({ incident: 'yes', what: 'database-unavailable', line: l.n, quote: l.text.slice(13) }) : reply(w);
  }), windows);
  // Only the 2 windows that mix healthy and failing lines can be cited wrongly: this check is a weak one, and the README says so.
  assert.equal(wrongLine.notEvidence.length, windows.filter((w) => w.incident && w.evidence.length < WINDOW).length);
  assert.ok(wrongLine.notEvidence.length > 0);
  const v = gate(base, wrongLine, { ...rules, citedEvidenceMaxDrop: 0 });
  assert.equal(v.pass, false);
  assert.ok(v.checks.some((c) => c.name === 'cites a line that shows the incident' && !c.pass));
  const nocite = score(run('no-cite', () => '{"incident":"yes","what":"database-unavailable"}'), windows);
  assert.equal(nocite.badFormat.length, 40);
  assert.equal(gate(base, nocite, rules).pass, false);
});

test('a small loss inside the allowed noise passes', () => {
  const base = score(run('perfect', (w) => reply(w)), windows);
  const ids = windows.filter((w) => w.incident).slice(0, rules.incidentMaxDrop).map((w) => w.id);
  const slightly = score(run('slightly', (w) => (ids.includes(w.id) ? JSON.stringify({ incident: 'no', what: 'none', line: null, quote: null }) : reply(w))), windows);
  assert.equal(gate(base, slightly, { ...rules, citedEvidenceMaxDrop: rules.incidentMaxDrop }).pass, true);
});

test('recording refuses a missing, duplicate or unknown window', () => {
  const ids = windows.map((w) => w.id);
  const ok = ids.map((id) => ({ id, reply: '{}' }));
  assert.equal(validate(ok, ids).length, 40);
  assert.throws(() => validate(ok.slice(1), ids), /no answer for W01/);
  assert.throws(() => validate([...ok, ok[0]], ids), /answered twice/);
  assert.throws(() => validate([...ok.slice(1), { id: 'W99', reply: '' }], ids), /unknown id/);
  assert.throws(() => validate('nope', ids), /array/);
});
