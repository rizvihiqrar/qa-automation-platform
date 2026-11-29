// Keeps the NIST CSF self-assessment true: all 22 categories scored once, every
// score backed by lines that are still there, the pages matching the data. The
// second half puts each kind of mistake into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, after, byFunction, CATEGORIES } from './nist-csf.mjs';

test('the assessment agrees with the repo', () => {
  assert.deepEqual(problems(), []);
});

test('the pages match the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/nist-csf.mjs --write`);
  }
});

test('the sentence under the result counts the categories that moved', () => {
  const data = load();
  const now = after(data);
  const moved = data.categories.filter((c) => now[c.id] !== c.before);
  assert.ok(moved.every((c) => c.before === 0 && now[c.id] === 1));
  assert.equal(data.plan.filter((p) => p.status === 'done').length, 2, 'the sentence says two documents');
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  assert.ok(read('docs/program-management/nist-csf/README.md').includes(`moved ${words[moved.length]} categories from 0 to 1`));
});

test('function scores are plain averages, worked by hand for Govern and Recover', () => {
  const [govern, , , , , recover] = byFunction(load());
  assert.deepEqual([govern.count, govern.before, govern.after], [6, 4 / 6, 1]);
  assert.deepEqual([recover.count, recover.before, recover.after], [2, 0.5, 1]);
  assert.equal(CATEGORIES.length, 22);
});

test('an open plan item changes no score; a done one goes up one step and never past 2', () => {
  const data = load();
  data.plan = [
    { id: 'X', status: 'open', raises: ['GV.PO'] },
    { id: 'Y', status: 'done', raises: ['ID.IM', 'GV.OV', 'RS.MA', 'RS.AN'] },
    { id: 'Z', status: 'done', raises: ['GV.OV', 'RS.MA'] },
  ];
  const now = after(data);
  assert.deepEqual([now['GV.PO'], now['ID.IM'], now['GV.OV'], now['RS.MA'], now['RS.AN']], [0, 3, 2, 2, 2]);
});

test('every open plan item can be marked done once it has its files', () => {
  const open = load().plan.filter((p) => p.status === 'open');
  assert.ok(open.length > 0);
  for (const { id } of open) {
    const data = load();
    Object.assign(data.plan.find((p) => p.id === id), { status: 'done', files: [{ file: 'SECURITY.md', quote: '## Who is responsible' }] });
    assert.deepEqual(problems(data), [], id);
  }
});

test('every score above 0 links to something on the page', () => {
  const [readme] = Object.values(pages());
  const rows = readme.detail.split('\n').slice(2).map((line) => line.split(' | '));
  assert.equal(rows.length, 22);
  for (const [name, , now, evidence] of rows) if (Number(now) > 0) assert.match(evidence, /\]\(/, name);
});

const broken = (change) => {
  const data = load();
  change(data, (id) => data.categories.find((c) => c.id === id), (id) => data.plan.find((p) => p.id === id));
  return problems(data).join('\n');
};

const CASES = [
  ['a missing category', (d) => { d.categories.pop(); }, /RC\.CO: must be scored exactly once/],
  ['a category scored twice', (d, c) => { d.categories.push(structuredClone(c('GV.OC'))); }, /GV\.OC: must be scored exactly once/],
  ['a made-up category', (d, c) => { c('GV.OC').id = 'GV.XX'; }, /GV\.XX: not a CSF 2\.0 category/],
  ['a score out of range', (d, c) => { c('PR.AA').before = 4; }, /PR\.AA: score must be 0 to 3/],
  ['a score with no evidence', (d, c) => { delete c('GV.SC').evidence; }, /GV\.SC: scored 2, so it needs evidence/],
  ['a 3 with no check', (d, c) => { delete c('PR.AA').check; }, /PR\.AA: scored 3, so it needs the automatic check/],
  ['evidence on a 0', (d, c) => { c('GV.PO').evidence = c('GV.SC').evidence; }, /GV\.PO: scored 0, so it can cite nothing/],
  ['a gap left out', (d, c) => { delete c('DE.CM').gap; }, /DE\.CM: below 3, so it needs its gap/],
  ['evidence that has gone', (d, c) => { c('PR.PS').evidence[0].quote = 'USER root'; }, /PR\.PS: "USER root" is no longer in/],
  ['a finished item raising a score that was not lowest', (d, c, p) => { p('CSF-1').raises.push('RS.AN'); }, /CSF-1: raises RS\.AN, which was not among the lowest/],
  ['a finished item with no files', (d, c, p) => { p('CSF-2').files = []; }, /CSF-2: done, so it needs the files/],
  ['a policy that lost its reporting section', (d, c, p) => { p('CSF-1').files[0].quote = '## Reporting by post'; }, /CSF-1: "## Reporting by post" is no longer in SECURITY\.md/],
  ['a plan item with another status', (d, c, p) => { p('CSF-3').status = 'started'; }, /every item is done or open/],
  ['a cited test that is gone', (d, c) => { c('PR.IR').check.title = 'RS-99 nothing'; }, /PR\.IR: no test titled/],
  ['a claim whose test is gone', (d) => { d.claims[0].test.title = 'OW-A07-99'; }, /claim "A token signed.*no test titled/],
];

for (const [name, change, expected] of CASES) {
  test(`reports ${name}`, () => {
    assert.match(broken(change), expected);
  });
}
