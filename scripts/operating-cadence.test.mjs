// Keeps the operating cadence page true: the checklist finds exactly the faults put
// into the sample, every gate's CI job is still there and the page matches the data.
// The second half puts each kind of mistake into a copy and checks it is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, replaceBlocks } from './doc-blocks.mjs';
import { load, problems, pages, findings, evidenceProblem, RULES } from './operating-cadence.mjs';

test('the sample agrees with its seeded faults and with the repo', () => {
  assert.deepEqual(problems(), []);
});

test('the page matches the data', () => {
  for (const [rel, blocks] of Object.entries(pages())) {
    assert.equal(read(rel), replaceBlocks(read(rel), blocks), `${rel}: run node scripts/operating-cadence.mjs --write`);
  }
});

test('the sample has 2 of 14 decisions without a record and 2 of 9 gates without evidence', () => {
  const data = load();
  const ids = (rule) => findings(data).filter((f) => f.rule === rule).map((f) => f.item);
  assert.deepEqual(ids('R5'), ['D-05', 'D-09']);
  assert.deepEqual(ids('R7'), ['G8', 'G9']);
  assert.deepEqual([data.decisions.length, data.gates.length], [14, 9]);
});

// Each rule on a clean copy: remove the seeded faults, break one thing, and only
// that rule names that item.
function clean() {
  const data = load();
  const bad = new Set(data.seeded.map((s) => s.item));
  data.decisions = data.decisions.filter((d) => !bad.has(d.id));
  data.gates = data.gates.filter((g) => !bad.has(g.id));
  data.seeded = [];
  return data;
}

test('without the seeded faults the checklist finds nothing', () => {
  assert.deepEqual(problems(clean()), []);
});

const CASES = [
  ['R1', 'F1', (d) => { d.forums[0].chair = ' '; }],
  ['R1', 'F1', (d) => { d.forums[0].record = ''; }],
  ['R1', 'F1', (d) => { d.forums[0].every = ''; }],
  ['R2', 'scope', (d) => { d.forums[1].decides.push('scope'); }],
  ['R2', 'new-kind', (d) => { d.types.push('new-kind'); }],
  ['R3', 'D-01', (d) => { d.decisions[0].owner = ''; }],
  ['R4', 'D-01', (d) => { d.decisions[0].forum = 'F4'; }],
  ['R5', 'D-01', (d) => { delete d.decisions[0].record; }],
  ['R6', 'G1', (d) => { d.gates[0].exit = ''; }],
  ['R6', 'G1', (d) => { d.gates[0].entry = ''; }],
  ['R6', 'G1', (d) => { d.gates[0].owner = ''; }],
  ['R7', 'G1', (d) => { delete d.gates[0].evidence; }],
];

for (const [i, [rule, item, change]] of CASES.entries()) {
  test(`case ${i + 1}: ${rule} finds ${item}`, () => {
    const data = clean();
    change(data);
    assert.deepEqual(findings(data).filter((f) => f.item === item && f.rule === rule), [{ item, rule }]);
    assert.match(problems(data).join('\n'), new RegExp(`${item} ${rule}: found`));
  });
}

test('every rule has a case', () => {
  assert.deepEqual([...new Set(CASES.map((c) => c[0]))], RULES.map((r) => r.id));
});

const broken = (change) => {
  const data = load();
  change(data);
  return problems(data).join('\n');
};

test('reports a seeded fault the checklist no longer finds', () => {
  assert.match(broken((d) => { d.decisions[4].record = 'Decision log'; }), /D-05 R5: put in on purpose/);
});

test('reports a CI job that has gone, a repeated ID, an unknown kind and an unknown forum', () => {
  assert.match(broken((d) => { d.gates[4].evidence.row = '{ package: no-such }'; }), /G5: .*is on 0 lines/);
  assert.match(broken((d) => { d.decisions[1].id = 'D-01'; }), /D-01: used twice/);
  assert.match(broken((d) => { d.decisions[0].type = 'hiring'; }), /D-01: unknown kind/);
  assert.match(broken((d) => { d.decisions[0].forum = 'F9'; }), /D-01: unknown forum F9/);
});

const ci = read('.github/workflows/ci.yml');
// Every cited line, removed or commented out in a copy of ci.yml, is reported for its gate.
for (const gate of load().gates.filter((g) => g.evidence)) {
  const { job, row } = gate.evidence;
  const squash = (line) => line.replace(/\s+/g, ' ').trim();
  const lines = ci.split('\n');
  const at = lines.findIndex((l) => (job ? l.trimEnd() === `  ${job}:` : squash(l) === `- ${row}`));
  test(`${gate.id}: its line removed, commented out or doubled is reported`, () => {
    assert.ok(at > -1);
    const changed = (...to) => lines.toSpliced(at, 1, ...to).join('\n');
    for (const copy of [changed(), changed(`# ${lines[at]}`), changed(lines[at], lines[at])]) {
      assert.match(evidenceProblem(gate.evidence, () => copy), /lines of .*ci\.yml, not 1/);
    }
    assert.equal(evidenceProblem(gate.evidence, () => ci), null);
  });
}

test('evidence with no job or row, or in a missing file, is reported', () => {
  assert.match(evidenceProblem({ file: '.github/workflows/ci.yml' }), /needs a file and a job/);
  assert.match(evidenceProblem({ file: 'no/such.yml', job: 'x' }), /does not exist/);
});

test('a forum that lists nothing it decides is reported under R1, not a crash', () => {
  const data = clean();
  delete data.forums[0].decides;
  assert.ok(findings(data).some((f) => f.item === 'F1' && f.rule === 'R1'));
  assert.ok(pages(data));
});

test('no dated record is older than its decision', () => {
  for (const d of load().decisions.filter((x) => x.record)) {
    assert.equal(d.record.match(/\d{4}-\d{2}-\d{2}$/)?.[0], d.date, d.id);
  }
});
