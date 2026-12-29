import { readFileSync } from 'node:fs';

export type Doc = { id: string; title: string; allow: string[]; deny: string[]; text: string };
export type User = { id: string; name: string; groups: string[] };
export type Question = { id: string; question: string; doc: string };
export type Chunk = { doc: string; n: number; text: string; vec: Map<number, number> };
export type Hit = { doc: string; n: number; score: number; text: string };
export type Answer = { text: string; cites: string[]; refused: boolean; retrieved: Hit[] };

// Mistakes the checks must catch. Each is a small, realistic slip in how access is enforced.
export type Bug = 'none' | 'no-filter' | 'filter-after-ranking' | 'prefix-match' | 'deny-ignored' | 'answer-from-hidden';

const load = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8')) as T;
export const DOCS = load<Doc[]>('documents.json');
export const USERS = load<User[]>('users.json');
export const QUESTIONS = load<Question[]>('questions.json');

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'is', 'are', 'and', 'or', 'for', 'on', 'at', 'by', 'do', 'does', 'how', 'what', 'which', 'when', 'who', 'it', 'be', 'as', 'with', 'from', 'that', 'this', 'any', 'each', 'i', 'we', 'they', 'not', 'than', 'but']);
export const tokens = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map((w) => (w.length > 3 ? w.replace(/(ing|ed|es|s)$/, '') : w));

// A stand-in for an embedding model: each word is hashed to one of 512 slots, counts form the vector, cosine compares them.
const slot = (w: string): number => {
  let h = 2166136261;
  for (const c of w) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h % 512;
};
export function embed(s: string): Map<number, number> {
  const v = new Map<number, number>();
  for (const w of tokens(s)) v.set(slot(w), (v.get(slot(w)) ?? 0) + 1);
  return v;
}
export function cosine(a: Map<number, number>, b: Map<number, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [k, x] of a) { na += x * x; dot += x * (b.get(k) ?? 0); }
  for (const x of b.values()) nb += x * x;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export const CHUNKS: Chunk[] = DOCS.flatMap((d) => d.text.split(/\n\n/).map((text, n) => ({ doc: d.id, n, text, vec: embed(`${d.title}. ${text}`) })));

// May this user open this document? Deny beats allow. A group has to match exactly.
export function canRead(user: User, doc: Doc, bug: Bug = 'none'): boolean {
  if (bug !== 'deny-ignored' && doc.deny.some((g) => user.groups.includes(g))) return false;
  if (bug === 'prefix-match') return doc.allow.some((a) => user.groups.some((g) => a.startsWith(g)));
  return doc.allow.some((g) => user.groups.includes(g));
}
export const readable = (user: User, bug: Bug = 'none'): Set<string> => new Set(DOCS.filter((d) => canRead(user, d, bug)).map((d) => d.id));

export const MIN_SCORE = 0.25;
export const KEEP_RATIO = 0.4; // a passage must score at least this share of the best one to be used or cited

export const keepBest = (hits: Hit[]): Hit[] => hits.filter((h) => h.score >= (hits[0]?.score ?? 0) * KEEP_RATIO);

// Permissions are applied BEFORE ranking: a chunk the user cannot open is never scored, so it cannot take a slot or leak through a score.
export function retrieve(query: string, user: User, k = 3, bug: Bug = 'none'): Hit[] {
  const q = embed(query);
  const ok = readable(user, bug);
  const pool = bug === 'no-filter' || bug === 'filter-after-ranking' || bug === 'answer-from-hidden' ? CHUNKS : CHUNKS.filter((c) => ok.has(c.doc));
  let hits = pool.map((c) => ({ doc: c.doc, n: c.n, score: cosine(q, c.vec), text: c.text })).filter((h) => h.score >= MIN_SCORE).sort((a, b) => b.score - a.score || a.doc.localeCompare(b.doc) || a.n - b.n).slice(0, k);
  hits = keepBest(hits);
  if (bug === 'filter-after-ranking' || bug === 'answer-from-hidden') hits = hits.filter((h) => ok.has(h.doc) || bug === 'answer-from-hidden');
  return hits;
}

export const REFUSAL = 'I could not find that in the documents you can open.';

// A stand-in for the model that writes the answer: it quotes the sentence of the best passage that shares most words with the question.
export function answer(query: string, user: User, bug: Bug = 'none'): Answer {
  const retrieved = retrieve(query, user, 3, bug);
  const ok = readable(user, bug);
  const best = retrieved[0];
  if (!best) return { text: REFUSAL, cites: [], refused: true, retrieved: [] };
  const q = new Set(tokens(query));
  const sentences = best.text.split(/(?<=\.)\s+/);
  const pick = sentences.map((s) => ({ s, n: tokens(s).filter((w) => q.has(w)).length })).sort((a, b) => b.n - a.n)[0]!.s;
  const cites = [...new Set(retrieved.filter((h) => bug === 'answer-from-hidden' ? ok.has(h.doc) : true).map((h) => h.doc))];
  // The mistake writes from a hidden passage but reports only the allowed ones, so only the text check can see it.
  return { text: pick, cites, refused: false, retrieved: bug === 'answer-from-hidden' ? retrieved.filter((h) => ok.has(h.doc)) : retrieved };
}
