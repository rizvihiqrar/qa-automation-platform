// A job whose name is built from a matrix that comes from another job's output cannot be named
// when its run is cancelled early: the matrix never expands, the check is saved under the raw
// text of the name, and the next run never replaces it. Dependabot opens a PR and then labels it,
// and the label event cancels the first run, so every Dependabot PR kept one cancelled check
// ("regression (shard ${{ matrix.shard }}/${{ matrix.total }})") that merge.ps1 refuses.
// Found 2026-12-20 on PRs 247, 251, 252, 254, 255 and 256. A fixed name, or a matrix written out
// in the file, is replaced by the next run like any other job.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** Jobs whose `name:` uses ${{ matrix.* }} while a matrix list is read from another job's output. */
export function dynamicMatrixNames(yaml) {
  const bad = [];
  const jobs = yaml.split(/^ {2}(?=[\w-]+:\s*$)/m);
  for (const job of jobs) {
    const id = job.match(/^([\w-]+):/)?.[1];
    const name = job.match(/^ {4}name: (.+)$/m)?.[1];
    if (id && name && /\$\{\{\s*matrix\./.test(name) && /needs\.[\w-]+\.outputs/.test(job)) bad.push(`${id}: ${name.trim()}`);
  }
  return bad;
}

test('finds a job named from a matrix that another job fills in', () => {
  const yaml = [
    'jobs:',
    '  scope:',
    '    name: scope',
    '  shards:',
    '    name: shards (${{ matrix.shard }}/${{ matrix.total }})',
    '    needs: scope',
    '    strategy:',
    '      matrix:',
    "        shard: ${{ fromJSON(needs.scope.outputs.list) }}",
    '  nospace:',
    '    name: n ${{matrix.x}}',
    '    strategy:',
    '      matrix:',
    '        x: ${{ needs.scope.outputs.list }}',
    '  fixed:',
    '    name: fixed (${{ matrix.package }})',
    '    strategy:',
    '      matrix:',
    '        package: [a, b]',
    '',
  ].join('\n');
  assert.deepEqual(dynamicMatrixNames(yaml), ['shards: shards (${{ matrix.shard }}/${{ matrix.total }})', 'nospace: n ${{matrix.x}}']);
});

for (const file of fs.readdirSync('.github/workflows').filter((f) => /\.ya?ml$/.test(f))) {
  test(`${file}: no job is named from a matrix read from another job's output`, () => {
    assert.deepEqual(dynamicMatrixNames(fs.readFileSync(`.github/workflows/${file}`, 'utf8')), []);
  });
}
