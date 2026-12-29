import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { PKG } from '../src/paths.ts';
import { ancestors, checkWorkflow, formatFindings, parseWorkflow, WORKFLOW_RULES } from '../src/workflow.ts';

const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
const REAL = read('workflow/release.yml');
const failing = (text: string): string[] => checkWorkflow(text).filter((f) => !f.pass).map((f) => f.id);
const swap = (from: string | RegExp, to: string): string => {
  const out = REAL.replace(from, to);
  assert.notEqual(out, REAL, `nothing replaced for ${String(from)}`);
  return out;
};

describe('parseWorkflow', () => {
  test('finds the five jobs in order, with their needs', () => {
    const wf = parseWorkflow(REAL);
    assert.deepEqual(wf.jobs.map((j) => [j.name, j.needs]), [['build', []], ['test', ['build']], ['scan', ['build']], ['gate', ['build', 'test', 'scan']], ['deploy', ['gate']]]);
  });
  test('reads the top-level keys and the on block', () => {
    const wf = parseWorkflow(REAL);
    assert.equal(wf.top['name'], 'Release');
    assert.ok(wf.blocks['on']!.some((l) => l.includes('workflow_dispatch')));
  });
  test('reads needs written as a single name, a list on one line, and a block list', () => {
    const wf = parseWorkflow('jobs:\n  a:\n    needs: x\n  b:\n    needs: [x, "y"]\n  c:\n    needs:\n      - x\n      - y\n    runs-on: z\n');
    assert.deepEqual(wf.jobs.map((j) => j.needs), [['x'], ['x', 'y'], ['x', 'y']]);
    assert.equal(wf.jobs[2]!.fields['runs-on'], 'z');
  });
  test('ignores comments and tolerates CRLF', () => {
    const wf = parseWorkflow('# top\r\njobs:\r\n  a: # note\r\n    needs: [b] # why\r\n');
    assert.deepEqual(wf.jobs.map((j) => [j.name, j.needs]), [['a', ['b']]]);
  });
  test('ancestors follow needs through other jobs and do not loop', () => {
    const wf = parseWorkflow('jobs:\n  a:\n    needs: [b]\n  b:\n    needs: [c]\n  c:\n    needs: [a]\n');
    assert.deepEqual([...ancestors(wf, 'a')].sort(), ['a', 'b', 'c']);
  });
});

describe('the real workflow', () => {
  test('passes all seven rules', () => {
    const findings = checkWorkflow(REAL);
    assert.equal(findings.length, 7);
    assert.deepEqual(findings.map((f) => f.id), WORKFLOW_RULES.map((r) => r.id));
    assert.deepEqual(failing(REAL), []);
  });
  test('formats a line per rule and a total', () => {
    const lines = formatFindings(checkWorkflow(REAL)).split('\n');
    assert.equal(lines.length, 8);
    assert.equal(lines.at(-1), '7 of 7 passed');
  });
  test('the deploy job only runs on main', () => assert.match(REAL, /if: github\.ref == 'refs\/heads\/main'/));
});

