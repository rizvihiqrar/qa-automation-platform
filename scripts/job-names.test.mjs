// A matrix read from another job's output cannot be named when its run is cancelled early: the
// matrix never expands, the job is saved under its base name, and the next run never replaces it,
// because the next run's checks are named with the matrix values ("regression (shard 1)").
// Dependabot opens a PR and then labels it, and the label event cancels the first run, so every
// Dependabot PR kept one cancelled check that merge.ps1 refuses. Found 2026-12-20 on PRs 247, 251,
// 252, 254, 255 and 256; a fixed name did not help, and it came back on 272 and 273 (2026-12-22).
// A matrix written out in the file is expanded before the run starts, so the next run replaces it
// like any other job. Skip a shard with the job's own `if:` instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** Jobs whose `strategy.matrix` reads another job's output, however the job is named. */
export function dynamicMatrixJobs(yaml) {
  const bad = [];
  const jobs = yaml.split(/^ {2}(?=[\w-]+:\s*$)/m);
  for (const job of jobs) {
    const id = job.match(/^([\w-]+):/)?.[1];
    const matrix = job.match(/^ {6}matrix:\n((?: {8,}.*\n?)*)/m)?.[1] ?? '';
    if (id && /needs\.[\w-]+\.outputs/.test(matrix)) bad.push(id);
  }
  return bad;
}

test('finds a job whose matrix is read from another job, named or not', () => {
  const yaml = [
    'jobs:',
    '  scope:',
    '    name: scope',
    '  shards:',
    '    name: shards (${{ matrix.shard }})',
    '    needs: scope',
    '    strategy:',
    '      matrix:',
    "        shard: ${{ fromJSON(needs.scope.outputs.list) }}",
    '  fixedname:',
    '    name: fixed',
    '    strategy:',
    '      matrix:',
    '        x: ${{ needs.scope.outputs.list }}',
    '  written:',
    '    name: written (${{ matrix.package }})',
    '    needs: scope',
    '    strategy:',
    '      matrix:',
    '        package: [a, b]',
    '    env:',
    '      GREP: ${{ needs.scope.outputs.grep }}',
    '',
  ].join('\n');
  assert.deepEqual(dynamicMatrixJobs(yaml), ['shards', 'fixedname']);
});

for (const file of fs.readdirSync('.github/workflows').filter((f) => /\.ya?ml$/.test(f))) {
  test(`${file}: no job's matrix is read from another job's output`, () => {
    assert.deepEqual(dynamicMatrixJobs(fs.readFileSync(`.github/workflows/${file}`, 'utf8')), []);
  });
}
