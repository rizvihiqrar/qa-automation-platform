import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, run, UsageError } from '../src/cli.ts';
import { EXAMPLES, runCli, snapshot, tempDir } from './helpers.ts';

const partsSpec = path.join('examples', 'specs', 'parts-charged.yaml');
const good = path.join('examples', 'data', 'parts-charged.good.tsv');
const bad = path.join('examples', 'data', 'parts-charged.problems.tsv');

test('exit code 0 when the file is clean', () => {
  const r = runCli(good, '--spec', partsSpec);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /12 rows .*: 0 problems\./);
});
test('exit code 1 when there are problems, with the table on stdout', () => {
  const r = runCli(bad, '--spec', partsSpec);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^Row  Data +Problem\n/);
  assert.match(r.stdout, /: 10 problems\./);
});
test('exit code 2 for a spec that is not valid', () => {
  const dir = tempDir();
  const spec = path.join(dir, 's.yaml');
  fs.writeFileSync(spec, 'name: S\ncolumns:\n  - name: a\n    type: money\n');
  const r = runCli(good, '--spec', spec);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Spec problem:\n {2}- Column "a" has an unknown type "money"/);
  assert.equal(r.stdout, '');
});
test('exit code 2 for a header that does not match the spec', () => {
  const dir = tempDir();
  const file = path.join(dir, 'in.tsv');
  fs.writeFileSync(file, 'one\ttwo\n1\t2\n');
  const r = runCli(file, '--spec', partsSpec);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /header line does not match/);
});
test('exit code 2 for an import file that cannot be read', () => {
  const r = runCli('no-such-file.tsv', '--spec', partsSpec);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot read the import file/);
});
test('exit code 2 for a spec file that cannot be read', () => {
  const r = runCli(good, '--spec', 'no-such-spec.yaml');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot read the spec file/);
});
test('exit code 2 for a missing lookup file', () => {
  const dir = tempDir();
  fs.copyFileSync(path.join(EXAMPLES, 'specs', 'parts-charged.yaml'), path.join(dir, 'p.yaml'));
  const r = runCli(good, '--spec', path.join(dir, 'p.yaml'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot read the lookup file/);
});
test('an unknown extension uses the spec delimiter, and a bad --delimiter exits 2', () => {
  const dir = tempDir();
  const file = path.join(dir, 'in.dat');
  fs.writeFileSync(file, fs.readFileSync(path.join(EXAMPLES, 'data', 'weekly-timesheet.good.csv')));
  const spec = path.join('examples', 'specs', 'weekly-timesheet.yaml');
  assert.equal(runCli(file, '--spec', spec).status, 0);
  assert.equal(runCli(file, '--spec', spec, '--delimiter', 'ab').status, 2);
});
test('exit code 2 and the usage line when arguments are missing or unknown', () => {
  for (const args of [[], [good], ['--spec', partsSpec], [good, '--spec', partsSpec, '--nope'], [good, 'second.tsv', '--spec', partsSpec]]) {
    const r = runCli(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /Usage: import-check/);
  }
});
test('a CSV file is read with commas', () => {
  const r = runCli(path.join('examples', 'data', 'weekly-timesheet.problems.csv'), '--spec', path.join('examples', 'specs', 'weekly-timesheet.yaml'));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /: 5 problems\./);
});
test('a JSON spec gives the same answer as the YAML one', () => {
  // the lookup path is relative to the spec, so the copy gets its own specs and lookups folders
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'specs'));
  fs.mkdirSync(path.join(dir, 'lookups'));
  fs.copyFileSync(path.join(EXAMPLES, 'lookups', 'pay-codes.csv'), path.join(dir, 'lookups', 'pay-codes.csv'));
  const asJson = path.join(dir, 'specs', 'weekly.json');
  fs.writeFileSync(asJson, JSON.stringify({
    name: 'Weekly Timesheet Upload', delimiter: 'comma',
    columns: [
      { name: 'employee', required: true, maxLength: 8 },
      { name: 'date', required: true, type: 'date', dateFormat: 'YYYY-MM-DD' },
      { name: 'hours', required: true, type: 'number', min: 0.25, max: 24 },
      { name: 'pay code', required: true, lookup: { file: '../lookups/pay-codes.csv', column: 'code' } },
      { name: 'job', required: true, maxLength: 8 },
    ],
  }));
  const data = path.join('examples', 'data', 'weekly-timesheet.problems.csv');
  const viaYaml = runCli(data, '--spec', path.join('examples', 'specs', 'weekly-timesheet.yaml'));
  const viaJson = runCli(data, '--spec', asJson);
  assert.equal(viaJson.status, 1);
  assert.equal(viaJson.stdout, viaYaml.stdout);
});

