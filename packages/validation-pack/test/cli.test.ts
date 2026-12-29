import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { appendEntry, toLines } from '../src/audit.ts';
import type { Entry } from '../src/audit.ts';
import { parseArgs } from '../src/cli.ts';
import { REQUIREMENTS, ROOT, tmp } from './helpers.ts';

const CLI = path.join(ROOT, 'src', 'cli.ts');
const OUT = path.join(tmp(), 'never-written'); // a case that is refused must not leave a folder behind
const go = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const write = (name: string, text: string) => { const f = path.join(tmp(), name); fs.writeFileSync(f, text); return f; };
const trail = (n = 3): Entry[] => { const t: Entry[] = []; for (let i = 0; i < n; i += 1) t.push(appendEntry(t, { user: 'a', action: 'status-change', record: '1', from: 'x', to: 'y', reason: 'r', meaning: 'approved', outcome: 'done', detail: '' }, `2026-12-28T09:00:0${i}Z`)); return t; };

test('trace lists every requirement with its scripts and exits 0 when none is missing a script', () => {
  const r = go('trace');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /URS-07 {2}high {4}OQ-07 {2}\(5 steps, 4 refusal checks\)/);
  assert.match(r.stdout, /URS-09 {2}medium {2}OQ-09 {2}\(1 step, 0 refusal checks\)/);
  assert.match(r.stdout, /11 requirements, 0 gaps/);
});

test('trace exits 1 and names a requirement that no script proves', () => {
  const doc = { ...REQUIREMENTS, requirements: [...REQUIREMENTS.requirements, { id: 'URS-12', text: 'A new rule', risk: 'low' }] };
  const r = go('trace', '--requirements', write('r.json', JSON.stringify(doc)));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /URS-12 has no script that proves it/);
  assert.match(r.stdout, /12 requirements, 1 gap$/m);
});

test('trace exits 1 for a high-risk requirement that has never been challenged', () => {
  const doc = { ...REQUIREMENTS, requirements: REQUIREMENTS.requirements.map((r: any) => (r.id === 'URS-05' ? { ...r, risk: 'high' } : r)) };
  const r = go('trace', '--requirements', write('r.json', JSON.stringify(doc)));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /URS-05 is high risk and needs at least 2 steps including one that checks a refusal/);
});

test('verify-trail exits 0 for a good file, and 1 with the finding for an edited one, a removed line and a cut tail', () => {
  const t = trail();
  assert.equal(go('verify-trail', '--file', write('t.jsonl', toLines(t))).status, 0);
  const edited = go('verify-trail', '--file', write('t.jsonl', toLines(t).replace('"reason":"r"', '"reason":"changed"')));
  assert.equal(edited.status, 1);
  assert.match(edited.stdout, /entry 1 does not match its hash/);
  const removed = go('verify-trail', '--file', write('t.jsonl', toLines([t[0]!, t[2]!])));
  assert.equal(removed.status, 1);
  assert.match(removed.stdout, /entry 3 does not follow the entry before it/);
  const cutOff = write('t.jsonl', toLines(t.slice(0, 2)));
  assert.equal(go('verify-trail', '--file', cutOff).status, 0); // alone, a short copy looks fine
  const withHead = go('verify-trail', '--file', cutOff, '--head', t[2]!.hash);
  assert.equal(withHead.status, 1);
  assert.match(withHead.stdout, /entries may have been removed from the end/);
});

test('bad input exits 2 with a plain message and nothing on the output', async () => {
  const closed = await new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
  const cases: [string[], RegExp][] = [
    [[], /Use "qualify", "trace" or "verify-trail"/],
    [['qualify'], /--out is required/],
    [['qualify', '--out', OUT, '--start-api', '--api', 'http://x'], /exactly one of --start-api and --api/],
    [['qualify', '--out', OUT], /exactly one of --start-api and --api/],
    [['qualify', '--out', OUT, '--api', 'http://x'], /--api needs --admin-email and --admin-password/],
    [['qualify', '--out', OUT, '--start-api', '--defect', 'nope'], /--defect must be one of/],
    [['qualify', '--out', OUT, '--start-api', '--constructor', 'x'], /Unknown option --constructor/],
    [['qualify', '--out'], /--out needs a value/],
    [['qualify', '--out', tmp(), '--api', `http://127.0.0.1:${closed}`, '--admin-email', 'a@b.test', '--admin-password', 'p'], /Could not reach the API/],
    [['qualify', '--out', OUT, '--start-api', '--requirements', path.join(tmp(), 'missing.json')], /Cannot read .*missing\.json: ENOENT/],
    [['qualify', '--out', OUT, '--start-api', '--requirements', write('r.json', '{nope')], /not valid JSON/],
    [['qualify', '--out', OUT, '--start-api', '--requirements', write('r.json', '{}')], /needs a "system" and a "version"/],
    [['trace', '--requirements', write('r.json', JSON.stringify({ system: 's', version: '1', requirements: [{ id: 'bad', text: 't', risk: 'low' }] }))], /must look like URS-01/],
    [['verify-trail'], /--file is required/],
    [['verify-trail', '--file', path.join(tmp(), 'none.jsonl')], /Cannot read .*none\.jsonl: ENOENT/],
    [['verify-trail', '--file', write('t.jsonl', '{broken\n')], /line 1 of the trail is not valid JSON/],
  ];
  for (const [args, message] of cases) {
    const r = go(...args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, '', args.join(' '));
    assert.match(r.stderr, message, args.join(' '));
  }
  assert.equal(fs.existsSync(OUT), false); // none of the refused runs wrote anything
});

test('options come in pairs, flags stand alone, and an option name is looked up in a list', () => {
  const got = parseArgs(['--out', 'x', '--start-api'], ['--out'], ['--start-api']);
  assert.equal(got.get('--out'), 'x');
  assert.equal(got.get('--start-api'), 'true');
  assert.throws(() => parseArgs(['--constructor', 'x'], ['--out']), /Unknown option/);
  assert.throws(() => parseArgs(['--out', '--start-api'], ['--out'], ['--start-api']), /needs a value/);
});

test('--name=value lets a value start with dashes, such as a password', () => {
  const got = parseArgs(['--admin-password=--odd-pass', '--out', 'x'], ['--admin-password', '--out']);
  assert.equal(got.get('--admin-password'), '--odd-pass');
  assert.equal(got.get('--out'), 'x');
});
