import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { budgetOf, check, format, parseTraffic } from '../scripts/slo.ts';

// The error budget and SLO check (scripts/slo.ts): 99.5% of the last 1,000 requests succeed, so 5 may fail.
// Plain code on a text log, so these need no server. The worked example is a real log: the game day of
// 2026-12-26, when the database was cut for 47 seconds (tests/slo/game-day-traffic.txt).

const GAME_DAY = readFileSync(new URL('./slo/game-day-traffic.txt', import.meta.url), 'utf8');
const SCRIPT = fileURLToPath(new URL('../scripts/slo.ts', import.meta.url));
const GAME_DAY_FILE = fileURLToPath(new URL('./slo/game-day-traffic.txt', import.meta.url));

/** n lines of traffic, three requests each; `bad` of the lines (counted from the start) answer 503 to all three. */
const lines = (n: number, bad = 0, from = 0) =>
  Array.from({ length: n }, (_, i) => `13:00:${String(Math.floor(i / 10) + from).padStart(2, '0')}.${String(i % 10).padStart(3, '0')} ` + (i < bad ? 'ready=503 products=503 order=503' : 'ready=200 products=200 order=201')).join('\n');
/** The first `bad` of `n` requests fail (one request per line, so the numbers are easy to read). */
const requests = (n: number, bad: number) => parseTraffic(Array.from({ length: n }, (_, i) => `13:00:00.${String(i).padStart(3, '0')} ready=${i < bad ? 503 : 200}`).join('\n'));

test.describe('reading the log', () => {
  test('SLO-01 each line is three requests; a header, a blank line and a line with no status are skipped; a 5xx or no answer (status 0) is bad and a 4xx is not @regression', () => {
    const r = parseTraffic('time ready products order-placed\n\n13:00:00.100 ready=200 products=200 order=201\nnot a log line\n13:00:01.200 ready=503 products=404 order=500\n13:00:02.300 nothing here\n13:00:03.400 ready=200 products=0 order=200\n');
    expect(r.map((x) => x.ok)).toEqual([true, true, true, false, true, false, true, false, true]);
    expect(r.map((x) => x.time)).toEqual(['13:00:00.100', '13:00:00.100', '13:00:00.100', '13:00:01.200', '13:00:01.200', '13:00:01.200', '13:00:03.400', '13:00:03.400', '13:00:03.400']);
  });

  test('SLO-02 the budget is the whole number of bad requests a window may hold: 5 for 99.5% of 1,000, 1 for 99.9%, 0 for a window too small to allow one @regression', () => {
    expect(budgetOf({ target: 0.995, window: 1000 })).toBe(5);
    expect(budgetOf({ target: 0.999, window: 1000 })).toBe(1);
    expect(budgetOf({ target: 0.99, window: 200 })).toBe(2);
    expect(budgetOf({ target: 0.995, window: 100 })).toBe(0);
  });

  test('SLO-03 the check refuses an impossible target or window, saying which @regression', () => {
    for (const target of [0, 1, 1.5, -0.1, Number.NaN]) expect(() => check(requests(10, 0), { target, window: 10 }), String(target)).toThrow(/target/);
    for (const window of [0, -1, 2.5]) expect(() => check(requests(10, 0), { target: 0.99, window }), String(window)).toThrow(/window/);
  });
});

test.describe('the budget', () => {
  test('SLO-04 exactly 5 bad requests in 1,000 keeps the budget and the 6th spends it @regression', () => {
    expect(check(requests(1000, 5)).exhausted).toBe(false);
    expect(check(requests(1000, 5)).worst.remaining).toBe(0);
    expect(check(requests(1000, 6)).exhausted).toBe(true);
    expect(check(requests(1000, 6)).worst.remaining).toBe(-1);
  });

  test('SLO-05 a 4xx never spends the budget: 1,000 requests the client got wrong leave it whole @regression', () => {
    const r = check(parseTraffic(Array.from({ length: 1000 }, (_, i) => `13:00:00.${String(i).padStart(3, '0')} order=404`).join('\n')));
    expect(r.bad).toBe(0);
    expect(r.exhausted).toBe(false);
  });

  test('SLO-06 the window slides: 6 bad requests spend the budget while they are in the last 1,000, and it is whole again once they have moved out @regression', () => {
    const log = requests(1000, 6).concat(parseTraffic(lines(400).replace(/ready=200 products=200 order=201/g, 'ready=200')));
    const r = check(log);
    expect(r.exhausted).toBe(true);
    expect(r.exhaustedRequests).toBe(1); // only the first full window held all 6; the next one pushed the first bad request out
    expect(r.final.exhausted).toBe(false);
    expect(r.final.bad).toBe(0);
  });

  test('SLO-07 a log shorter than the window is judged as one window, with a budget to fit it @regression', () => {
    expect(check(requests(100, 1), { target: 0.995, window: 1000 }).exhausted).toBe(true); // a window of 100 may hold 0
    expect(check(requests(100, 0), { target: 0.995, window: 1000 }).exhausted).toBe(false);
    expect(check(requests(200, 1), { target: 0.995, window: 1000 }).exhausted).toBe(false); // a window of 200 may hold 1
  });

  test('SLO-08 the burn rate is the worst window\'s share of bad requests divided by the share the SLO allows @regression', () => {
    expect(check(requests(1000, 5)).burnRate).toBeCloseTo(1, 6);
    expect(check(requests(1000, 10)).burnRate).toBeCloseTo(2, 6);
    expect(check(requests(1000, 0)).burnRate).toBe(0);
  });
});

