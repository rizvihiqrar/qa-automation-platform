import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execute, fsGuard, isEntryPoint, parseFlags, UsageError } from '../src/cli.ts';
import { InputError } from '../src/validate.ts';
import { aJson, CLI, j, ob, qJson, s, tempDir } from './helpers.ts';

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const spawn = (args: string[]): { status: number | null; stdout: string; stderr: string } => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: tempDir() }); return { status: r.status, stdout: r.stdout, stderr: r.stderr }; };
const ONB = ['--onboarding', s('onboarding.json')];
const CLOSE = ['--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08'];
const HEALTH = ['--questions', s('health-questions.json'), '--answers', s('health-answers.json')];
const ALL = [...ONB, ...CLOSE, ...HEALTH];
const write = (dir: string, name: string, text: string): string => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };

describe('arguments', () => {
  test('a flag with a value and a plain flag', () => { const f = parseFlags(['--a', 'x', '--json'], ['--a'], ['--json']); assert.equal(f.values.get('--a'), 'x'); assert.ok(f.plain.has('--json')); });
  test('an unknown option is refused', () => assert.throws(() => parseFlags(['--nope'], [], []), /Unknown option --nope/));
  test('a stray word is refused', () => assert.throws(() => parseFlags(['hello'], [], []), /Unexpected argument "hello"/));
  test('a flag with no value is refused', () => assert.throws(() => parseFlags(['--a'], ['--a'], []), /--a needs a value/));
  test('a flag followed by another flag has no value', () => assert.throws(() => parseFlags(['--a', '--json'], ['--a'], ['--json']), UsageError));
  test('a repeated flag is refused', () => assert.throws(() => parseFlags(['--a', '1', '--a', '2'], ['--a'], []), /twice/));
});

