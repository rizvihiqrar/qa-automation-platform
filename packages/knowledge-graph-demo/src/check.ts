import { GOLD, buildGraph, type Bug, type Graph, type Triple } from './graph.ts';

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
  if (g.edges.some((e) => e.from === 'Marcus Webb' && e.rel === 'manages' && e.to === 'North Mill')) add('negation', 'a sentence saying Marcus Webb does not manage North Mill became a relationship');
  if (g.edges.some((e) => /^(He|She|They|It)$/.test(e.from) || e.from === '' )) add('pronoun', 'an edge starts at a pronoun or at nobody');
  if (g.nodes.includes('Marcus') || g.nodes.filter((n) => n.startsWith('Marcus')).length < 2) add('identity', 'Marcus Webb and Marcus Lee were merged into one person');
  return out;
}

export const BUGS: Exclude<Bug, 'none'>[] = ['ignore-negation', 'guess-pronoun', 'merge-by-first-name', 'drop-provenance'];
export const mutants = (): Array<{ bug: Bug; rules: string[]; findings: number }> =>
  BUGS.map((bug) => {
    const f = checkGraph(buildGraph(undefined, bug));
    return { bug, rules: [...new Set(f.map((x) => x.rule))].sort(), findings: f.length };
  });
