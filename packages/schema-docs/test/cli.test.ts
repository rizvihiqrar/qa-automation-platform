import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { execute, parseFlags, UsageError } from '../src/cli.ts';
import { CLI, fileDb, SHOP, tempDir } from './helpers.ts';

const dir = tempDir();
const DB = fileDb(dir, SHOP);
const out = (name: string): string => path.join(dir, name);
const gen = (name: string, extra: string[] = []): ReturnType<typeof execute> => execute(['generate', '--db', DB, '--out', out(name), ...extra]);
const run = (...a: string[]): ReturnType<typeof execute> => execute(a);

describe('exit codes', () => {
  test('generate exits 0', () => assert.equal(gen('g1').code, 0));
  test('generate writes the dictionary and the page', () => assert.deepEqual(fs.readdirSync(out('g1')).sort(), ['data-dictionary.html', 'data-dictionary.md']));
  test('generate with --no-html writes only the dictionary', () => {
    gen('g2', ['--no-html']);
    assert.deepEqual(fs.readdirSync(out('g2')), ['data-dictionary.md']);
  });
  test('check exits 0 on a fresh dictionary', () => assert.equal(run('check', '--db', DB, '--out', out('g1')).code, 0));
  test('check exits 1 when the dictionary is out of date', () => {
    const f = path.join(out('g1'), 'data-dictionary.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('| total | REAL |', '| total | TEXT |'));
    assert.equal(run('check', '--db', DB, '--out', out('g1')).code, 1);
  });
  test('lint exits 1 when it finds something', () => assert.equal(run('lint', '--db', DB).code, 1));
  test('lint exits 0 when there is nothing to report', () => {
    const clean = fileDb(dir, ['CREATE TABLE t (id INTEGER PRIMARY KEY)'], 'clean.db');
    const d = out('clean-desc.json');
    fs.writeFileSync(d, '{"t":{"description":"x","columns":{"id":"x"}}}');
    assert.equal(run('lint', '--db', clean, '--descriptions', d).code, 0);
  });
  test('sample exits 0', () => assert.equal(run('sample', '--out', out('s1')).code, 0));
  const bad: Array<[string, string[]]> = [
    ['no command', []],
    ['an unknown command', ['frobnicate']],
    ['generate without --db', ['generate', '--out', 'x']],
    ['generate without --out', ['generate', '--db', 'x.db']],
    ['check without --out', ['check', '--db', 'x.db']],
    ['lint without --db', ['lint']],
    ['sample without --out', ['sample']],
    ['an unknown flag', ['lint', '--db', 'x.db', '--nope']],
    ['an unknown short flag', ['lint', '-j']],
    ['a stray argument', ['lint', 'extra']],
    ['a flag with no value', ['lint', '--db']],
    ['a flag whose value is another flag, taken as a path that is not there', ['lint', '--db', '--json']],
    ['a flag given twice', ['lint', '--db', 'a', '--db', 'b']],
    ['a plain flag given twice', ['lint', '--db', 'x', '--json', '--json']],
    ['--samples with text', ['lint', '--db', DB, '--samples', 'many']],
    ['--samples over 50', ['lint', '--db', DB, '--samples', '51']],
    ['--samples negative', ['lint', '--db', DB, '--samples', '-1']],
    ['--seed with text', ['sample', '--out', 'x', '--seed', 'abc']],
    ['--seed too long', ['sample', '--out', 'x', '--seed', '1234567890']],
    ['a --db that does not exist', ['lint', '--db', path.join(dir, 'missing.db')]],
    ['a --db that is a folder', ['lint', '--db', dir]],
    ['a --config that does not exist', ['lint', '--db', DB, '--config', out('nope.json')]],
    ['a --descriptions that does not exist', ['lint', '--db', DB, '--descriptions', out('nope.json')]],
    ['a --config that is a folder', ['lint', '--db', DB, '--config', dir]],
  ];
  for (const [name, argv] of bad) test(`exits 2 for ${name}`, () => assert.equal(run(...argv).code, 2));
  test('bad input prints nothing on stdout and a sentence on stderr', () => {
    const r = run('lint', '--db', path.join(dir, 'missing.db'));
    assert.deepEqual([r.stdout, /does not exist/.test(r.stderr)], ['', true]);
  });
  test('a usage error shows the usage', () => assert.match(run('nope').stderr, /Usage:\n  schema-docs generate/));
  test('an unknown flag names the flag', () => assert.match(run('lint', '--db', DB, '--wat').stderr, /Unknown option --wat\./));
  test('a text file as the database exits 2, not a stack trace', () => {
    const f = out('text.db');
    fs.writeFileSync(f, 'hello');
    const r = run('lint', '--db', f);
    assert.deepEqual([r.code, /not a SQLite database/.test(r.stderr), /\bat \w+ \(/.test(r.stderr)], [2, true, false]);
  });
  test('a settings file that is not JSON exits 2', () => {
    const f = out('bad.json');
    fs.writeFileSync(f, '{nope');
    assert.equal(run('lint', '--db', DB, '--config', f).code, 2);
  });
  test('a settings file with an unknown key exits 2', () => {
    const f = out('badkey.json');
    fs.writeFileSync(f, '{"maks":[]}');
    assert.match(run('lint', '--db', DB, '--config', f).stderr, /unknown setting "maks"/);
  });
  test('a descriptions file with a bad entry exits 2', () => {
    const f = out('baddesc.json');
    fs.writeFileSync(f, '{"t":5}');
    assert.equal(run('lint', '--db', DB, '--descriptions', f).code, 2);
  });
  test('--out that is a file exits 2 with the operating system code', () => {
    const f = out('afile');
    fs.writeFileSync(f, 'x');
    const r = run('generate', '--db', DB, '--out', path.join(f, 'sub'));
    assert.deepEqual([r.code, /Could not write to --out/.test(r.stderr), /\bat \w+ \(/.test(r.stderr)], [2, true, false]);
  });
  test('--out that is a file for sample exits 2', () => {
    const f = out('afile2');
    fs.writeFileSync(f, 'x');
    assert.equal(run('sample', '--out', path.join(f, 'x')).code, 2);
  });
  test('check with a missing dictionary exits 1 and says to run generate', () => {
    const r = run('check', '--db', DB, '--out', out('empty-folder'));
    assert.deepEqual([r.code, /Run schema-docs generate/.test(r.stdout)], [1, true]);
  });
  test('check where the dictionary path is a folder exits 2', () => {
    fs.mkdirSync(path.join(out('weird'), 'data-dictionary.md'), { recursive: true });
    assert.equal(run('check', '--db', DB, '--out', out('weird'), '--no-html').code, 2);
  });
  test('a database locked by a writer exits 2 with a sentence, not a stack trace', () => {
    const lockedFile = fileDb(dir, SHOP, 'locked.db');
    const writer = new DatabaseSync(lockedFile);
    writer.exec('BEGIN EXCLUSIVE');
    try {
      const r = run('generate', '--db', lockedFile, '--out', out('locked'));
      assert.deepEqual([r.code, /\bat \w+ \(/.test(r.stderr), r.stderr.length > 10], [2, false, true]);
    } finally { writer.exec('ROLLBACK'); writer.close(); }
  });
});

describe('flag values that start with two dashes', () => {
  test('--title may start with two dashes', () => {
    gen('dash1', ['--title', '--draft']);
    assert.match(fs.readFileSync(path.join(out('dash1'), 'data-dictionary.md'), 'utf8'), /^# Data Dictionary: --draft\n/);
  });
  test('--title with two dashes also works for check', () => assert.equal(run('check', '--db', DB, '--out', out('dash1'), '--title', '--draft').code, 0));
  test('a value missing at the end of the arguments is still an error', () => assert.match(run('generate', '--db', DB, '--out', out('dash2'), '--title').stderr, /--title needs a value\./));
  test('an unknown flag still exits 2 even after a flag whose value starts with two dashes', () => assert.equal(run('lint', '--db', DB, '--title', '--x', '--bogus').code, 2));
  test('a value that starts with two dashes does not hide a flag given twice', () => assert.match(run('lint', '--db', DB, '--title', '--a', '--title', '--b').stderr, /given twice/));
});

describe('the sample command does not overwrite what is in the folder', () => {
  const files = ['descriptions.json', 'schema-docs.json', 'docs/data-dictionary.md', 'docs/data-dictionary.html', 'stale/data-dictionary.md'];
  for (const f of files) {
    test(`refuses when only ${f} exists, names it, and leaves it alone`, () => {
      const folder = out(`keep-${f.replace(/\W/g, '_')}`);
      fs.mkdirSync(path.dirname(path.join(folder, f)), { recursive: true });
      fs.writeFileSync(path.join(folder, f), 'MY OWN FILE');
      const r = run('sample', '--out', folder);
      assert.equal(r.code, 2);
      assert.ok(r.stderr.includes(path.join(folder, f)), r.stderr);
      assert.equal(fs.readFileSync(path.join(folder, f), 'utf8'), 'MY OWN FILE');
      assert.equal(fs.existsSync(path.join(folder, 'spokeline.db')), false);
    });
  }
  test('refuses when only the database exists', () => {
    const folder = out('keep-db');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'spokeline.db'), 'x');
    assert.equal(run('sample', '--out', folder).code, 2);
  });
  test('with --force it replaces the files', () => {
    const folder = out('keep-force');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'descriptions.json'), 'MY OWN FILE');
    assert.equal(run('sample', '--out', folder, '--force').code, 0);
    assert.notEqual(fs.readFileSync(path.join(folder, 'descriptions.json'), 'utf8'), 'MY OWN FILE');
  });
  test('writes into an empty existing folder and into a folder with unrelated files', () => {
    const folder = out('keep-other');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'keep me');
    assert.equal(run('sample', '--out', folder).code, 0);
    assert.equal(fs.readFileSync(path.join(folder, 'notes.txt'), 'utf8'), 'keep me');
  });
  test('--out . with a descriptions.json of your own in the current folder is refused, in a real process', () => {
    const folder = out('keep-dot');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'descriptions.json'), '{"mine":{"description":"mine"}}');
    const r = spawnSync(process.execPath, [CLI, 'sample', '--out', '.'], { cwd: folder, encoding: 'utf8' });
    assert.deepEqual([r.status, fs.readFileSync(path.join(folder, 'descriptions.json'), 'utf8'), fs.readdirSync(folder)], [2, '{"mine":{"description":"mine"}}', ['descriptions.json']]);
    assert.match(r.stderr, /descriptions\.json already exists/);
  });
});