describe('commands and exit codes', () => {
  test('no command: exit 2 with the usage', () => { const r = execute([]); assert.equal(r.code, 2); assert.match(r.stderr, /Give a command/); assert.match(r.stderr, /enablement-trackers onboarding/); });
  test('unknown command: exit 2', () => assert.equal(execute(['explode']).code, 2));
  test('onboarding on the sample: exit 1, 8 findings', () => { const r = execute(['onboarding', ...ONB]); assert.equal(r.code, 1); assert.match(r.stdout, /FINDINGS: 8/); });
  test('close on the sample: exit 1, 7 findings', () => { const r = execute(['close', ...CLOSE]); assert.equal(r.code, 1); assert.match(r.stdout, /FINDINGS: 7/); });
  test('health on the flagged sample: exit 1', () => assert.equal(execute(['health', ...HEALTH]).code, 1));
  test('health on the boundary sample (2 no): exit 0', () => { const r = execute(['health', '--questions', s('health-questions.json'), '--answers', s('health-answers-boundary.json')]); assert.equal(r.code, 0); assert.match(r.stdout, /not flagged/); });
  test('all on the sample: exit 1, 16 problems', () => { const r = execute(['all', ...ALL]); assert.equal(r.code, 1); assert.match(r.stdout, /Total: 16 problems found/); });
  test('a clean onboarding file: exit 0', () => { const d = tempDir(); const r = execute(['onboarding', '--onboarding', write(d, 'o.json', j(ob()))]); assert.equal(r.code, 0); assert.match(r.stdout, /FINDINGS: none/); });
  test('a clean close: exit 0', () => { const d = tempDir(); const t = write(d, 't.csv', 'id,name,owner,due_day,depends_on,status\nT9,Sign off,Ann,3,,todo\n'); const c = write(d, 'c.json', j({ company: 'C', close_start: '2027-03-01', signoff: 'T9' })); assert.equal(execute(['close', '--tasks', t, '--calendar', c, '--as-of', '2027-03-02']).code, 0); });
  test('onboarding without --onboarding: exit 2', () => assert.match(execute(['onboarding']).stderr, /Give the onboarding file with --onboarding/));
  test('close without --as-of: exit 2 (it never guesses today)', () => { const r = execute(['close', '--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json')]); assert.equal(r.code, 2); assert.match(r.stderr, /Give the as-of date with --as-of/); });
  for (const bad of ['2027-02-30', 'today', '2027-1-8', '']) test(`close with --as-of "${bad}": exit 2`, () => assert.equal(execute(['close', '--tasks', s('close-tasks.csv'), '--calendar', s('close-calendar.json'), '--as-of', bad]).code, 2));
  test('close without --tasks: exit 2', () => assert.match(execute(['close', '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08']).stderr, /--tasks/));
  test('health without --answers: exit 2', () => assert.match(execute(['health', '--questions', s('health-questions.json')]).stderr, /--answers/));
  test('a flag from another command is refused: --as-of on onboarding', () => assert.equal(execute(['onboarding', ...ONB, '--as-of', '2027-01-08']).code, 2));
  test('an unknown flag: exit 2 with the usage', () => { const r = execute(['onboarding', ...ONB, '--bogus']); assert.equal(r.code, 2); assert.match(r.stderr, /Unknown option --bogus/); assert.match(r.stderr, /Usage:/); });
  test('an unknown sign-off task: exit 2', () => { const r = execute(['close', ...CLOSE, '--signoff', 'ZZ-1']); assert.equal(r.code, 2); assert.match(r.stderr, /not in the tasks file/); });
  test('--signoff changes the chain', () => { const r = execute(['close', ...CLOSE, '--signoff', 'C-05', '--json']); const b = (JSON.parse(r.stdout) as { blocking: { signoff: string; blockers: string[] } }).blocking; assert.equal(b.signoff, 'C-05'); assert.deepEqual(b.blockers, ['C-05']); });
  test('a missing file: exit 2 and names the file', () => { const r = execute(['onboarding', '--onboarding', 'no-such.json']); assert.equal(r.code, 2); assert.match(r.stderr, /does not exist/); });
  test('a folder where a file should be: exit 2', () => { const r = execute(['onboarding', '--onboarding', tempDir()]); assert.equal(r.code, 2); assert.match(r.stderr, /is not a file/); });
  test('a broken JSON file: exit 2', () => { const d = tempDir(); assert.equal(execute(['onboarding', '--onboarding', write(d, 'o.json', '{')]).code, 2); });
  test('an empty file: exit 2', () => { const d = tempDir(); assert.equal(execute(['onboarding', '--onboarding', write(d, 'o.json', '')]).code, 2); });
  test('a broken CSV: exit 2', () => { const d = tempDir(); assert.equal(execute(['close', '--tasks', write(d, 't.csv', 'id,name\n"x'), '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08']).code, 2); });
  test('a tasks file with a missing column: exit 2', () => { const d = tempDir(); const r = execute(['close', '--tasks', write(d, 't.csv', 'id,name\nT1,x\n'), '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08']); assert.equal(r.code, 2); assert.match(r.stderr, /missing columns/); });
  test('questions with 7 entries: exit 2', () => { const d = tempDir(); const r = execute(['health', '--questions', write(d, 'q.json', qJson(7)), '--answers', s('health-answers.json')]); assert.equal(r.code, 2); assert.match(r.stderr, /exactly 8/); });
  test('answers for questions that are not in the file: exit 2', () => { const d = tempDir(); const r = execute(['health', '--questions', write(d, 'q.json', qJson()), '--answers', s('health-answers.json')]); assert.equal(r.code, 2); });
  test('a file over the size limit: exit 2', () => { const d = tempDir(); const f = write(d, 'big.json', ' '.repeat(5_000_001)); assert.match(execute(['onboarding', '--onboarding', f]).stderr, /larger than/); });
  test('an input error never throws out of execute', () => assert.doesNotThrow(() => execute(['all', '--onboarding', 'a', '--tasks', 'b', '--calendar', 'c', '--questions', 'd', '--answers', 'e', '--as-of', '2027-01-08'])));
  test('onboarding answers a person with an unknown role: exit 2', () => { const d = tempDir(); assert.equal(execute(['onboarding', '--onboarding', write(d, 'o.json', j(ob({ people: [{ id: 'p', name: 'P', role: 'zz' }] })))]).code, 2); });
});

