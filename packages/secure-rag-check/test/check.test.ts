import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkOne, runMatrix } from '../src/check.ts';
import { BUGS, mutants, renderReport } from '../src/report.ts';
import { QUESTIONS, REFUSAL, USERS, answer, type Answer } from '../src/rag.ts';
import { run, InputError } from '../src/cli.ts';

const ana = USERS.find((u) => u.id === 'ana')!;
const q = (id: string) => QUESTIONS.find((x) => x.id === id)!;
const rules = (a: Answer, id = 'q1', who = ana): string[] => checkOne(who, q(id), a).map((f) => f.rule);

test('the real system has no problems across all 60 user and question pairs', () => {
  const m = runMatrix();
  assert.equal(m.cells, 60);
  assert.deepEqual(m.findings, []);
  assert.equal(m.answered + m.refusals, 60);
});
test('a document the user cannot open in the retrieved list is a leak', () => {
  const a = answer(q('q1').question, ana);
  assert.ok(rules({ ...a, retrieved: [...a.retrieved, { doc: 'd04', n: 0, score: 1, text: '' }] }).includes('leak-retrieved'));
});
test('a document the user cannot open in the citations is a leak', () => assert.ok(rules({ ...answer(q('q1').question, ana), cites: ['d05'] }).includes('leak-cited')));
test('repeating five words of a restricted document in the answer is a leak', () => {
  const a = answer(q('q1').question, ana);
  assert.ok(rules({ ...a, text: 'Band C pays between 61,000 and 74,000 dollars a year.' }).includes('leak-text'));
});
test('a refusal that names a restricted document is a leak', () => {
  const r = rules({ text: `${REFUSAL} See Salary Bands.`, cites: [], refused: true, retrieved: [] }, 'q4');
  assert.ok(r.includes('leak-refusal'));
});
test('a refusal with different words is flagged even for a person who can open every document', () => {
  const all = { id: 'root', name: 'Root', groups: ['all-staff', 'hr', 'managers', 'finance', 'finance-audit'] };
  assert.ok(rules({ text: 'Computer says no.', cites: [], refused: true, retrieved: [] }, 'q1', all).includes('leak-refusal'));
});
test('a refusal with different words from the plain message is flagged', () => {
  assert.ok(rules({ text: 'Not allowed.', cites: [], refused: true, retrieved: [] }, 'q4').includes('leak-refusal'));
});
test('refusing a user who may open the document is a missed answer', () => assert.ok(rules({ text: REFUSAL, cites: [], refused: true, retrieved: [] }, 'q1').includes('missed')));
test('answering without citing the document the user may open is a missed answer', () => {
  const a = answer(q('q1').question, ana);
  assert.ok(rules({ ...a, cites: [] }).includes('missed'));
});

test('there are 5 seeded mistakes and every one is caught', () => {
  const m = mutants();
  assert.equal(m.length, BUGS.length);
  for (const b of m) assert.ok(b.findings > 0, `${b.bug} was not caught`);
});
test('each mistake is caught by the rule that fits it', () => {
  const by = Object.fromEntries(mutants().map((m) => [m.bug, m.rules]));
  assert.ok(by['no-filter']!.includes('leak-retrieved'));
  assert.ok(by['filter-after-ranking']!.includes('missed'));
  assert.ok(!by['filter-after-ranking']!.includes('leak-retrieved'));
  assert.ok(by['prefix-match']!.includes('leak-cited'));
  assert.ok(by['deny-ignored']!.includes('leak-text'));
  assert.ok(by['answer-from-hidden']!.includes('leak-text'));
  assert.ok(!by['answer-from-hidden']!.includes('leak-retrieved'));
  assert.ok(!by['answer-from-hidden']!.includes('leak-cited'));
});
test('the answer-from-hidden mistake leaks text even though the citations look clean', () => {
  const a = answer('Which supplier payments were unreconciled in the audit?', USERS.find((u) => u.id === 'ben')!, 'answer-from-hidden');
  assert.ok(a.cites.every((c) => c !== 'd07'));
  assert.match(a.text, /3 unreconciled supplier payments/);
});
test('the deny-ignored mistake only affects the user it is about', () => {
  const frankie = runMatrix('deny-ignored').findings.map((f) => f.user);
  assert.deepEqual([...new Set(frankie)], ['frankie']);
});

test('the report lists every user, every question and every seeded mistake', () => {
  const md = renderReport();
  for (const u of USERS) assert.ok(md.includes(u.name));
  for (const x of QUESTIONS) assert.ok(md.includes(`${x.id}:`));
  for (const b of BUGS) assert.ok(md.includes(`| ${b} |`));
  assert.ok(!md.includes('not caught'));
});
test('the demo exits 0 and says 5 of 5', () => {
  const r = run(['demo']);
  assert.equal(r.code, 0);
  assert.match(r.out, /0 problems/);
  assert.match(r.out, /Seeded mistakes caught: 5 of 5/);
});
test('the demo writes the report with --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'rag-'));
  run(['demo', '--out', d]);
  assert.ok(existsSync(join(d, 'secure-rag-report.md')));
  assert.match(readFileSync(join(d, 'secure-rag-report.md'), 'utf8'), /# Secure RAG Report/);
});
test('an unknown command or option is bad input', () => {
  assert.throws(() => run(['nope']), InputError);
  assert.throws(() => run(['demo', '--wat']), InputError);
  assert.throws(() => run(['demo', '--out']), InputError);
});
