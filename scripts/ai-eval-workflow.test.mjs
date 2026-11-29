// The AI generator eval writes tests with a model and then runs them. The job that
// holds the API key must only generate, and the job that runs the tests must be a
// separate one (a separate runner) that has no secret and no repository token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ai-eval.yml'), 'utf8').replace(/\r\n/g, '\n');

const GENERATE = 'run: npm run eval -- --generate --label "$LABEL"';

// Comment lines dropped; { head, jobs: { name: text } } split at the two-space keys under jobs:.
function split(yaml) {
  const code = yaml.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
  const [head, body = ''] = code.split(/\njobs:\n/);
  const jobs = {};
  let name = null;
  for (const line of body.split('\n')) {
    const key = line.match(/^ {2}([\w-]+):\s*$/);
    if (key) { name = key[1]; jobs[name] = ''; } else if (name) jobs[name] += `${line}\n`;
  }
  return { code, head, jobs };
}

// Every line a shell would run: the rest of a "run:" line, or the indented block under "run: |".
export function scriptLines(code) {
  const out = [];
  const lines = code.split('\n');
  lines.forEach((line, i) => {
    const run = line.match(/^(\s*(?:- )?)run:\s*(.*)$/);
    if (!run) return;
    if (!/^[|>]/.test(run[2])) { out.push(run[2]); return; }
    for (const next of lines.slice(i + 1)) {
      if (next.trim() && next.search(/\S/) <= run[1].length) break;
      out.push(next);
    }
  });
  return out;
}

// Any expression or key that hands a job a secret or the repository token.
const SECRET = /\$\{\{[^}]*\b(secrets|github\.token)\b[^}]*\}\}|secrets:\s*inherit/;

export function problems(yaml) {
  const out = [];
  const { code, head, jobs } = split(yaml);
  if (Object.keys(jobs).join() !== 'generate,score') out.push('expected two jobs, generate and score');
  const { generate = '', score = '' } = jobs;

  if ((code.match(new RegExp(SECRET, 'g')) ?? []).length !== 1) out.push('expected exactly one use of a secret or token in the workflow');
  if (SECRET.test(head) || SECRET.test(score)) out.push('a secret reaches the whole workflow or the job that runs the tests');

  const steps = generate.split(/\n {6}- /);
  const holding = steps.filter((s) => SECRET.test(s));
  if (holding.length !== 1 || !holding[0].split('\n').some((l) => l.trim() === GENERATE)) {
    out.push('the step with the API key must run the generate command and nothing else');
  }
  if (scriptLines(generate).some((l) => /--score|playwright/.test(l))) out.push('the job with the API key runs the tests or can');
  if (!/\n {4}needs: generate\n/.test(`\n${score}`)) out.push('score must wait for generate');
  if (!scriptLines(score).some((l) => /--score "eval\/runs\/\$LABEL"/.test(l))) out.push('no step scores the run');

  const checkouts = code.match(/uses: actions\/checkout@/g) ?? [];
  const closed = code.match(/uses: actions\/checkout@\S+\n\s+with:\n\s+persist-credentials: false/g) ?? [];
  if (!checkouts.length || checkouts.length !== closed.length) out.push('a checkout leaves the repository token in .git');
  if ((code.match(/permissions:/g) ?? []).length !== 1 || !/\npermissions:\n {2}contents: read\n(?! {2})/.test(code)) {
    out.push('permissions must be one block, contents: read and nothing else');
  }
  if (scriptLines(code).some((l) => l.includes('${{'))) out.push('an expression is pasted into a script');
  return out;
}

test('the eval workflow keeps the API key away from the tests it runs', () => {
  assert.deepEqual(problems(workflow), []);
});

const SCORE_STEP = '      - name: Score\n';
const KEY = '${{ secrets.ANTHROPIC_API_KEY }}';

// [what is broken, text to replace, replacement, what is reported]
const BREAKS = [
  ['one job again', '  score:\n    needs: generate\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    defaults:\n      run:\n        working-directory: packages/ai-test-generator\n    steps:\n', '', /expected two jobs/],
  ['scoring added to the generate command', GENERATE, `${GENERATE} && npm run eval -- --score "eval/runs/$LABEL"`, /nothing else/],
  ['a block that also runs the tests', GENERATE, 'run: |\n          npm run eval -- --generate --label "$LABEL"\n          npx playwright test', /runs the tests or can/],
  ['the key given to the whole workflow', '  LABEL: ${{ inputs.label }}', `  LABEL: \${{ inputs.label }}\n  KEY: ${KEY}`, /whole workflow or the job/],
  ['the key given to the scoring step', SCORE_STEP, `${SCORE_STEP}        env:\n          K: ${KEY}\n`, /exactly one use/],
  ['the key in bracket form', SCORE_STEP, `${SCORE_STEP}        env:\n          K: \${{ secrets['ANTHROPIC_API_KEY'] }}\n`, /job that runs the tests/],
  ['the repository token given to the tests', SCORE_STEP, `${SCORE_STEP}        env:\n          GH_TOKEN: \${{ github.token }}\n`, /job that runs the tests/],
  ['every secret inherited', '    needs: generate\n', '    needs: generate\n    secrets: inherit\n', /exactly one use/],
  ['score not waiting', '    needs: generate\n', '', /wait for generate/],
  ['no scoring step', 'run: npm run eval -- --score "eval/runs/$LABEL" --label "$LABEL"', 'run: echo skipped', /no step scores/],
  ['the token left in the first checkout', 'persist-credentials: false', 'fetch-depth: 1', /repository token/],
  ['a second checkout that keeps the token', '      - run: npm ci\n', '      - uses: actions/checkout@v4\n      - run: npm ci\n', /repository token/],
  ['wider permissions', '  contents: read\n', '  contents: read\n  issues: write\n', /one block, contents: read/],
  ['a job given its own permissions', '    needs: generate\n', '    needs: generate\n    permissions:\n      contents: write\n', /one block, contents: read/],
  ['an input pasted into a script line', '--label "$LABEL"\n\n      - name: Add', '--label "${{ inputs.label }}"\n\n      - name: Add', /pasted into a script/],
  ['an input pasted into a script block', 'run: cat "eval/runs/$LABEL/REPORT.md"', 'run: |\n          echo "${{ inputs.label }}"\n          cat "eval/runs/$LABEL/REPORT.md"', /pasted into a script/],
];

for (const [name, from, to, expected] of BREAKS) {
  test(`reports ${name}`, () => {
    assert.ok(workflow.includes(from), 'the text to break is in the workflow');
    assert.match(problems(workflow.replace(from, to)).join('\n'), expected);
  });
}
