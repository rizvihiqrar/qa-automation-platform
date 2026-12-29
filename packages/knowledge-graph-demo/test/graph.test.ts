import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOCS, GOLD, buildGraph, describe, neighbors, path, sentences } from '../src/graph.ts';
import { BUGS, checkGraph, mutants, score } from '../src/check.ts';
import { report, run, InputError } from '../src/cli.ts';

const g = buildGraph();
const doc = (text: string, id = 'd') => [{ id, title: 't', text }];

test('the data is the size the docs say: 6 documents, 12 labelled relationships', () => {
  assert.equal(DOCS.length, 6);
  assert.equal(GOLD.length, 12);
});
test('sentences are split at full stops', () => assert.deepEqual(sentences('One a. Two b.  Three c.'), ['One a.', 'Two b.', 'Three c.']));

test('the graph has 11 entities and 12 relationships and matches every labelled relationship', () => {
  assert.equal(g.nodes.length, 11);
  assert.equal(g.edges.length, 12);
  const s = score(g);
  assert.equal(s.precision, 1);
  assert.equal(s.recall, 1);
});
test('each of the six relationship kinds is read', () => {
  const one = (text: string) => buildGraph(doc(text)).edges.map((e) => [e.from, e.rel, e.to]);
  assert.deepEqual(one('Ann Lee manages the Big Shop.'), [['Ann Lee', 'manages', 'Big Shop']]);
  assert.deepEqual(one('Ann Lee works at the Big Shop.'), [['Ann Lee', 'works at', 'Big Shop']]);
  assert.deepEqual(one('Ann Lee reports to Bo Day.'), [['Ann Lee', 'reports to', 'Bo Day']]);
  assert.deepEqual(one('Big Shop buys chairs from Old Mill.'), [['Big Shop', 'buys from', 'Old Mill']]);
  assert.deepEqual(one('Old Mill supplies the Big Shop.'), [['Old Mill', 'supplies', 'Big Shop']]);
  assert.deepEqual(one('Old Mill is based in Guelph.'), [['Old Mill', 'based in', 'Guelph']]);
});
test('a leading The is dropped so the same entity is one node', () => assert.deepEqual(buildGraph(doc('The Big Shop buys chairs from Old Mill. Old Mill supplies the Big Shop.')).nodes, ['Big Shop', 'Old Mill']));
test('the same sentence in two documents gives one edge with two sources', () => {
  const x = buildGraph([...doc('Ann Lee manages the Big Shop.', 'a'), ...doc('Ann Lee manages the Big Shop.', 'b')]);
  assert.equal(x.edges.length, 1);
  assert.deepEqual(x.edges[0]!.sources.map((s) => s.doc), ['a', 'b']);
});
test('the same sentence twice in one document is not a second source', () => assert.equal(buildGraph(doc('Ann Lee manages the Big Shop. Ann Lee manages the Big Shop.')).edges[0]!.sources.length, 1));

test('a negated statement is left out and says why', () => {
  assert.ok(!g.edges.some((e) => e.from === 'Marcus Webb' && e.to === 'North Mill'));
  assert.ok(g.skipped.some((s) => s.sentence === 'Marcus Webb does not manage the North Mill.' && /negated/.test(s.reason)));
});
test('a pronoun subject is left out, not guessed', () => {
  assert.ok(!g.nodes.includes('He'));
  assert.ok(g.skipped.some((s) => s.sentence.startsWith('He manages') && /pronoun/.test(s.reason)));
});
test('a sentence in no known shape is left out', () => assert.equal(buildGraph(doc('Ann Lee likes tea.')).skipped[0]!.reason, 'no known sentence shape'));
test('two people with the same first name stay two people', () => {
  assert.ok(g.nodes.includes('Marcus Webb'));
  assert.ok(g.nodes.includes('Marcus Lee'));
});
test('every edge has a source that names both ends', () => {
  for (const e of g.edges) {
    assert.ok(e.sources.length > 0);
    for (const s of e.sources) assert.ok(s.sentence.includes(e.from) && s.sentence.includes(e.to), s.sentence);
  }
});

test('neighbours lists the edges in both directions', () => {
  const n = neighbors(g, 'Pine Street Shop').map((e) => `${e.from} ${e.rel} ${e.to}`).sort();
  assert.deepEqual(n, ['Marcus Webb manages Pine Street Shop', 'North Mill supplies Pine Street Shop', 'Pine Street Shop buys from Cedar Packaging', 'Priya Nair works at Pine Street Shop']);
});
test('a path is the shortest chain, and every step carries its sources', () => {
  const p = path(g, 'Priya Nair', 'Hamilton')!;
  assert.deepEqual(p.map(describe), ['Priya Nair works at Pine Street Shop', 'Pine Street Shop buys from Cedar Packaging', 'Cedar Packaging based in Hamilton']);
  for (const s of p) assert.ok(s.edge.sources.length > 0);
});
test('a step followed against its edge says so', () => assert.match(describe(path(g, 'Pine Street Shop', 'Marcus Webb')![0]!), /followed backwards/));
test('a path to the same entity is empty, and to an unknown entity is null', () => {
  assert.deepEqual(path(g, 'Priya Nair', 'Priya Nair'), []);
  assert.equal(path(g, 'Priya Nair', 'Nobody'), null);
});
test('two separate groups have no path between them', () => {
  const x = buildGraph(doc('Ann Lee manages the Big Shop. Bo Day manages the Old Mill.'));
  assert.equal(path(x, 'Ann Lee', 'Bo Day'), null);
});
test('a path never uses an edge that is not in the graph', () => {
  const ids = new Set(g.edges);
  for (const a of g.nodes) for (const b of g.nodes) for (const s of path(g, a, b) ?? []) assert.ok(ids.has(s.edge));
});

