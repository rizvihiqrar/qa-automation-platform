import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { execute, parseFlags, UsageError } from '../src/cli.ts';
import { CLI, EXAMPLES, sharedDb, tempDir } from './helpers.ts';

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const spawn = (args: string[]): { status: number | null; stdout: string; stderr: string } => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: tempDir() });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

describe('arguments', () => {
  test('a flag with a value and a plain flag', () => {
    const f = parseFlags(['--db', 'x', '--force'], ['--db'], ['--force']);
    assert.equal(f.values.get('--db'), 'x');
    assert.ok(f.plain.has('--force'));
  });
  test('an unknown option is refused', () => assert.throws(() => parseFlags(['--nope'], [], []), /Unknown option --nope/));
  test('a stray word is refused', () => assert.throws(() => parseFlags(['hello'], [], []), /Unexpected argument "hello"/));
  test('a flag with no value is refused', () => assert.throws(() => parseFlags(['--db'], ['--db'], []), /--db needs a value/));
  test('a flag followed by another flag has no value', () => assert.throws(() => parseFlags(['--db', '--force'], ['--db'], ['--force']), UsageError));
  test('a repeated flag is refused', () => assert.throws(() => parseFlags(['--db', 'a', '--db', 'b'], ['--db'], []), /twice/));
});

