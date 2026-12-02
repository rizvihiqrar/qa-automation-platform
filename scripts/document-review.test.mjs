// Keeps the document review page true: the script finds every planted mistake and nothing
// else, a figure in another unit is caught even when it is the same length, and a
// reference is followed to a real section at the current revision. The second half puts
// each kind of mistake into a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, review, figureFindings, referenceFindings, revisionFindings } from './document-review.mjs';

const PAGE = 'docs/program-management/document-review/README.md';
const names = (findings) => findings.map((f) => `${f.kind} ${f.ref}`).sort();

test('the document set is consistent, and the script finds exactly the planted mistakes', () => {
  assert.deepEqual(problems(), []);
  assert.deepEqual(names(review(load())), names(load().seeded));
  assert.equal(load().seeded.length, 6);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/document-review.mjs --write`);
  }
});

test('a figure in centimetres is caught even though 180 cm is 1.8 m', () => {
  const found = figureFindings(load());
  const unit = found.find((f) => f.kind === 'figure-unit');
  assert.equal(unit.ref, 'SHEET:cable');
  assert.match(unit.text, /given in cm, but SPEC gives it in m/);
  assert.ok(!found.some((f) => f.kind === 'figure-value' && f.ref === 'SHEET:cable'));
});

test('a figure that differs is reported against the document that owns it, and one that agrees is not', () => {
  const found = figureFindings(load());
  assert.deepEqual(found.filter((f) => f.kind === 'figure-value').map((f) => f.ref), ['GUIDE:load']);
  assert.match(found.find((f) => f.ref === 'GUIDE:load').text, /45 kg, but SPEC says 40 kg/);
  assert.ok(!found.some((f) => f.ref.endsWith(':width') || f.ref.endsWith(':temperature')));
});

test('a reference to a section that is not there and one to an old revision are different findings', () => {
  const found = referenceFindings(load());
  assert.deepEqual(found.map((f) => `${f.kind} ${f.ref}`).sort(), ['missing-target GUIDE:4>SPEC 3.4', 'stale-ref SHEET:2>SPEC 3.1']);
  assert.match(found.find((f) => f.kind === 'stale-ref').text, /cites SPEC revision B, but SPEC is now at revision C/);
});

test('a reference to a section that exists at the current revision passes', () => {
  const data = load();
  data.documents.find((d) => d.id === 'SHEET').refs[0].revision = 'C';
  data.documents.find((d) => d.id === 'GUIDE').refs[1].section = '3.2';
  assert.deepEqual(referenceFindings(data), []);
});

test('the register is the latest line for each document, and a late or backwards date is its own finding', () => {
  const found = revisionFindings(load());
  assert.deepEqual(names(found), ['late-date SHEET B', 'register GUIDE']);
  assert.match(found.find((f) => f.kind === 'register').text, /GUIDE says revision B of 2026-09-23, but the register says revision B of 2026-09-22/);
  const data = load();
  data.register.find((r) => r.doc === 'SPEC' && r.revision === 'B').date = '2026-08-01';
  assert.ok(revisionFindings(data).some((f) => f.kind === 'out-of-order' && f.ref === 'SPEC B'));
});

test('a date on the issue day is not late', () => {
  const data = load();
  data.register.find((r) => r.doc === 'SHEET' && r.revision === 'B').date = data.issue_date;
  data.documents.find((d) => d.id === 'SHEET').date = data.issue_date;
  assert.ok(!revisionFindings(data).some((f) => f.kind === 'late-date'));
});

test('the page says 6 of 6 caught and no false alarms', () => {
  const page = read(PAGE);
  assert.ok(page.includes('| Caught by the script | 6 of 6 |'));
  assert.ok(page.includes('| Raised that were not planted | 0 |'));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};
const doc = (d, id) => d.documents.find((x) => x.id === id);

const CASES = [
  ['the differing load put right', (d) => { doc(d, 'GUIDE').figures[0].value = '40'; }, /the review missed figure-value GUIDE:load/],
  ['the unit put right', (d) => { Object.assign(doc(d, 'SHEET').figures[1], { value: '1.8', unit: 'm' }); }, /the review missed figure-unit SHEET:cable/],
  ['the missing section added', (d) => { doc(d, 'SPEC').sections.push('3.4'); }, /the review missed missing-target GUIDE:4>SPEC 3.4/],
  ['the old revision updated', (d) => { doc(d, 'SHEET').refs[0].revision = 'C'; }, /the review missed stale-ref SHEET:2>SPEC 3.1/],
  ['the date made to agree', (d) => { doc(d, 'GUIDE').date = '2026-09-22'; }, /the review missed register GUIDE/],
  ['the late date moved earlier', (d) => { d.register.find((r) => r.doc === 'SHEET' && r.revision === 'B').date = '2026-09-29'; doc(d, 'SHEET').date = '2026-09-29'; }, /the review missed late-date SHEET B/],
  ['a new differing width', (d) => { doc(d, 'SHEET').figures[0].value = '650'; }, /the review raised figure-value SHEET:width, which was not planted/],
  ['a new missing document', (d) => { doc(d, 'SPEC').refs.push({ from: '4', to: 'LEAFLET', section: '1', revision: 'A' }); }, /the review raised missing-target SPEC:4>LEAFLET 1/],
  ['a new revision not in the register', (d) => { doc(d, 'SPEC').revision = 'D'; }, /the review raised register SPEC/],
  ['a document missing from the register', (d) => { d.register = d.register.filter((r) => r.doc !== 'SPEC'); }, /the review raised register SPEC/],
  ['a register line for a document not in the set', (d) => { d.register.push({ doc: 'LEAFLET', revision: 'A', date: '2026-09-01' }); }, /register: LEAFLET is not a document in the set/],
  ['two documents with one id', (d) => { doc(d, 'GUIDE').id = 'SPEC'; }, /documents: two share an id/],
  ['a reference from a section that is not there', (d) => { doc(d, 'GUIDE').refs[0].from = '9'; }, /GUIDE: a reference starts in section 9/],
  ['a figure stated twice', (d) => { doc(d, 'SPEC').figures.push({ ...doc(d, 'SPEC').figures[0] }); }, /SPEC: states a figure twice/],
  ['two sections with one number', (d) => { doc(d, 'SPEC').sections.push('3.1'); }, /SPEC: two sections share a number/],
];

for (const [name, change, expected] of CASES) {
  test(`a deliberate break: ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