test.describe('the game day of 2026-12-26', () => {
  test('SLO-09 the real 47-second outage spends the 99.5% budget at 22.8 times the allowed rate, from the first 503 to well after the restore @regression', () => {
    const r = check(parseTraffic(GAME_DAY));
    expect(r.requests).toBe(7014);
    expect(r.bad).toBe(115); // 38 failed checks of three requests each, and one order that got no answer at 13:53:02
    expect(r.budget).toBe(5);
    expect(r.worst.bad).toBe(114);
    expect(r.firstExhaustedAt).toBe('14:30:00.554'); // the 6th bad request, 2 seconds after the database was cut
    expect(r.burnRate).toBeCloseTo(22.8, 1);
    expect(r.final.exhausted).toBe(true); // the log stops 27 seconds after the restore: the window still holds the outage
    expect(format(r)).toContain('ERROR BUDGET SPENT');
  });

  test('SLO-10 the target decides: 99.9% is spent by the first failed check, 90% by this outage too (114 is over 100), 85% never @regression', () => {
    const at = (target: number) => check(parseTraffic(GAME_DAY), { target, window: 1000 });
    expect(at(0.999).firstExhaustedAt).toBe('14:29:59.325'); // the first line of 503s is already 3 bad requests
    expect(at(0.9).exhausted).toBe(true);
    expect(at(0.85).exhausted).toBe(false); // a budget of 150 holds the 114
  });

  test('SLO-11 the budget comes back once the outage is more than a window behind: the same log with enough healthy traffic after it @regression', () => {
    const r = check(parseTraffic(GAME_DAY + '\n' + lines(400, 0, 10).replace(/^13:/gm, '14:')));
    expect(r.exhausted).toBe(true); // it was spent
    expect(r.final.exhausted).toBe(false); // and it recovered
    expect(r.final.bad).toBe(0);
  });
});

test.describe('the command', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

  test('SLO-12 it exits 1 and says ERROR BUDGET SPENT on a log that spent it, and 0 with a good log @regression', () => {
    const spent = run(GAME_DAY_FILE);
    expect(spent.status).toBe(1);
    expect(spent.stdout).toContain('ERROR BUDGET SPENT');
    expect(spent.stdout).toContain('Budget spent from 14:30:00.554');
    const good = run(GAME_DAY_FILE, '--target', '0.85');
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('Error budget intact');
  });

  test('SLO-13 --final-only judges only the last window: a log that has recovered passes, an outage still in the last window fails @regression', () => {
    const dir = mkdtempSync(join(tmpdir(), 'slo-'));
    const recovered = join(dir, 'recovered.txt');
    writeFileSync(recovered, GAME_DAY + '\n' + lines(400, 0, 10).replace(/^13:/gm, '14:'));
    expect(run(recovered).status).toBe(1); // it was spent at some point
    expect(run(recovered, '--final-only').status).toBe(0); // and is whole again at the end
    expect(run(GAME_DAY_FILE, '--final-only').status).toBe(1); // the outage is still in the last window
    rmSync(dir, { recursive: true });
  });

  test('SLO-14 an unknown option, a missing file and a bad number are refused with a message, not run on a guess @regression', () => {
    for (const args of [[GAME_DAY_FILE, '--targt', '0.99'], [], [GAME_DAY_FILE, '--target', 'high'], [GAME_DAY_FILE, '--target', '2'], [GAME_DAY_FILE, '--window', '0'], [GAME_DAY_FILE, '--window'], [GAME_DAY_FILE, '--window', '-5'], [GAME_DAY_FILE, GAME_DAY_FILE]]) {
      const r = run(...args);
      expect(r.status, args.join(' ')).not.toBe(0);
      expect(r.stderr, args.join(' ')).not.toBe('');
    }
  });

  test('SLO-15 a log with no requests in it fails instead of reporting an intact budget; --target=0.99 is read like --target 0.99 @regression', () => {
    const dir = mkdtempSync(join(tmpdir(), 'slo-'));
    const empty = join(dir, 'empty.txt');
    writeFileSync(empty, 'time ready products order-placed\n');
    const r = run(empty);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('no requests');
    expect(() => check([])).toThrow('no requests');
    expect(run(GAME_DAY_FILE, '--target=0.85').status).toBe(0);
    rmSync(dir, { recursive: true });
  });

  test('SLO-16 a log shorter than the window is judged by the budget it prints: 100 requests allow 0 bad at 99.5%, and the report says the window is 100 @regression', () => {
    const r = check(requests(100, 1));
    expect(r.budget).toBe(0);
    expect(r.window).toBe(100);
    expect(r.exhausted).toBe(true);
    expect(format(r)).toContain('Budget: 0 bad requests per window (the log has only 100 requests, so the window is 100)');
    expect(format(check(requests(2000, 1)))).toContain('Budget: 5 bad requests per window.');
  });

  test('SLO-17 it reads what the game day writes: the traffic line the harness logs parses into three requests @regression', () => {
    const source = readFileSync(new URL('../scripts/game-day.ts', import.meta.url), 'utf8');
    const template = /log\('traffic\.log', `([^`]*)`\)/.exec(source)?.[1];
    expect(template, 'scripts/game-day.ts no longer logs a traffic line in the form this check reads').toBeTruthy();
    const sample = `13:00:00.000 ${template!.replace(/\$\{[^}]*status[^}]*\}/g, '200')}`;
    expect(parseTraffic(sample)).toHaveLength(3);
  });
});