describe('commands and exit codes', () => {
  test('no command: exit 2 with the usage', () => {
    const r = execute([]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Give a command/);
    assert.match(r.stderr, /upload-audit generate/);
  });
  test('unknown command: exit 2', () => assert.equal(execute(['explode']).code, 2));
  test('generate without --db: exit 2', () => assert.match(execute(['generate']).stderr, /Give the database file with --db/));
  test('generate builds the file and the seeded list beside it', () => {
    const dir = tempDir();
    const r = execute(['generate', '--db', path.join(dir, 'a.db')]);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /20 seeded problems/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'seeded-problems.json'), 'utf8')).length, 20);
  });
  test('generate matches the checked-in seeded list', () => {
    const dir = tempDir();
    execute(['generate', '--db', path.join(dir, 'a.db')]);
    assert.equal(fs.readFileSync(path.join(dir, 'seeded-problems.json'), 'utf8'), fs.readFileSync(path.join(EXAMPLES, 'seeded-problems.json'), 'utf8'));
  });
  test('generate --clean lists no problems', () => {
    const dir = tempDir();
    const r = execute(['generate', '--db', path.join(dir, 'a.db'), '--clean']);
    assert.match(r.stdout, /clean, no seeded problems/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'seeded-problems.json'), 'utf8')), []);
  });
  test('generate --seeded writes the list where asked', () => {
    const dir = tempDir();
    execute(['generate', '--db', path.join(dir, 'a.db'), '--seeded', path.join(dir, 'mine.json')]);
    assert.ok(fs.existsSync(path.join(dir, 'mine.json')));
  });
  test('generate will not overwrite a file without --force', () => {
    const dir = tempDir();
    const db = path.join(dir, 'a.db');
    fs.writeFileSync(db, 'precious');
    const r = execute(['generate', '--db', db]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /already exists\. Use --force/);
    assert.equal(fs.readFileSync(db, 'utf8'), 'precious');
  });
  test('generate --force replaces it', () => {
    const dir = tempDir();
    const db = path.join(dir, 'a.db');
    fs.writeFileSync(db, 'old');
    assert.equal(execute(['generate', '--db', db, '--force']).code, 0);
    assert.ok(fs.statSync(db).size > 10000);
  });
  for (const bad of ['abc', '-1', '1.5', '', '1234567890']) {
    test(`generate --seed ${JSON.stringify(bad)} is refused`, () => {
      const r = execute(['generate', '--db', path.join(tempDir(), 'a.db'), '--seed', bad || ' ']);
      assert.equal(r.code, 2);
      assert.match(r.stderr, /--seed needs a whole number/);
    });
  }
  test('run on the seeded database: exit 1 and a table', () => {
    const r = execute(['run', '--db', sharedDb(true).file]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /Ran 8 queries: 20 problems in 6 of 6 problem checks\./);
  });
  test('run on the clean database: exit 0', () => {
    const r = execute(['run', '--db', sharedDb(false).file]);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /Ran 8 queries: 0 problems in 0 of 6 problem checks\./);
  });
  test('run writes no files unless --out is given', () => {
    const dir = path.dirname(sharedDb(true).file);
    const before = fs.readdirSync(dir).sort();
    execute(['run', '--db', sharedDb(true).file]);
    assert.deepEqual(fs.readdirSync(dir).sort(), before);
  });
  test('run --out writes 8 CSV files and the index', () => {
    const out = path.join(tempDir(), 'o');
    const r = execute(['run', '--db', sharedDb(true).file, '--out', out]);
    assert.equal(fs.readdirSync(out).length, 9);
    assert.match(r.stdout, /Wrote 8 CSV files and index\.json/);
  });
  test('run --only runs just those', () => {
    const r = execute(['run', '--db', sharedDb(true).file, '--only', 'upload-gaps']);
    assert.match(r.stdout, /Ran 1 query: 3 problems/);
  });
  test('run --only with an unknown name: exit 2', () => assert.equal(execute(['run', '--db', sharedDb(true).file, '--only', 'nope']).code, 2));
  test('run with a missing database: exit 2 and no file created', () => {
    const db = path.join(tempDir(), 'none.db');
    const r = execute(['run', '--db', db]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /does not exist/);
    assert.equal(fs.existsSync(db), false);
  });
  test('run without --db: exit 2', () => assert.equal(execute(['run']).code, 2));
  test('run with a query folder that does not exist: exit 2', () => assert.equal(execute(['run', '--db', sharedDb(true).file, '--sql', path.join(tempDir(), 'nope')]).code, 2));
  test('run refuses a query folder with a write in it, writes nothing and leaves the database alone', () => {
    const sql = tempDir();
    const head = '-- Title: Ok\n-- Kind: summary\n-- Finds: something useful here\n-- Why: because it matters\n';
    fs.writeFileSync(path.join(sql, 'fine.sql'), `${head}SELECT 1 AS a`);
    fs.writeFileSync(path.join(sql, 'evil.sql'), `${head}DELETE FROM upload_lines`);
    const db = sharedDb(true).file;
    const before = sha(db);
    const out = path.join(tempDir(), 'o');
    const r = execute(['run', '--db', db, '--sql', sql, '--out', out]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /evil\.sql: it contains the write word DELETE/);
    assert.equal(fs.existsSync(out), false);
    assert.equal(sha(db), before);
  });
  test('run with a custom folder uses it', () => {
    const sql = tempDir();
    fs.writeFileSync(path.join(sql, 'one.sql'), '-- Title: One\n-- Kind: summary\n-- Finds: one number from a table\n-- Why: to prove the folder is used\nSELECT count(*) AS n FROM uploads');
    const r = execute(['run', '--db', sharedDb(true).file, '--sql', sql]);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /Ran 1 query/);
  });
  test('run with an unknown option: exit 2 and the usage', () => assert.match(execute(['run', '--db', 'x', '--verbose']).stderr, /Unknown option --verbose[\s\S]*Usage/));
  test('dashboard with no run before it: exit 2 and says what to run', () => {
    const r = execute(['dashboard', '--in', tempDir()]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Run the queries first/);
  });
  test('dashboard after a run writes dashboard.html in that folder', () => {
    const out = tempDir();
    execute(['run', '--db', sharedDb(true).file, '--out', out]);
    const r = execute(['dashboard', '--in', out]);
    assert.equal(r.code, 0);
    assert.ok(fs.readFileSync(path.join(out, 'dashboard.html'), 'utf8').startsWith('<!DOCTYPE html>'));
  });
  test('dashboard --out writes where asked', () => {
    const out = tempDir();
    execute(['run', '--db', sharedDb(true).file, '--out', out]);
    const file = path.join(tempDir(), 'sub', 'page.html');
    assert.equal(execute(['dashboard', '--in', out, '--out', file]).code, 0);
    assert.ok(fs.existsSync(file));
  });
  test('dashboard without --in: exit 2', () => assert.equal(execute(['dashboard']).code, 2));
});

describe('as a real process', () => {
  test('exit code 1 and a table when problems are found', () => {
    const r = spawn(['run', '--db', sharedDb(true).file]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Upload Gaps: 3 found/);
    assert.equal(r.stderr, '');
  });
  test('exit code 0 on the clean database', () => assert.equal(spawn(['run', '--db', sharedDb(false).file]).status, 0));
  test('exit code 2 and the usage on a bad command', () => {
    const r = spawn(['nope']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Usage:/);
  });
  test('the whole chain works: generate, run, dashboard', () => {
    const dir = tempDir();
    const db = path.join(dir, 'x.db');
    assert.equal(spawn(['generate', '--db', db]).status, 0);
    assert.equal(spawn(['run', '--db', db, '--out', dir]).status, 1);
    assert.equal(spawn(['dashboard', '--in', dir]).status, 0);
    assert.ok(fs.existsSync(path.join(dir, 'dashboard.html')));
  });
});