test('--json writes the report and the exit code is still 1', () => {
  const dir = tempDir();
  const out = path.join(dir, 'report.json');
  const r = runCli(bad, '--spec', partsSpec, '--json', out);
  assert.equal(r.status, 1);
  const json = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(json.rows, 25);
  assert.equal(json.errors.length, 10);
  assert.equal(json.summary.errors, 10);
  assert.equal(json.file, bad);
});
test('--json on a clean file writes an empty error list and exits 0', () => {
  const dir = tempDir();
  const out = path.join(dir, 'report.json');
  assert.equal(runCli(good, '--spec', partsSpec, '--json', out).status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).errors, []);
});
test('--json to a folder that does not exist exits 2', () => {
  const r = runCli(good, '--spec', partsSpec, '--json', path.join(tempDir(), 'no', 'such', 'r.json'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot write the JSON report/);
});

test('--scan-only prints the table and writes nothing anywhere', () => {
  const before = snapshot(path.join(EXAMPLES));
  const cwd = tempDir();
  const beforeCwd = snapshot(cwd);
  const r = runCli(bad, '--spec', partsSpec, '--scan-only');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Row {2}Data/);
  assert.deepEqual(snapshot(EXAMPLES), before);
  assert.deepEqual(snapshot(cwd), beforeCwd);
});
test('--scan-only on a clean file exits 0', () => {
  assert.equal(runCli(good, '--spec', partsSpec, '--scan-only').status, 0);
});
test('--scan-only together with --json exits 2 and writes no file', () => {
  const dir = tempDir();
  const out = path.join(dir, 'report.json');
  const r = runCli(bad, '--spec', partsSpec, '--scan-only', '--json', out);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--scan-only never writes a file/);
  assert.equal(fs.existsSync(out), false);
  assert.equal(r.stdout, '');
});

test('--max-errors caps the table and says how many are hidden', () => {
  const r = runCli(bad, '--spec', partsSpec, '--max-errors', '3');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Showing the first 3 of 10 problems; 7 hidden\./);
  assert.equal(r.stdout.split('\n').filter((l) => /^\d+ /.test(l)).length, 3);
});
test('--max-errors does not change the JSON report', () => {
  const dir = tempDir();
  const out = path.join(dir, 'r.json');
  runCli(bad, '--spec', partsSpec, '--max-errors', '1', '--json', out);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).errors.length, 10);
});
test('--max-errors must be a whole number of at least 1', () => {
  for (const v of ['0', '-1', 'x', '2.5', '']) assert.equal(runCli(bad, '--spec', partsSpec, '--max-errors', v).status, 2, v);
});

test('parseArgs reads every option', () => {
  assert.deepEqual(parseArgs(['f.tsv', '--spec', 's.yaml', '--json', 'o.json', '--max-errors', '5', '--delimiter', 'comma']), {
    file: 'f.tsv', spec: 's.yaml', json: 'o.json', scanOnly: false, maxErrors: 5, delimiter: 'comma',
  });
});
test('parseArgs defaults the cap to 200', () => {
  assert.equal(parseArgs(['f.tsv', '--spec', 's.yaml']).maxErrors, 200);
});
test('parseArgs rejects a flag with no value rather than eating the next flag', () => {
  assert.throws(() => parseArgs(['f.tsv', '--spec', '--scan-only']), UsageError);
  assert.throws(() => parseArgs(['f.tsv', '--spec']), /--spec needs a value/);
});
test('run returns the exit code and sends text to the right place', () => {
  const out: string[] = [];
  const err: string[] = [];
  const code = run([path.join(EXAMPLES, 'data', 'parts-charged.problems.tsv'), '--spec', path.join(EXAMPLES, 'specs', 'parts-charged.yaml')], { out: (t) => out.push(t), err: (t) => err.push(t) });
  assert.equal(code, 1);
  assert.equal(err.length, 0);
  assert.equal(out.length, 1);
});