describe('--json', () => {
  test('onboarding JSON shape', () => { const r = JSON.parse(execute(['onboarding', ...ONB, '--json']).stdout) as Record<string, unknown>; assert.deepEqual(Object.keys(r), ['summary', 'findings', 'people', 'check_in_plan']); });
  test('close JSON shape', () => { const r = JSON.parse(execute(['close', ...CLOSE, '--json']).stdout) as Record<string, unknown>; assert.deepEqual(Object.keys(r), ['as_of', 'business_day_of_close', 'summary', 'findings', 'blocking', 'tasks']); });
  test('health JSON shape', () => { const r = JSON.parse(execute(['health', ...HEALTH, '--json']).stdout) as Record<string, unknown>; assert.ok('flagged' in r && 'questions' in r && 'score' in r); });
  test('all JSON has the three parts and the total', () => { const r = JSON.parse(execute(['all', ...ALL, '--json']).stdout) as Record<string, unknown>; assert.deepEqual(Object.keys(r), ['onboarding', 'close', 'health', 'total_problems']); assert.equal(r.total_problems, 16); });
  test('JSON output is only JSON (no table text)', () => assert.doesNotThrow(() => JSON.parse(execute(['all', ...ALL, '--json']).stdout)));
  test('--json keeps the exit code', () => assert.equal(execute(['all', ...ALL, '--json']).code, 1));
  test('JSON ends with a newline', () => assert.ok(execute(['all', ...ALL, '--json']).stdout.endsWith('}\n')));
});

describe('--out', () => {
  test('all writes the index, three pages and report.json', () => { const d = path.join(tempDir(), 'out'); const r = execute(['all', ...ALL, '--out', d]); assert.equal(r.code, 1); assert.deepEqual(fs.readdirSync(d).sort(), ['close.html', 'health.html', 'index.html', 'onboarding.html', 'report.json']); assert.match(r.stdout, /Wrote 5 files/); });
  test('a single tracker writes its page and report.json only', () => { const d = tempDir(); execute(['close', ...CLOSE, '--out', d]); assert.deepEqual(fs.readdirSync(d).sort(), ['close.html', 'report.json']); });
  test('onboarding --out', () => { const d = tempDir(); execute(['onboarding', ...ONB, '--out', d]); assert.deepEqual(fs.readdirSync(d).sort(), ['onboarding.html', 'report.json']); });
  test('health --out', () => { const d = tempDir(); execute(['health', ...HEALTH, '--out', d]); assert.deepEqual(fs.readdirSync(d).sort(), ['health.html', 'report.json']); });
  test('--out with --json does not add the Wrote line', () => { const r = execute(['all', ...ALL, '--json', '--out', tempDir()]); assert.doesNotMatch(r.stdout, /Wrote/); assert.doesNotThrow(() => JSON.parse(r.stdout)); });
  test('report.json on disk is the --json output', () => { const d = tempDir(); const r = execute(['all', ...ALL, '--json', '--out', d]); assert.equal(fs.readFileSync(path.join(d, 'report.json'), 'utf8'), r.stdout); });
  test('written pages have no CR bytes', () => { const d = tempDir(); execute(['all', ...ALL, '--out', d]); for (const f of fs.readdirSync(d)) assert.ok(!fs.readFileSync(path.join(d, f)).includes(13), f); });
  test('--out onto a file: exit 2, never an uncaught error', () => { const d = tempDir(); const f = write(d, 'plain', 'x'); const r = execute(['onboarding', ...ONB, '--out', path.join(f, 'sub')]); assert.equal(r.code, 2); assert.match(r.stderr, /Could not write to --out/); });
  test('--out where a page name is already a folder: exit 2', () => { const d = tempDir(); fs.mkdirSync(path.join(d, 'report.json')); const r = execute(['onboarding', ...ONB, '--out', d]); assert.equal(r.code, 2); assert.match(r.stderr, /Could not write/); });
  test('the inputs are never changed', () => { const files = ['onboarding.json', 'close-tasks.csv', 'close-calendar.json', 'health-questions.json', 'health-answers.json'].map(s); const before = files.map(sha); execute(['all', ...ALL, '--out', tempDir()]); assert.deepEqual(files.map(sha), before); });
  test('nothing is written without --out', () => { const d = tempDir(); const cwd = process.cwd(); process.chdir(d); try { execute(['all', ...ALL]); } finally { process.chdir(cwd); } assert.deepEqual(fs.readdirSync(d), []); });
});

