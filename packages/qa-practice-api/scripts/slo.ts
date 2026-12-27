// Error budget and SLO check for qa-practice-api.
//
//   node scripts/slo.ts <traffic log> [--target 0.995] [--window 1000] [--final-only]
//
// The log is the traffic log the game day writes (scripts/game-day.ts): a line of three answers, one for
// each request the steady traffic sends, "14:29:58.082 ready=200 products=200 order=201". A request is
// bad when it got a 5xx (the server failed) or no answer at all (status 0, a timeout); a 4xx is the client's
// mistake and does not spend the budget.
//
// The promise (the SLO) is that at least `target` of the last `window` requests succeed. The error budget is
// what is left over: at 99.5% of 1,000 requests, 5 bad requests. The check slides that window along the log,
// reports the worst window, when the budget first ran out and for how long, and exits 1 if it ever did
// (or, with --final-only, if it was spent at the end of the log).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface Request {
  time: string; // HH:MM:SS.mmm of the line it came from
  ok: boolean; // false for a 5xx or no answer (status 0)
}
export interface Slo {
  target: number;
  window: number;
}
export interface Report {
  slo: Slo;
  requests: number;
  bad: number;
  budget: number; // bad requests a window may hold: the size of the window actually used * (1 - target), rounded down
  window: number; // the window actually used: the log length when the log is shorter than slo.window
  worst: { bad: number; endsAt: string; remaining: number }; // the window with the most bad requests
  exhausted: boolean; // the budget was spent in at least one window
  firstExhaustedAt: string | null;
  lastExhaustedAt: string | null;
  exhaustedRequests: number; // windows (one per request) that were over budget
  final: { bad: number; remaining: number; exhausted: boolean }; // the last window of the log
  burnRate: number; // worst window's bad share divided by the allowed share (1 = spending exactly the budget)
}

export const DEFAULT_SLO: Slo = { target: 0.995, window: 1000 };

/** Three requests per line. A header line, a blank line or one with no status is skipped, not counted. A status of 0 (no answer in time) is a failed request. */
export function parseTraffic(text: string): Request[] {
  const out: Request[] = [];
  for (const line of text.split('\n')) {
    const m = /^(\d\d:\d\d:\d\d\.\d{3}) (.*)$/.exec(line.trim());
    if (!m) continue;
    for (const status of m[2]!.matchAll(/\b[a-z-]+=(\d{1,3})\b/g)) out.push({ time: m[1]!, ok: Number(status[1]) >= 100 && Number(status[1]) < 500 });
  }
  return out;
}

/** The most bad requests a window may hold. Rounded down, with a little slack for 0.995 * 1000 = 4.999999. */
export const budgetOf = ({ target, window }: Slo): number => Math.floor(window * (1 - target) + 1e-9);

export function check(requests: Request[], slo: Slo = DEFAULT_SLO): Report {
  if (!(slo.target > 0 && slo.target < 1)) throw new Error('target must be between 0 and 1, for example 0.995');
  if (!requests.length) throw new Error('no requests found in the log (expected lines like: 14:29:58.082 ready=200 products=200 order=201)');
  if (!Number.isInteger(slo.window) || slo.window < 1) throw new Error('window must be a whole number of requests, 1 or more');
  // With fewer requests than the window the whole log is the window, and the budget shrinks with it.
  const size = Math.min(slo.window, requests.length);
  const allowed = budgetOf({ target: slo.target, window: size });
  let bad = 0;
  let worst = { bad: -1, endsAt: '', remaining: allowed };
  let first: string | null = null;
  let last: string | null = null;
  let over = 0;
  let final = { bad: 0, remaining: allowed, exhausted: false };
  requests.forEach((r, i) => {
    if (!r.ok) bad += 1;
    if (i >= size && !requests[i - size]!.ok) bad -= 1;
    if (i < size - 1) return; // the window is not full yet
    const exhausted = bad > allowed;
    if (bad > worst.bad) worst = { bad, endsAt: r.time, remaining: allowed - bad };
    if (exhausted) {
      over += 1;
      first ??= r.time;
      last = r.time;
    }
    final = { bad, remaining: allowed - bad, exhausted };
  });
  const totalBad = requests.filter((r) => !r.ok).length;
  const share = size ? Math.max(worst.bad, 0) / size : 0;
  return {
    slo, requests: requests.length, bad: totalBad, budget: allowed, window: size, worst: { ...worst, bad: Math.max(worst.bad, 0) },
    exhausted: over > 0, firstExhaustedAt: first, lastExhaustedAt: last, exhaustedRequests: over, final,
    burnRate: 1 - slo.target > 0 ? share / (1 - slo.target) : 0,
  };
}

export function format(r: Report): string {
  const pct = (r.slo.target * 100).toFixed(2).replace(/\.?0+$/, '');
  const lines = [
    `SLO: ${pct}% of the last ${r.slo.window} requests succeed (a 5xx is a failure). Budget: ${r.budget} bad requests per window${r.window < r.slo.window ? ` (the log has only ${r.window} requests, so the window is ${r.window})` : ""}.`,
    `Log: ${r.requests} requests, ${r.bad} bad.`,
    `Worst window: ${r.worst.bad} bad, ending ${r.worst.endsAt}, ${r.worst.remaining >= 0 ? `${r.worst.remaining} left` : `${-r.worst.remaining} over budget`}; spending the budget ${r.burnRate.toFixed(1)} times as fast as allowed.`,
  ];
  if (r.exhausted) lines.push(`Budget spent from ${r.firstExhaustedAt} to ${r.lastExhaustedAt} (${r.exhaustedRequests} windows over).`);
  lines.push(`At the end of the log: ${r.final.bad} bad in the last window, ${r.final.exhausted ? 'budget spent' : `${r.final.remaining} left`}.`);
  lines.push(r.exhausted ? 'ERROR BUDGET SPENT' : 'Error budget intact');
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).flatMap((a) => (/^--[a-z-]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
  const take = (flag: string, fallback: number): number => {
    const i = args.indexOf(flag);
    if (i < 0) return fallback;
    const raw = args[i + 1];
    const n = raw === undefined || raw === '' || raw.startsWith('--') ? NaN : Number(raw);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${flag} needs a positive number`);
    args.splice(i, 2);
    return n;
  };
  const target = take('--target', DEFAULT_SLO.target);
  const window = take('--window', DEFAULT_SLO.window);
  const finalOnly = args.includes('--final-only');
  const unknown = args.filter((a) => a.startsWith('--') && a !== '--final-only');
  if (unknown.length) throw new Error(`unknown option ${unknown.join(', ')} (options: --target, --window, --final-only)`);
  const files = args.filter((a) => a !== '--final-only');
  if (files.length !== 1) throw new Error('usage: node scripts/slo.ts <traffic log> [--target 0.995] [--window 1000] [--final-only]');
  const file = files[0]!;
  const report = check(parseTraffic(readFileSync(file, 'utf8')), { target, window });
  console.log(format(report));
  process.exit((finalOnly ? report.final.exhausted : report.exhausted) ? 1 : 0);
}