// ---- the spec's delimiter, json targets and lookup files ----
const comma = (extra = '') => `name: S\ndelimiter: comma\ncolumns:\n  - name: a\n    required: true\n  - name: b\n${extra}`;
test('a comma spec reads a .txt file as commas (the spec delimiter fills in for an unknown or tab extension)', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 's.yaml'), comma());
  fs.writeFileSync(path.join(dir, 'data.dat'), 'a,b\n1,2\n,3\n');
  const r = runCli(path.join(dir, 'data.dat'), '--spec', path.join(dir, 's.yaml'));
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /: 1 problem\./);
});
test('a known extension wins over the spec delimiter', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 's.yaml'), comma());
  fs.writeFileSync(path.join(dir, 'data.tsv'), 'a\tb\n1\t2\n');
  assert.equal(runCli(path.join(dir, 'data.tsv'), '--spec', path.join(dir, 's.yaml')).status, 0);
});
test('an explicit --delimiter wins over the spec', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 's.yaml'), comma());
  fs.writeFileSync(path.join(dir, 'data.dat'), 'a;b\n1;2\n');
  assert.equal(runCli(path.join(dir, 'data.dat'), '--spec', path.join(dir, 's.yaml'), '--delimiter', ';').status, 0);
});
test('a spec with no delimiter falls back to tab for an unknown extension', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 's.yaml'), 'name: S\ncolumns:\n  - name: a\n  - name: b\n');
  fs.writeFileSync(path.join(dir, 'data.dat'), 'a\tb\n1\t2\n');
  assert.equal(runCli(path.join(dir, 'data.dat'), '--spec', path.join(dir, 's.yaml')).status, 0);
});

function jsonClash(target: (dir: string) => string): { status: number | null; stderr: string; before: string; after: string } {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'lookups'));
  fs.writeFileSync(path.join(dir, 'lookups', 'codes.csv'), 'code\nA\n');
  fs.writeFileSync(path.join(dir, 's.yaml'), 'name: S\ncolumns:\n  - name: a\n    lookup: { file: lookups/codes.csv, column: code }\n');
  fs.writeFileSync(path.join(dir, 'data.tsv'), 'a\nA\n');
  const t = target(dir);
  const before = JSON.stringify(snapshot(dir));
  const r = runCli(path.join(dir, 'data.tsv'), '--spec', path.join(dir, 's.yaml'), '--json', t);
  return { status: r.status, stderr: r.stderr, before, after: JSON.stringify(snapshot(dir)) };
}
test('--json pointing at the import file exits 2 and changes nothing', () => {
  const r = jsonClash((d) => path.join(d, 'data.tsv'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /is the import file/);
  assert.equal(r.after, r.before);
});
test('--json pointing at the spec file exits 2 and changes nothing', () => {
  const r = jsonClash((d) => path.join(d, 's.yaml'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /is the spec file/);
  assert.equal(r.after, r.before);
});
test('--json pointing at a lookup file exits 2 and changes nothing', () => {
  const r = jsonClash((d) => path.join(d, 'lookups', 'codes.csv'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /is the lookup file lookups\/codes\.csv/);
  assert.equal(r.after, r.before);
});
test('--json reaching an input by another spelling of the path is still refused', () => {
  const r = jsonClash((d) => path.join(d, 'lookups', '..', 'data.tsv'));
  assert.equal(r.status, 2);
});
test('--json to a new file beside the inputs is fine', () => {
  const r = jsonClash((d) => path.join(d, 'out.json'));
  assert.equal(r.status, 0);
});
test('a lookup file with an unknown extension is a spec problem naming the column and file, exit 2', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'codes.dat'), 'code\nA\n');
  fs.writeFileSync(path.join(dir, 's.yaml'), 'name: S\ncolumns:\n  - name: a\n    lookup: { file: codes.dat, column: code }\n');
  fs.writeFileSync(path.join(dir, 'data.tsv'), 'a\nA\n');
  const r = runCli(path.join(dir, 'data.tsv'), '--spec', path.join(dir, 's.yaml'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Spec problem:\n {2}- Column "a": the lookup file codes\.dat must end in \.csv, \.tsv or \.txt/);
});
