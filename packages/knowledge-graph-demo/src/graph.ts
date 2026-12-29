import { readFileSync } from 'node:fs';

export type Doc = { id: string; title: string; text: string };
export type Source = { doc: string; sentence: string };
export type Edge = { from: string; rel: string; to: string; sources: Source[] };
export type Skipped = { doc: string; sentence: string; reason: string };
export type Graph = { nodes: string[]; edges: Edge[]; skipped: Skipped[] };
export type Triple = [string, string, string];

// Mistakes the checks must catch. Each is a small, realistic slip in reading text into a graph.
export type Bug = 'none' | 'ignore-negation' | 'guess-pronoun' | 'merge-by-first-name' | 'drop-provenance';

const load = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8')) as T;
export const DOCS = load<Doc[]>('documents.json');
export const GOLD = load<Triple[]>('gold.json');

const NAME = '((?:The )?[A-Z][a-z]+(?: [A-Z][a-z]+)*|He|She|They|It)';
const OBJECT = '(?:the )?([A-Z][a-z]+(?: [A-Z][a-z]+)*)';
// Each rule is one plain sentence shape with an exact affirmative form and an exact negated form. A sentence that fits neither is left alone.
const SHAPES: Array<{ rel: string; pos: string; neg: string }> = [
  { rel: 'manages', pos: 'manages', neg: 'does not manage' },
  { rel: 'works at', pos: 'works at', neg: 'does not work at' },
  { rel: 'reports to', pos: 'reports to', neg: 'does not report to' },
  { rel: 'buys from', pos: 'buys [a-z]+ from', neg: 'does not buy [a-z]+ from' },
  { rel: 'supplies', pos: 'supplies', neg: 'does not supply' },
  { rel: 'based in', pos: 'is based in', neg: 'is not based in' },
];
const RULES = SHAPES.map((s) => ({ rel: s.rel, re: new RegExp(`^${NAME} (?:(${s.pos})|(${s.neg})) ${OBJECT}\\.$`) }));
const normal = (s: string): string => s.replace(/^The /, '').trim();
const PRONOUN = /^(He|She|They|It)$/;

export const sentences = (text: string): string[] => text.split(/(?<=\.)\s+/).map((s) => s.trim()).filter(Boolean);

export function buildGraph(docs: Doc[] = DOCS, bug: Bug = 'none'): Graph {
  const edges = new Map<string, Edge>();
  const skipped: Skipped[] = [];
  const nodes = new Set<string>();
  const key = (name: string): string => (bug === 'merge-by-first-name' ? name.split(' ')[0]! : name);
  const label = new Map<string, string>(); // key -> first full name seen
  const name = (raw: string): string => {
    const n = normal(raw);
    const k = key(n);
    if (!label.has(k)) label.set(k, n);
    return label.get(k)!;
  };
  let lastSubject = '';
  for (const d of docs) {
    for (const sentence of sentences(d.text)) {
      const rule = RULES.map((r) => ({ r, m: r.re.exec(sentence) })).find((x) => x.m);
      if (!rule?.m) {
        skipped.push({ doc: d.id, sentence, reason: 'no known sentence shape' });
        continue;
      }
      let subject = rule.m[1]!;
      const negated = rule.m[3] !== undefined;
      if (PRONOUN.test(subject)) {
        if (bug !== 'guess-pronoun') {
          skipped.push({ doc: d.id, sentence, reason: 'the subject is a pronoun, and guessing who it means could join the wrong people' });
          continue;
        }
        if (lastSubject === '') {
          skipped.push({ doc: d.id, sentence, reason: 'the subject is a pronoun and nobody came before it' });
          continue;
        }
        subject = lastSubject;
      }
      if (negated && bug !== 'ignore-negation') {
        skipped.push({ doc: d.id, sentence, reason: 'a negated statement is not a relationship' });
        continue;
      }
      const from = name(subject);
      const to = name(rule.m[4]!);
      lastSubject = from;
      nodes.add(from);
      nodes.add(to);
      const id = `${from}|${rule.r.rel}|${to}`;
      const src: Source = { doc: d.id, sentence };
      const e = edges.get(id) ?? { from, rel: rule.r.rel, to, sources: [] };
      if (bug !== 'drop-provenance' && !e.sources.some((s) => s.doc === src.doc && s.sentence === src.sentence)) e.sources.push(src);
      edges.set(id, e);
    }
  }
  return { nodes: [...nodes].sort(), edges: [...edges.values()], skipped };
}

// The relationships that documents say are NOT true, read with the same sentence shapes.
export function negatedTriples(docs: Doc[] = DOCS): Triple[] {
  const out: Triple[] = [];
  for (const d of docs) for (const sentence of sentences(d.text)) {
    for (const r of RULES) {
      const m = r.re.exec(sentence);
      if (m && m[3] !== undefined && !PRONOUN.test(m[1]!)) out.push([normal(m[1]!), r.rel, m[4]!]);
    }
  }
  return out;
}

export type Step = { edge: Edge; forward: boolean };

export function neighbors(g: Graph, entity: string): Edge[] {
  return g.edges.filter((e) => e.from === entity || e.to === entity);
}

// The shortest chain of edges between two entities, either direction along each edge. Every step carries its sources.
export function path(g: Graph, a: string, b: string): Step[] | null {
  if (!g.nodes.includes(a) || !g.nodes.includes(b)) return null;
  if (a === b) return [];
  const prev = new Map<string, Step & { via: string }>();
  const queue = [a];
  const seen = new Set([a]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of neighbors(g, cur)) {
      const next = e.from === cur ? e.to : e.from;
      if (seen.has(next)) continue;
      seen.add(next);
      prev.set(next, { edge: e, forward: e.from === cur, via: cur });
      if (next === b) {
        const out: Step[] = [];
        for (let at = b; at !== a; at = prev.get(at)!.via) out.unshift({ edge: prev.get(at)!.edge, forward: prev.get(at)!.forward });
        return out;
      }
      queue.push(next);
    }
  }
  return null;
}

// One step as a sentence. A step followed against the direction of its edge says so.
export const describe = (s: Step): string => `${s.edge.from} ${s.edge.rel} ${s.edge.to}${s.forward ? '' : ' (followed backwards)'}`;