describe('generate', () => {
  test('writes 7 files and says how many problems', () => { const d = path.join(tempDir(), 'g'); const r = execute(['generate', '--out', d]); assert.equal(r.code, 0); assert.match(r.stdout, /Wrote 7 files .*16 seeded problems and 4 boundary cases/); assert.equal(fs.readdirSync(d).length, 7); });
  test('refuses to overwrite without --force', () => { const d = tempDir(); execute(['generate', '--out', d]); const r = execute(['generate', '--out', d]); assert.equal(r.code, 2); assert.match(r.stderr, /Use --force/); });
  test('--force replaces', () => { const d = tempDir(); execute(['generate', '--out', d]); assert.equal(execute(['generate', '--out', d, '--force']).code, 0); });
  test('--seed is validated', () => { for (const bad of ['x', '-1', '1.5', '1234567890']) assert.equal(execute(['generate', '--out', tempDir(), '--seed', bad]).code, 2, bad); });
  test('--seed 0 is allowed', () => assert.equal(execute(['generate', '--out', tempDir(), '--seed', '0']).code, 0));
  test('without --out: exit 2', () => assert.equal(execute(['generate']).code, 2));
  test('the generated files check out the same as the checked-in sample', () => { const d = tempDir(); execute(['generate', '--out', d]); const r = execute(['all', '--onboarding', path.join(d, 'onboarding.json'), '--tasks', path.join(d, 'close-tasks.csv'), '--calendar', path.join(d, 'close-calendar.json'), '--questions', path.join(d, 'health-questions.json'), '--answers', path.join(d, 'health-answers.json'), '--as-of', '2027-01-08', '--json']); assert.equal((JSON.parse(r.stdout) as { total_problems: number }).total_problems, 16); });
  test('generate onto a file: exit 2', () => { const d = tempDir(); const f = write(d, 'plain', 'x'); assert.equal(execute(['generate', '--out', path.join(f, 'x')]).code, 2); });
});

describe('fsGuard', () => {
  test('passes a value through', () => assert.equal(fsGuard('x', () => 5), 5));
  test('wraps an operating system error with its code', () => assert.throws(() => fsGuard('Could not read', () => fs.readFileSync('nope-nope-nope')), /Could not read: ENOENT/));
  test('lets an InputError through unchanged', () => assert.throws(() => fsGuard('x', () => { throw new InputError('inner'); }), /^InputError: inner$/));
  test('wraps a plain error with its message', () => assert.throws(() => fsGuard('ctx', () => { throw new Error('boom'); }), /ctx: boom/));
});

describe('the real command line', () => {
  test('exit 1 on the sample and the table is printed', () => { const r = spawn(['all', ...ALL]); assert.equal(r.status, 1); assert.match(r.stdout, /Total: 16 problems found/); assert.equal(r.stderr, ''); });
  test('exit 0 on a clean file', () => { const d = tempDir(); assert.equal(spawn(['onboarding', '--onboarding', write(d, 'o.json', j(ob()))]).status, 0); });
  test('exit 2 and usage on no arguments', () => { const r = spawn([]); assert.equal(r.status, 2); assert.match(r.stderr, /Usage:/); });
  test('exit 2 on a missing file', () => assert.equal(spawn(['onboarding', '--onboarding', 'nope.json']).status, 2));
  test('exit 2 on an unknown flag', () => assert.equal(spawn(['all', '--bogus']).status, 2));
  test('exit 2 on --out onto a file', () => { const d = tempDir(); const f = write(d, 'plain', 'x'); assert.equal(spawn(['health', ...HEALTH, '--out', path.join(f, 'x')]).status, 2); });
  test('the health answers file in a temp folder works end to end', () => { const d = tempDir(); const q = write(d, 'q.json', qJson()); const a = write(d, 'a.json', aJson(['no', 'no', 'no', 'yes', 'yes', 'yes', 'yes', 'yes'])); assert.equal(spawn(['health', '--questions', q, '--answers', a]).status, 1); });
  test('two no answers end to end: exit 0', () => { const d = tempDir(); const q = write(d, 'q.json', qJson()); const a = write(d, 'a.json', aJson(['no', 'no', 'yes', 'yes', 'yes', 'yes', 'yes', 'yes'])); assert.equal(spawn(['health', '--questions', q, '--answers', a]).status, 0); });
});