test('the real graph has no findings', () => assert.deepEqual(checkGraph(g), []));
test('a missing labelled relationship is a recall finding, an extra edge a precision finding', () => {
  const less = { ...g, edges: g.edges.slice(1) };
  assert.ok(checkGraph(less).some((f) => f.rule === 'recall'));
  const more = { ...g, edges: [...g.edges, { from: 'A', rel: 'manages', to: 'B', sources: [{ doc: 'x', sentence: 'A manages B.' }] }] };
  assert.ok(checkGraph(more).some((f) => f.rule === 'precision'));
});
test('a source that does not name both ends is a provenance finding', () => {
  const bad = { ...g, edges: g.edges.map((e, i) => (i === 0 ? { ...e, sources: [{ doc: 'x', sentence: 'Nothing here.' }] } : e)) };
  assert.ok(checkGraph(bad).some((f) => f.rule === 'provenance'));
});
test('there are 4 seeded mistakes and every one is caught', () => {
  const m = mutants();
  assert.equal(m.length, BUGS.length);
  for (const b of m) assert.ok(b.rules.length > 0, b.bug);
});
test('each mistake is caught by the rule that fits it', () => {
  const by = Object.fromEntries(mutants().map((m) => [m.bug, m.rules]));
  assert.ok(by['ignore-negation']!.includes('negation'));
  assert.ok(by['guess-pronoun']!.includes('precision'));
  assert.ok(by['merge-by-first-name']!.includes('identity'));
  assert.deepEqual(by['drop-provenance'], ['provenance']);
});
test('guessing a pronoun joins the wrong people', () => {
  const bad = buildGraph(undefined, 'guess-pronoun');
  assert.ok(bad.edges.some((e) => e.from === 'Marcus Lee' && e.to === 'Harbor Depot'));
});

test('the report lists every relationship with its sources and every sentence left out', () => {
  const md = report();
  assert.equal(md.split('\n').filter((l) => /^\| .* \| (manages|works at|reports to|buys from|supplies|based in) \|/.test(l)).length, 12);
  assert.match(md, /Marcus Webb does not manage the North Mill/);
  assert.match(md, /Priya Nair works at Pine Street Shop \(memo-01\)/);
});
test('the demo exits 0 and says 4 of 4', () => {
  const r = run(['demo']);
  assert.equal(r.code, 0);
  assert.match(r.out, /precision 1\.00, recall 1\.00/);
  assert.match(r.out, /Seeded mistakes caught: 4 of 4/);
});
test('the demo writes the report with --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'kg-'));
  run(['demo', '--out', d]);
  assert.ok(existsSync(join(d, 'knowledge-graph-report.md')));
  assert.match(readFileSync(join(d, 'knowledge-graph-report.md'), 'utf8'), /# Knowledge Graph Report/);
});
test('an unknown command or option is bad input', () => {
  assert.throws(() => run(['nope']), InputError);
  assert.throws(() => run(['demo', '--wat']), InputError);
  assert.throws(() => run(['demo', '--out']), InputError);
});
test('a source that names only one end is a provenance finding, for either end', () => {
  const e0 = g.edges[0]!;
  const only = (sentence: string) => ({ ...g, edges: g.edges.map((e, i) => (i === 0 ? { ...e, sources: [{ doc: 'x', sentence }] } : e)) });
  assert.ok(checkGraph(only(`${e0.from} is mentioned.`)).some((f) => f.rule === 'provenance'));
  assert.ok(checkGraph(only(`${e0.to} is mentioned.`)).some((f) => f.rule === 'provenance'));
});
import { negatedTriples } from '../src/graph.ts';

test('a wrong verb form is not read: a typo or a plural subject is left out', () => {
  assert.equal(buildGraph(doc('Marcus Webb manage the Big Shop.')).edges.length, 0);
  assert.equal(buildGraph(doc('Ann Lee does not manages the Big Shop.')).edges.length, 0);
  assert.equal(buildGraph(doc('Ann Lee does not manage the Big Shop.')).edges.length, 0);
  assert.equal(buildGraph(doc('Ann Lee manages the Big Shop.')).edges.length, 1);
});
test('negated statements are read from the documents, so the check follows the data', () => {
  assert.deepEqual(negatedTriples(), [['Marcus Webb', 'manages', 'North Mill'], ['Priya Nair', 'works at', 'Harbor Depot']]);
  const bad = { ...g, edges: [...g.edges, { from: 'Priya Nair', rel: 'works at', to: 'Harbor Depot', sources: [{ doc: 'x', sentence: 'Priya Nair works at Harbor Depot.' }] }] };
  assert.ok(checkGraph(bad).some((f) => f.rule === 'negation' && /Priya Nair works at Harbor Depot/.test(f.detail)));
});
test('the pronoun rule fires on an edge that starts at a pronoun or at nobody', () => {
  const edge = (from: string) => ({ ...g, edges: [...g.edges, { from, rel: 'manages', to: 'Harbor Depot', sources: [{ doc: 'x', sentence: 'x' }] }] });
  assert.ok(checkGraph(edge('He')).some((f) => f.rule === 'pronoun'));
  assert.ok(checkGraph(edge('')).some((f) => f.rule === 'pronoun'));
});
test('the identity rule fires when two people with one first name become one node', () => {
  const merged = { ...g, nodes: g.nodes.filter((n) => n !== 'Marcus Lee') };
  assert.ok(checkGraph(merged).some((f) => f.rule === 'identity'));
});
test('a pronoun in the very first sentence is left out even when guessing is on', () => {
  const x = buildGraph(doc('He manages the Big Shop.'), 'guess-pronoun');
  assert.equal(x.edges.length, 0);
  assert.match(x.skipped[0]!.reason, /nobody came before/);
});