describe('an empty database file', () => {
  const emptyFile = out('zero.db');
  fs.writeFileSync(emptyFile, '');
  test('generate writes a dictionary that says there are no tables', () => {
    const r = run('generate', '--db', emptyFile, '--out', out('zero-docs'));
    assert.equal(r.code, 0);
    assert.match(fs.readFileSync(path.join(out('zero-docs'), 'data-dictionary.md'), 'utf8'), /The database has no tables or views\./);
    assert.match(fs.readFileSync(path.join(out('zero-docs'), 'data-dictionary.html'), 'utf8'), /The database has no tables or views\./);
  });
  test('check is up to date against it', () => assert.equal(run('check', '--db', emptyFile, '--out', out('zero-docs')).code, 0));
  test('lint has nothing to report', () => assert.equal(run('lint', '--db', emptyFile).code, 0));
  test('the file is still zero bytes afterwards', () => assert.equal(fs.statSync(emptyFile).size, 0));
});

describe('the options', () => {
  test('--samples 0 writes a dictionary with no sample rows', () => {
    gen('n0', ['--samples', '0']);
    assert.doesNotMatch(fs.readFileSync(path.join(out('n0'), 'data-dictionary.md'), 'utf8'), /Sample Rows/);
  });
  test('--samples 1 shows one row', () => {
    gen('n1', ['--samples', '1']);
    assert.match(fs.readFileSync(path.join(out('n1'), 'data-dictionary.md'), 'utf8'), /The first 1 row\./);
  });
  test('--samples overrides the config', () => {
    const c = out('c3.json');
    fs.writeFileSync(c, '{"sample_rows":2}');
    gen('n2', ['--config', c, '--samples', '1']);
    assert.match(fs.readFileSync(path.join(out('n2'), 'data-dictionary.md'), 'utf8'), /The first 1 row\./);
  });
  test('the config mask hides a column in the dictionary and the page', () => {
    const c = out('c4.json');
    fs.writeFileSync(c, '{"mask":["email"]}');
    gen('n3', ['--config', c]);
    for (const f of ['data-dictionary.md', 'data-dictionary.html']) assert.doesNotMatch(fs.readFileSync(path.join(out('n3'), f), 'utf8'), /ada@example/);
  });
  test('--title sets the title', () => {
    gen('n4', ['--title', 'Shop Docs']);
    assert.match(fs.readFileSync(path.join(out('n4'), 'data-dictionary.md'), 'utf8'), /^# Data Dictionary: Shop Docs\n/);
  });
  test('the title defaults to the database file name', () => {
    gen('n5');
    assert.match(fs.readFileSync(path.join(out('n5'), 'data-dictionary.md'), 'utf8'), /^# Data Dictionary: test\n/);
  });
  test('check must use the same options as generate', () => {
    gen('n6', ['--samples', '1']);
    assert.equal(run('check', '--db', DB, '--out', out('n6'), '--samples', '1').code, 0);
    assert.equal(run('check', '--db', DB, '--out', out('n6')).code, 1);
  });
  test('the dictionary is written with LF only', () => assert.doesNotMatch(fs.readFileSync(path.join(out('g1'), 'data-dictionary.html'), 'utf8'), /\r/));
  test('generate replaces an old dictionary', () => {
    const f = path.join(out('n7'), 'data-dictionary.md');
    gen('n7');
    fs.writeFileSync(f, 'old');
    gen('n7');
    assert.match(fs.readFileSync(f, 'utf8'), /^# Data Dictionary/);
  });
  test('generate creates the output folder, even several levels deep', () => {
    gen(path.join('deep', 'er', 'still'));
    assert.ok(fs.existsSync(path.join(out('deep'), 'er', 'still', 'data-dictionary.md')));
  });
  test('the database file is untouched by generate, check and lint', () => {
    const before = fs.readFileSync(DB);
    gen('n8');
    run('check', '--db', DB, '--out', out('n8'));
    run('lint', '--db', DB);
    assert.ok(before.equals(fs.readFileSync(DB)));
  });
  test('a database with no tables makes an empty dictionary', () => {
    const empty = fileDb(dir, ['CREATE TABLE x (a)', 'DROP TABLE x'], 'empty.db');
    const r = run('generate', '--db', empty, '--out', out('n9'));
    assert.deepEqual([r.code, /0 tables, 0 views/.test(r.stdout)], [0, true]);
  });
  test('a dictionary of an empty database is up to date against itself', () => assert.equal(run('check', '--db', path.join(dir, 'empty.db'), '--out', out('n9')).code, 0));
  test('the check passes on a CRLF copy of the dictionary', () => {
    gen('n10');
    for (const f of fs.readdirSync(out('n10'))) fs.writeFileSync(path.join(out('n10'), f), fs.readFileSync(path.join(out('n10'), f), 'utf8').replaceAll('\n', '\r\n'));
    assert.equal(run('check', '--db', DB, '--out', out('n10')).code, 0);
  });
});

describe('the JSON output', () => {
  test('generate --json has ok, files, counts and the dictionary', () => {
    const j = JSON.parse(gen('j1', ['--json']).stdout) as Record<string, unknown>;
    assert.deepEqual(Object.keys(j), ['ok', 'files', 'counts', 'dictionary']);
    assert.deepEqual(j.files, ['data-dictionary.md', 'data-dictionary.html']);
  });
  test('generate --json counts match the database', () => {
    const j = JSON.parse(gen('j2', ['--json']).stdout) as { counts: Record<string, number> };
    assert.deepEqual([j.counts.tables, j.counts.columns, j.counts.foreignKeys, j.counts.indexes], [2, 6, 1, 1]);
  });
  test('generate --json ends with a newline and parses', () => assert.match(gen('j3', ['--json']).stdout, /\}\n$/));
  test('lint --json has the findings and counts by rule', () => {
    const j = JSON.parse(run('lint', '--db', DB, '--json').stdout) as { ok: boolean; finding_count: number; by_rule: Record<string, number>; findings: Array<{ rule: string }> };
    assert.deepEqual([j.ok, j.finding_count, j.findings.length], [false, 9, 9]);
    assert.equal(Object.keys(j.by_rule).length, 7);
  });
  test('lint --json exits with the same code as the text form', () => assert.equal(run('lint', '--db', DB, '--json').code, run('lint', '--db', DB).code));
  test('lint --json findings carry rule, key, table, column and message', () => {
    const f = (JSON.parse(run('lint', '--db', DB, '--json').stdout) as { findings: Array<Record<string, unknown>> }).findings[0] as Record<string, unknown>;
    assert.deepEqual(Object.keys(f), ['rule', 'key', 'table', 'column', 'message']);
  });
  test('check --json says up to date', () => {
    gen('j4');
    const j = JSON.parse(run('check', '--db', DB, '--out', out('j4'), '--json').stdout) as { ok: boolean; up_to_date: boolean; files: Array<{ status: string }>; differences: unknown[] };
    assert.deepEqual([j.ok, j.up_to_date, j.files.map((f) => f.status), j.differences.length], [true, true, ['ok', 'ok'], 0]);
  });
  test('check --json lists differences when out of date', () => {
    gen('j5');
    const f = path.join(out('j5'), 'data-dictionary.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('| total | REAL |', '| total | TEXT |'));
    const r = run('check', '--db', DB, '--out', out('j5'), '--json');
    const j = JSON.parse(r.stdout) as { ok: boolean; difference_count: number; differences: Array<{ key: string; kind: string }>; files: Array<{ file: string; status: string }> };
    assert.equal(r.code, 1);
    assert.deepEqual(j.differences.map((d) => d.key), ['orders / Columns / total']);
    assert.deepEqual(j.files.map((x) => x.status), ['differs', 'ok']);
  });
  test('check --json reports a missing file', () => {
    const j = JSON.parse(run('check', '--db', DB, '--out', out('j6'), '--json').stdout) as { files: Array<{ status: string }> };
    assert.deepEqual(j.files.map((x) => x.status), ['missing', 'missing']);
  });
  test('bad input with --json still prints nothing on stdout', () => assert.equal(run('lint', '--db', path.join(dir, 'nope.db'), '--json').stdout, ''));
  test('no JSON output contains a masked value', () => {
    const c = out('c9.json');
    fs.writeFileSync(c, '{"mask":["email"]}');
    for (const argv of [['generate', '--db', DB, '--out', out('j7'), '--config', c, '--json'], ['lint', '--db', DB, '--config', c, '--json'], ['check', '--db', DB, '--out', out('j7'), '--config', c, '--json']]) assert.doesNotMatch(run(...argv).stdout, /ada@example/);
  });
  test('a refused config prints no row data', () => {
    const c = out('c10.json');
    fs.writeFileSync(c, '{"mask":["email"],"sample_rows":99}');
    const r = run('generate', '--db', DB, '--out', out('j8'), '--config', c);
    assert.doesNotMatch(r.stderr + r.stdout, /ada@example/);
    assert.equal(r.code, 2);
  });
});

describe('the text output', () => {
  test('generate says what it wrote and the counts', () => {
    const r = gen('t1');
    assert.match(r.stdout, /^Wrote data-dictionary\.md and data-dictionary\.html to /);
    assert.match(r.stdout, /2 tables, 0 views, 6 columns, 1 foreign key, 1 index\./);
  });
  test('check says up to date in words', () => assert.match(run('check', '--db', DB, '--out', out('t1')).stdout, /is up to date: data-dictionary\.md and data-dictionary\.html match/));
  test('check says how many differences', () => {
    gen('t2');
    const f = path.join(out('t2'), 'data-dictionary.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('| total | REAL |', '| total | TEXT |'));
    const r = run('check', '--db', DB, '--out', out('t2'));
    assert.match(r.stdout, /is out of date: 1 difference\./);
    assert.match(r.stdout, /orders \/ Columns: column total changed \(Type: TEXT -> REAL\)/);
  });
  test('a changed page with a good dictionary is reported by line', () => {
    gen('t3');
    const f = path.join(out('t3'), 'data-dictionary.html');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('<main>', '<main class="x">'));
    const r = run('check', '--db', DB, '--out', out('t3'));
    assert.deepEqual([r.code, /data-dictionary\.html differs from the page .* first at line \d+/.test(r.stdout)], [1, true]);
  });
  test('a dictionary that differs only in a way the parser does not model still fails', () => {
    gen('t4');
    const f = path.join(out('t4'), 'data-dictionary.md');
    fs.writeFileSync(f, `${fs.readFileSync(f, 'utf8')}extra line\n`);
    const r = run('check', '--db', DB, '--out', out('t4'));
    assert.equal(r.code, 1);
    assert.match(r.stdout, /1 difference/);
  });
  test('lint prints each rule with its count, then a total', () => {
    const r = run('lint', '--db', DB);
    assert.match(r.stdout, /^undocumented-table: 2/m);
    assert.match(r.stdout, /Lint: 9 findings in 2 tables and views, \d of 7 rules\.\n$/);
  });
  test('lint of an empty database says nothing to report', () => assert.match(run('lint', '--db', path.join(dir, 'empty.db')).stdout, /Lint: nothing to report in 0 tables and views\./));
});

describe('the flag parser', () => {
  test('reads values and plain flags', () => {
    const p = parseFlags(['--a', '1', '--b'], ['--a'], ['--b']);
    assert.deepEqual([p.values.get('--a'), p.plain.has('--b')], ['1', true]);
  });
  test('refuses an unknown option', () => assert.throws(() => parseFlags(['--c'], ['--a'], ['--b']), UsageError));
  test('takes a value that looks like a flag, as the value', () => assert.equal(parseFlags(['--a', '--b'], ['--a'], ['--b']).values.get('--a'), '--b'));
  test('refuses a value that is missing at the end', () => assert.throws(() => parseFlags(['--a'], ['--a'], ['--b']), /needs a value/));
  test('accepts an empty list', () => assert.equal(parseFlags([], ['--a'], ['--b']).values.size, 0));
  test('inherited names are not options', () => assert.throws(() => parseFlags(['constructor'], [], []), /Unexpected argument/));
});

describe('the real process', () => {
  const spawn = (...a: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });
  test('exits 1 and prints the findings for lint', () => {
    const r = spawn('lint', '--db', DB);
    assert.deepEqual([r.status, /Lint: 9 findings/.test(String(r.stdout))], [1, true]);
  });
  test('exits 2 for a bad flag and prints no stack trace', () => {
    const r = spawn('lint', '--db', DB, '--wat');
    assert.deepEqual([r.status, /\bat \w+ \(/.test(String(r.stderr))], [2, false]);
  });
  test('exits 2 for a missing database', () => assert.equal(spawn('lint', '--db', path.join(dir, 'gone.db')).status, 2));
  test('exits 0 for generate', () => assert.equal(spawn('generate', '--db', DB, '--out', out('p1')).status, 0));
  test('exits 0 for check right after', () => assert.equal(spawn('check', '--db', DB, '--out', out('p1')).status, 0));
});