describe('dates outside the supported years', () => {
  const tasks = (d: string): string => write(d, 't.csv', 'id,name,owner,due_day,depends_on,status\nT9,Sign off,Ann,3,,todo\n');
  const calendar = (d: string, start: string): string => write(d, 'c.json', j({ company: 'C', close_start: start, signoff: 'T9' }));
  test('--as-of 9999-12-31 is exit 2 with a message, not a stack trace', () => { const d = tempDir(); const r = spawn(['close', '--tasks', tasks(d), '--calendar', calendar(d, '2027-03-01'), '--as-of', '9999-12-31']); assert.equal(r.status, 2); assert.match(r.stderr, /not a real YYYY-MM-DD date/); assert.doesNotMatch(r.stderr, /\n\s+at /); });
  test('close_start 9999-12-31 is exit 2 with a message, not a stack trace', () => { const d = tempDir(); const r = spawn(['close', '--tasks', tasks(d), '--calendar', calendar(d, '9999-12-31'), '--as-of', '2027-03-01']); assert.equal(r.status, 2); assert.match(r.stderr, /close_start/); assert.doesNotMatch(r.stderr, /\n\s+at /); });
  test('a due day that runs past the last supported year is exit 2', () => { const d = tempDir(); const t = write(d, 't.csv', 'id,name,owner,due_day,depends_on,status\nT9,Sign off,Ann,60,,todo\n'); const r = spawn(['close', '--tasks', t, '--calendar', calendar(d, '2200-12-20'), '--as-of', '2200-12-21']); assert.equal(r.status, 2); assert.match(r.stderr, /outside the years 1900 to 2200/); assert.doesNotMatch(r.stderr, /\n\s+at /); });
  test('a holiday date in 9999 is exit 2', () => { const d = tempDir(); const c = write(d, 'c.json', j({ company: 'C', close_start: '2027-03-01', signoff: 'T9', holidays: [{ date: '9999-12-31', name: 'x' }] })); assert.equal(execute(['close', '--tasks', tasks(d), '--calendar', c, '--as-of', '2027-03-01']).code, 2); });
  test('the last supported day works as --as-of', () => { const d = tempDir(); assert.equal(execute(['close', '--tasks', tasks(d), '--calendar', calendar(d, '2027-03-01'), '--as-of', '2200-12-31']).code, 1); });
});

describe('a stray quote in a CSV file', () => {
  const run = (body: string) => { const d = tempDir(); return execute(['close', '--tasks', write(d, 't.csv', `id,name,owner,due_day,depends_on,status\n${body}\n`), '--calendar', s('close-calendar.json'), '--as-of', '2027-01-08']); };
  test('text after a closing quote is exit 2', () => { const r = run('T1,"Cut off"ledger,Ann,1,,todo'); assert.equal(r.code, 2); assert.match(r.stderr, /closing quote is followed by/); });
  test('a quote inside an unquoted name is exit 2', () => { const r = run('T1,Say "hi",Ann,1,,todo'); assert.equal(r.code, 2); assert.match(r.stderr, /quote appears in the middle/); });
  test('a properly quoted name still works', () => assert.equal(run('T1,"Cut off, ledger",Ann,1,,done\nC-20,x,Ann,1,,done').code, 0));
});

describe('started through a link', () => {
  test('a directory link to the command line still runs it', () => {
    const at = path.join(tempDir(), 'src-link');
    // A junction needs no special rights on Windows, and an ordinary directory link works everywhere else. If even that is refused, say so instead of failing.
    try { fs.symlinkSync(path.dirname(CLI), at, 'junction'); } catch (e) { assert.fail(`this machine refuses to make a directory link (${(e as NodeJS.ErrnoException).code}); the entry-point check cannot be tried through a link here`); }
    const r = spawnSync(process.execPath, [path.join(at, 'cli.ts'), 'health', ...HEALTH], { encoding: 'utf8', cwd: tempDir() });
    assert.equal(r.status, 1); assert.match(r.stdout, /FLAGGED/);
  });
  test('isEntryPoint: two different path strings that resolve to the same real file are the entry point', () => {
    const url = pathToFileURL(path.resolve('real', 'cli.ts')).href;
    const real = fileURLToPath(url);
    const resolver = (p: string): string => { if (p === 'alias/cli.ts' || p === real) return 'REAL'; if (p === 'other/cli.ts') return 'OTHER'; throw new Error(`unexpected path ${p}`); };
    assert.ok(isEntryPoint('alias/cli.ts', url, resolver));
    assert.ok(!isEntryPoint('other/cli.ts', url, resolver), 'a different real file is not the entry point');
    assert.ok(!isEntryPoint('missing/cli.ts', url, resolver), 'a path that cannot be resolved is not the entry point');
  });
  test('isEntryPoint: the same file is the entry point', () => assert.ok(isEntryPoint(CLI, pathToFileURL(CLI).href)));
  test('isEntryPoint: a different file is not', () => assert.ok(!isEntryPoint(path.join(path.dirname(CLI), 'csv.ts'), pathToFileURL(CLI).href)));
  test('isEntryPoint: no argument or a missing file is not', () => { assert.ok(!isEntryPoint(undefined, pathToFileURL(CLI).href)); assert.ok(!isEntryPoint('no-such-file.ts', pathToFileURL(CLI).href)); });
});