describe('each rule fails when its habit is dropped, and only that rule', () => {
  test('WF-1: no permissions block, write-all, or a write scope', () => {
    assert.deepEqual(failing(swap(/permissions:\n  contents: read\n/, '')), ['WF-1']);
    assert.deepEqual(failing(swap(/permissions:\n  contents: read\n/, 'permissions: write-all\n')), ['WF-1']);
    assert.deepEqual(failing(swap('contents: read', 'contents: read\n  packages: write')), ['WF-1']);
    assert.deepEqual(failing(swap('contents: read', 'issues: read')), ['WF-1']);
  });
  test('WF-1 accepts read-all', () => assert.deepEqual(failing(swap(/permissions:\n  contents: read\n/, 'permissions: read-all\n')), []));
  test('WF-2: a branch, no version, or latest', () => {
    for (const ref of ['actions/checkout@main', 'actions/checkout@master', 'actions/checkout', 'actions/checkout@latest']) {
      assert.deepEqual(failing(swap('actions/checkout@v4', ref)), ['WF-2'], ref);
    }
  });
  test('WF-2 accepts a full commit hash and a local action', () => {
    assert.deepEqual(failing(swap('actions/checkout@v4', 'actions/checkout@' + 'a'.repeat(40))), []);
    assert.deepEqual(failing(swap('actions/checkout@v4', './.github/actions/mine')), []);
  });
  test('WF-3: deploy does not need the gate, directly or through another job', () => {
    assert.deepEqual(failing(swap('needs: [gate]', 'needs: [build]')), ['WF-3']);
    assert.deepEqual(failing(swap('needs: [gate]', 'needs: [test]')), ['WF-3']);
  });
  test('WF-3 accepts reaching the gate through another job', () => {
    const text = swap('  deploy:\n', '  approve:\n    needs: [gate]\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps:\n      - run: echo ok\n\n  deploy:\n').replace('needs: [gate]\n    if:', 'needs: [approve]\n    if:');
    assert.deepEqual(failing(text), []);
  });
  test('WF-4: the gate must wait for each of build, test and scan', () => {
    for (const [from, to] of [['needs: [build, test, scan]', 'needs: [build, test]'], ['needs: [build, test, scan]', 'needs: [build, scan]'], ['needs: [build, test, scan]', 'needs: [test, scan]']] as const) {
      assert.deepEqual(failing(swap(from, to)), from === 'needs: [build, test, scan]' && to === 'needs: [test, scan]' ? [] : ['WF-4'], to);
    }
  });
  test('WF-5: no environment, no concurrency group, or a cancelling group', () => {
    assert.deepEqual(failing(swap('    environment: staging\n', '')), ['WF-5']);
    assert.deepEqual(failing(swap(/    concurrency:\n      group: deploy-staging\n      cancel-in-progress: false\n/, '')), ['WF-5']);
    assert.deepEqual(failing(swap('cancel-in-progress: false', 'cancel-in-progress: true')), ['WF-5']);
  });
  test('WF-6: pull_request_target', () => {
    assert.deepEqual(failing(swap('workflow_dispatch:', 'workflow_dispatch:\n  pull_request_target:')), ['WF-6']);
    assert.deepEqual(failing(swap('on:\n  push:', 'on:\n  pull_request_target:\n  push:')), ['WF-6']);
  });
  test('WF-7: a job with no timeout, and a printed secret', () => {
    assert.deepEqual(failing(swap('    needs: [build]\n    timeout-minutes: 10\n', '    needs: [build]\n')), ['WF-7']);
    assert.deepEqual(failing(swap('      - run: node $PIPELINE deploy', '      - run: echo ${{ secrets.TOKEN }}\n      - run: node $PIPELINE deploy')), ['WF-7']);
  });
  test('a missing deploy or gate job fails the rules that need it', () => {
    const noDeploy = failing('permissions:\n  contents: read\njobs:\n  gate:\n    needs: [build, test, scan]\n    timeout-minutes: 5\n');
    assert.ok(noDeploy.includes('WF-3') && noDeploy.includes('WF-5'));
    const noGate = failing('permissions:\n  contents: read\njobs:\n  deploy:\n    timeout-minutes: 5\n');
    assert.ok(noGate.includes('WF-3') && noGate.includes('WF-4'));
  });
});

describe('WF-3 and the ways to get round it', () => {
  test('if: always() or failure() on deploy lets it run after a failed gate', () => {
    for (const cond of ['always()', '${{ always() }}', '!cancelled()', 'failure()']) {
      assert.deepEqual(failing(swap("if: github.ref == 'refs/heads/main'", `if: ${cond}`)), ['WF-3'], cond);
    }
  });
  test('continue-on-error: true on the gate job or on a job before it lets a failure pass', () => {
    assert.deepEqual(failing(swap('  gate:\n    runs-on: ubuntu-latest\n', '  gate:\n    runs-on: ubuntu-latest\n    continue-on-error: true\n')), ['WF-3']);
    assert.deepEqual(failing(swap('  test:\n    runs-on: ubuntu-latest\n', '  test:\n    runs-on: ubuntu-latest\n    continue-on-error: true\n')), ['WF-3']);
  });
  test('a job that is not before deploy may continue on error', () => {
    const text = swap('  deploy:\n', '  notify:\n    runs-on: ubuntu-latest\n    continue-on-error: true\n    timeout-minutes: 5\n    steps:\n      - run: echo hi\n\n  deploy:\n');
    assert.deepEqual(failing(text), []);
  });
  test('a block list at the same indent as needs is read', () => {
    const wf = parseWorkflow('jobs:\n  a:\n    needs:\n    - x\n    - y\n    runs-on: z\n');
    assert.deepEqual(wf.jobs[0]!.needs, ['x', 'y']);
    assert.equal(wf.jobs[0]!.fields['runs-on'], 'z');
  });
  test('WF-2 wants a version or a hash: a branch name such as release is not one', () => {
    assert.deepEqual(failing(swap('actions/checkout@v4', 'actions/checkout@release')), ['WF-2']);
    assert.deepEqual(failing(swap('actions/checkout@v4', 'actions/checkout@v4.2.1')), []);
  });
  test('WF-2 counts only real uses: lines, not the word in a run command', () => {
    const text = swap('      - run: node $PIPELINE build --work work', '      - run: echo "uses: made/up@main"\n      - run: node $PIPELINE build --work work');
    assert.deepEqual(failing(text), []);
    assert.match(checkWorkflow(text).find((f) => f.id === 'WF-2')!.detail, /^21 actions pinned/);
  });
});

describe('the seeded workflow', () => {
  test('fails exactly WF-1, 2, 3, 5, 6 and 7 and keeps WF-4', () => {
    assert.deepEqual(failing(read('examples/release.seeded.yml')), ['WF-1', 'WF-2', 'WF-3', 'WF-5', 'WF-6', 'WF-7']);
  });
});
