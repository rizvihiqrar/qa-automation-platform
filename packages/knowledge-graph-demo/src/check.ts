import { DOCS, GOLD, buildGraph, negatedTriples, type Bug, type Graph, type Triple } from './graph.ts';

export type Finding = { rule: 'precision' | 'recall' | 'provenance' | 'negation' | 'pronoun' | 'identity'; detail: string };

const tkey = (t: Triple | { from: string; rel: string; to: string }): string => (Array.isArray(t) ? t.join('|') : `${t.from}|${t.rel}|${t.to}`);

export function score(g: Graph, gold: Triple[] = GOLD): { precision: number; recall: number; extra: string[]; missing: string[] } {
  const got = new Set(g.edges.map(tkey));
  const want = new Set(gold.map(tkey));
  const extra = [...got].filter((k) => !want.has(k));
  const missing = [...want].filter((k) => !got.has(k));
  return { precision: got.size === 0 ? 1 : (got.size - extra.length) / got.size, recall: want.size === 0 ? 1 : (want.size - missing.length) / want.size, extra, missing };
}

export function checkGraph(g: Graph, gold: Triple[] = GOLD): Finding[] {
  const out: Finding[] = [];
  const add = (rule: Finding['rule'], detail: string): void => void out.push({ rule, detail });
  const s = score(g, gold);
  for (const x of s.extra) add('precision', `an edge that is not in the labelled answers: ${x.replaceAll('|', ' ')}`);
  for (const x of s.missing) add('recall', `a labelled relationship that was not found: ${x.replaceAll('|', ' ')}`);
  for (const e of g.edges) {
    if (e.sources.length === 0) add('provenance', `${e.from} ${e.rel} ${e.to} has no source sentence`);
    for (const src of e.sources) {
      const t = src.sentence.toLowerCase();
      if (!t.includes(e.from.toLowerCase()) || !t.includes(e.to.toLowerCase())) add('provenance', `the source of ${e.from} ${e.rel} ${e.to} does not name both ends: "${src.sentence}"`);
    }
  }
  for (const n of negatedTriples(DOCS)) if (g.edges.some((e) => tkey(e) === tkey(n))) add('negation', `a sentence saying "${n.join(' ')}" is not true, but it became a relationship`);
  if (g.edges.some((e) => /^(He|She|They|It)$/.test(e.from) || e.from === '')) add('pronoun', 'an edge starts at a pronoun or at nobody');
  // People who share a first name in the answer key must still be separate nodes.
  const people = [...new Set(gold.flatMap((t) => [t[0], t[2]]).filter((n) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(n)))];
  for (const first of new Set(people.map((p) => p.split(' ')[0]!))) {
    const full = people.filter((p) => p.startsWith(`${first} `));
    if (full.length > 1 && (g.nodes.includes(first) || full.some((p) => !g.nodes.includes(p)))) add('identity', `${full.join(' and ')} were merged into one person`);
  }
  return out;
}

export const BUGS: Exclude<Bug, 'none'>[] = ['ignore-negation', 'guess-pronoun', 'merge-by-first-name', 'drop-provenance'];
export const mutants = (): Array<{ bug: Bug; rules: string[]; findings: number }> =>
  BUGS.map((bug) => {
    const f = checkGraph(buildGraph(undefined, bug));
    return { bug, rules: [...new Set(f.map((x) => x.rule))].sort(), findings: f.length };
  });
