// The audit trail: one line per event, each line carrying the hash of the line before it, so a change, a removal or a swap
// of order shows up when the chain is checked. Pure functions: the clock is passed in and nothing reads a file here.
import { createHash } from 'node:crypto';

export type Entry = {
  seq: number;
  at: string; // ISO time of the event
  user: string; // who did it (an email address, or "unknown" for a refused sign-in)
  action: 'status-change';
  record: string; // the order id
  from: string;
  to: string;
  reason: string;
  meaning: string;
  outcome: 'done' | 'refused';
  detail: string; // for a refusal, the code ("bad-credentials", "missing-reason", "api-409")
  prev: string;
  hash: string;
};
export type Fields = Omit<Entry, 'seq' | 'at' | 'prev' | 'hash'>;
export type Finding = { seq: number; kind: 'edited' | 'link-broken' | 'sequence' | 'time-backwards' | 'shape' | 'head'; message: string };

export const GENESIS = '0'.repeat(64);
const KEYS: (keyof Entry)[] = ['seq', 'at', 'user', 'action', 'record', 'from', 'to', 'reason', 'meaning', 'outcome', 'detail', 'prev', 'hash'];

// The hash covers every field except itself, written in a fixed key order, so the same entry always has the same hash.
export function hashEntry(e: Omit<Entry, 'hash'>): string {
  const ordered = KEYS.filter((k) => k !== 'hash').map((k) => [k, e[k as keyof Omit<Entry, 'hash'>]]);
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

export function appendEntry(trail: readonly Entry[], fields: Fields, at: string): Entry {
  const last = trail[trail.length - 1];
  const body = { seq: trail.length + 1, at, ...fields, prev: last ? last.hash : GENESIS };
  return { ...body, hash: hashEntry(body) };
}

export const headOf = (trail: readonly Entry[]): string => trail[trail.length - 1]?.hash ?? GENESIS;

// Every way the chain can be broken. A copy that was cut short at the end cannot be seen from the file alone: that needs the
// head hash that was written down somewhere else, passed as `expectHead`.
export function verifyTrail(trail: readonly Entry[], expectHead?: string): Finding[] {
  const out: Finding[] = [];
  let prev = GENESIS;
  let lastAt = '';
  trail.forEach((e, i) => {
    if (KEYS.some((k) => e?.[k] === undefined) || typeof e.seq !== 'number') { out.push({ seq: i + 1, kind: 'shape', message: `line ${i + 1} is missing a field` }); if (typeof e?.hash === 'string') prev = e.hash; return; }
    if (e.seq !== i + 1) out.push({ seq: e.seq, kind: 'sequence', message: `line ${i + 1} is numbered ${e.seq}` });
    if (hashEntry(e) !== e.hash) out.push({ seq: e.seq, kind: 'edited', message: `entry ${e.seq} does not match its hash` });
    if (e.prev !== prev) out.push({ seq: e.seq, kind: 'link-broken', message: `entry ${e.seq} does not follow the entry before it` });
    if (lastAt && e.at < lastAt) out.push({ seq: e.seq, kind: 'time-backwards', message: `entry ${e.seq} is dated before the one above it` });
    prev = e.hash;
    lastAt = e.at;
  });
  if (expectHead !== undefined && headOf(trail) !== expectHead) out.push({ seq: trail.length, kind: 'head', message: 'the last entry is not the one that was written down; entries may have been removed from the end' });
  return out;
}

export const toLines = (trail: readonly Entry[]): string => trail.map((e) => JSON.stringify(e)).join('\n') + (trail.length ? '\n' : '');

// One JSON object per line. A line that is not JSON is an error, not a skipped line.
export function parseTrail(text: string): Entry[] {
  return text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '').map((l, i) => {
    try {
      return JSON.parse(l) as Entry;
    } catch {
      throw new Error(`line ${i + 1} of the trail is not valid JSON`);
    }
  });
}
