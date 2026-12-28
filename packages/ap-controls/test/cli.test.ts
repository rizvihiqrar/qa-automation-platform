import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { execute, fsGuard, parseFlags, UsageError } from '../src/cli.ts';
import { InputError } from '../src/money.ts';
import { generateSample } from '../src/generate.ts';
import { CLI, IV_HEADER, PO_HEADER, RC_HEADER, SAMPLE, tempDir, VD_HEADER } from './helpers.ts';

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const spawn = (args: string[]): { status: number | null; stdout: string; stderr: string } => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: tempDir() });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const s = (name: string): string => path.join(SAMPLE, name);
const MATCH = ['--po', s('purchase-orders.csv'), '--receipts', s('receipts.csv'), '--invoices', s('invoices.csv'), '--config', s('ap-config.json')];
const VENDORS = ['--vendors', s('vendors.csv'), '--as-of', '2026-03-31'];
const CHECK = [...MATCH, ...VENDORS];

function files(over: Partial<Record<'po' | 'rc' | 'iv' | 'vd', string>> = {}): { po: string; rc: string; iv: string; vd: string; dir: string } {
  const dir = tempDir();
  const w = (name: string, text: string): string => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };
  return {
    dir,
    po: w('po.csv', over.po ?? `${PO_HEADER}\nPO-1,1,V1,P,EA,10,10.00,open\n`),
    rc: w('rc.csv', over.rc ?? `${RC_HEADER}\nR-1,PO-1,1,10\n`),
    iv: w('iv.csv', over.iv ?? `${IV_HEADER}\nI-1,V1,PO-1,1,10,EA,10.00\n`),
    vd: w('vd.csv', over.vd ?? `${VD_HEADER}\nV1,Test,2030-01-01,none,no\n`),
  };
}

describe('arguments', () => {
  test('a flag with a value and a plain flag', () => { const f = parseFlags(['--po', 'x', '--json'], ['--po'], ['--json']); assert.equal(f.values.get('--po'), 'x'); assert.ok(f.plain.has('--json')); });
  test('an unknown option is refused', () => assert.throws(() => parseFlags(['--nope'], [], []), /Unknown option --nope/));
  test('a stray word is refused', () => assert.throws(() => parseFlags(['hello'], [], []), /Unexpected argument "hello"/));
  test('a flag with no value is refused', () => assert.throws(() => parseFlags(['--po'], ['--po'], []), /--po needs a value/));
  test('a flag followed by another flag has no value', () => assert.throws(() => parseFlags(['--po', '--json'], ['--po'], ['--json']), UsageError));
  test('a repeated flag is refused', () => assert.throws(() => parseFlags(['--po', 'a', '--po', 'b'], ['--po'], []), /twice/));
});

describe('commands and exit codes', () => {
  test('no command: exit 2 with the usage', () => { const r = execute([]); assert.equal(r.code, 2); assert.match(r.stderr, /Give a command/); assert.match(r.stderr, /ap-controls match/); });
  test('unknown command: exit 2', () => assert.equal(execute(['explode']).code, 2));
  test('match without --po: exit 2', () => assert.match(execute(['match']).stderr, /Give the purchase order file with --po/));
  test('match without --receipts: exit 2', () => assert.match(execute(['match', '--po', s('purchase-orders.csv')]).stderr, /--receipts/));
  test('vendors without --as-of: exit 2 (it never guesses today)', () => assert.match(execute(['vendors', '--vendors', s('vendors.csv')]).stderr, /Give the as-of date with --as-of/));
  test('vendors with a bad --as-of: exit 2', () => { const r = execute(['vendors', '--vendors', s('vendors.csv'), '--as-of', '2026-02-30']); assert.equal(r.code, 2); assert.match(r.stderr, /not a real YYYY-MM-DD date/); });
  test('vendors with a text --as-of: exit 2', () => assert.equal(execute(['vendors', '--vendors', s('vendors.csv'), '--as-of', 'today']).code, 2));
  test('an unknown option is exit 2', () => assert.equal(execute(['match', '--nope']).code, 2));
  test('a missing file is exit 2 and names the file', () => { const r = execute(['match', '--po', 'nowhere.csv', '--receipts', 'a', '--invoices', 'b']); assert.equal(r.code, 2); assert.match(r.stderr, /purchase order file nowhere\.csv does not exist/); });
  test('a folder instead of a file is exit 2', () => assert.match(execute(['match', '--po', tempDir(), '--receipts', 'a', '--invoices', 'b']).stderr, /is not a file/));
  test('match on the sample finds exceptions: exit 1', () => assert.equal(execute(['match', ...MATCH]).code, 1));
  test('vendors on the sample finds holds: exit 1', () => assert.equal(execute(['vendors', ...VENDORS]).code, 1));
  test('check on the sample: exit 1', () => assert.equal(execute(['check', ...CHECK]).code, 1));
  test('check prints the three parts', () => { const t = execute(['check', ...CHECK]).stdout; assert.match(t, /Three-way match: 29 lines, 20 matched, 2 partial, 7 exceptions\./); assert.match(t, /6 held, 6 clear/); assert.match(t, /1 invoice line would pay a held vendor, 996\.90 in total/); });
  test('match: a clean set is exit 0', () => { const f = files(); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]).code, 0); });
  test('vendors: a clean list is exit 0', () => { const f = files(); assert.equal(execute(['vendors', '--vendors', f.vd, '--as-of', '2026-03-31']).code, 0); });
  test('check: a clean set is exit 0', () => { const f = files(); assert.equal(execute(['check', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--vendors', f.vd, '--as-of', '2026-03-31']).code, 0); });
  test('match: only partial lines is still exit 0', () => { const f = files({ rc: `${RC_HEADER}\nR-1,PO-1,1,4\n`, iv: `${IV_HEADER}\nI-1,V1,PO-1,1,4,EA,10.00\n` }); const r = execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]); assert.equal(r.code, 0); assert.match(r.stdout, /1 partial/); });
  test('match: one exception is exit 1', () => { const f = files({ iv: `${IV_HEADER}\nI-1,V1,PO-1,1,10,EA,10.01\n` }); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]).code, 1); });
  test('match: the price tolerance flag turns that exception into a match', () => { const f = files({ iv: `${IV_HEADER}\nI-1,V1,PO-1,1,10,EA,10.01\n` }); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--price-tolerance-cents', '1']).code, 0); });
  test('match: the quantity tolerance flag works', () => { const f = files({ iv: `${IV_HEADER}\nI-1,V1,PO-1,1,11,EA,10.00\n` }); const a = ['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]; assert.equal(execute(a).code, 1); assert.equal(execute([...a, '--qty-tolerance', '1']).code, 0); });
  test('a flag beats the config file', () => { const f = files({ iv: `${IV_HEADER}\nI-1,V1,PO-1,1,10,EA,10.05\n` }); const cfgFile = path.join(f.dir, 'c.json'); fs.writeFileSync(cfgFile, '{"price_tolerance_cents":5}'); const a = ['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--config', cfgFile]; assert.equal(execute(a).code, 0); assert.equal(execute([...a, '--price-tolerance-cents', '4']).code, 1); });
  test('a bad tolerance flag is exit 2', () => { const f = files(); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--qty-tolerance', '-1']).code, 2); });
  test('a text tolerance flag is exit 2', () => { const f = files(); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--price-tolerance-cents', 'two']).code, 2); });
  test('a bad config file is exit 2', () => { const f = files(); const c = path.join(f.dir, 'c.json'); fs.writeFileSync(c, '{"typo":1}'); const r = execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--config', c]); assert.equal(r.code, 2); assert.match(r.stderr, /unknown setting "typo"/); });
  test('--warn-days changes who is held', () => { const f = files({ vd: `${VD_HEADER}\nV1,T,2026-04-20,none,no\n` }); const a = ['vendors', '--vendors', f.vd, '--as-of', '2026-03-31']; assert.equal(execute(a).code, 1); assert.equal(execute([...a, '--warn-days', '10']).code, 0); });
  test('the warning window can come from the config file', () => { const f = files({ vd: `${VD_HEADER}\nV1,T,2026-04-20,none,no\n` }); const c = path.join(f.dir, 'c.json'); fs.writeFileSync(c, '{"expiry_warning_days":10}'); assert.equal(execute(['vendors', '--vendors', f.vd, '--as-of', '2026-03-31', '--config', c]).code, 0); });
});

describe('bad input is exit 2 and says which file', () => {
  const cases: Array<[string, Partial<Record<'po' | 'rc' | 'iv' | 'vd', string>>, RegExp]> = [
    ['an empty PO file', { po: '' }, /purchase orders \(po\.csv\): the file has no header row/],
    ['an empty receipts file', { rc: '' }, /receipts \(rc\.csv\)/],
    ['an empty invoices file', { iv: '' }, /invoices \(iv\.csv\)/],
    ['a PO file missing a column', { po: 'po_number,line\nPO-1,1\n' }, /missing columns/],
    ['a text quantity in the receipts', { rc: `${RC_HEADER}\nR-1,PO-1,1,ten\n` }, /receipts \(rc\.csv\) row 2, column qty_received/],
    ['NaN as an invoice price', { iv: `${IV_HEADER}\nI-1,V1,PO-1,1,1,EA,NaN\n` }, /column unit_price/],
    ['an unclosed quote', { iv: `${IV_HEADER}\n"I-1,V1,PO-1,1,1,EA,1\n` }, /never closed/],
  ];
  for (const [name, over, re] of cases) {
    test(`${name}`, () => { const f = files(over); const r = execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]); assert.equal(r.code, 2); assert.match(r.stderr, re); assert.equal(r.stdout, ''); });
  }
  test('an empty vendor file', () => { const f = files({ vd: '' }); const r = execute(['vendors', '--vendors', f.vd, '--as-of', '2026-03-31']); assert.equal(r.code, 2); assert.match(r.stderr, /vendors \(vd\.csv\)/); });
  test('a bad on_hold value', () => { const f = files({ vd: `${VD_HEADER}\nV1,T,2030-01-01,none,perhaps\n` }); assert.equal(execute(['vendors', '--vendors', f.vd, '--as-of', '2026-03-31']).code, 2); });
  test('check stops on the first bad file and prints no tables', () => { const f = files({ po: '' }); const r = execute(['check', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--vendors', f.vd, '--as-of', '2026-03-31']); assert.equal(r.code, 2); assert.equal(r.stdout, ''); });
  test('a bad file with --out writes nothing', () => { const f = files({ po: '' }); const out = path.join(f.dir, 'out'); execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv, '--out', out]); assert.equal(fs.existsSync(out), false); });
  test('a file with a byte order mark and CRLF works', () => { const f = files({ po: `\ufeff${PO_HEADER}\r\nPO-1,1,V1,P,EA,10,10.00,open\r\n` }); assert.equal(execute(['match', '--po', f.po, '--receipts', f.rc, '--invoices', f.iv]).code, 0); });
});

describe('--json', () => {
  test('match --json prints valid JSON and nothing else', () => { const r = execute(['match', ...MATCH, '--json']); const j = JSON.parse(r.stdout); assert.deepEqual(j.summary, { matched: 20, partial: 2, exceptions: 7 }); });
  test('vendors --json', () => { const j = JSON.parse(execute(['vendors', ...VENDORS, '--json']).stdout); assert.equal(j.held.length, 6); assert.equal(j.as_of, '2026-03-31'); });
  test('check --json has all three parts', () => { const j = JSON.parse(execute(['check', ...CHECK, '--json']).stdout); assert.deepEqual(Object.keys(j), ['match', 'vendors', 'held_payments']); assert.equal(j.held_payments.count, 1); });
  test('--json keeps the exit code', () => assert.equal(execute(['check', ...CHECK, '--json']).code, 1));
  test('--json output ends with a newline', () => assert.ok(execute(['match', ...MATCH, '--json']).stdout.endsWith('}\n')));
  test('--json with --out still writes the files but prints only JSON', () => { const out = path.join(tempDir(), 'o'); const r = execute(['match', ...MATCH, '--json', '--out', out]); JSON.parse(r.stdout); assert.ok(fs.existsSync(path.join(out, 'report.json'))); });
  test('the JSON on screen is the JSON in report.json', () => { const out = path.join(tempDir(), 'o'); const r = execute(['check', ...CHECK, '--json', '--out', out]); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8')), JSON.parse(r.stdout)); });
});

describe('read only, and --out is the only place it writes', () => {
  test('the input files are byte for byte the same after check', () => {
    const before = ['purchase-orders.csv', 'receipts.csv', 'invoices.csv', 'vendors.csv', 'ap-config.json'].map((n) => sha(s(n)));
    execute(['check', ...CHECK, '--out', path.join(tempDir(), 'o')]);
    assert.deepEqual(['purchase-orders.csv', 'receipts.csv', 'invoices.csv', 'vendors.csv', 'ap-config.json'].map((n) => sha(s(n))), before);
  });
  test('without --out nothing is written in the working folder', () => {
    const cwd = tempDir();
    spawnSync(process.execPath, [CLI, 'check', ...CHECK], { cwd });
    assert.deepEqual(fs.readdirSync(cwd), []);
  });
  test('with --out the folder holds exactly the six files', () => { const out = path.join(tempDir(), 'o'); execute(['check', ...CHECK, '--out', out]); assert.deepEqual(fs.readdirSync(out).sort(), ['held-payments.csv', 'match-exceptions.csv', 'match-matched.csv', 'match-partial.csv', 'report.json', 'vendor-holds.csv']); });
  test('match --out writes four files', () => { const out = path.join(tempDir(), 'o'); execute(['match', ...MATCH, '--out', out]); assert.equal(fs.readdirSync(out).length, 4); });
  test('vendors --out writes two files', () => { const out = path.join(tempDir(), 'o'); execute(['vendors', ...VENDORS, '--out', out]); assert.deepEqual(fs.readdirSync(out).sort(), ['report.json', 'vendor-holds.csv']); });
  test('the console says what it wrote', () => { const out = path.join(tempDir(), 'o'); assert.match(execute(['match', ...MATCH, '--out', out]).stdout, /Wrote 4 files to /); });
  test('the exceptions CSV has one row per exception', () => { const out = path.join(tempDir(), 'o'); execute(['match', ...MATCH, '--out', out]); assert.equal(fs.readFileSync(path.join(out, 'match-exceptions.csv'), 'utf8').trim().split('\r\n').length, 8); });
  test('the source never imports a write call outside report.ts and cli.ts', () => {
    const dir = path.join(path.dirname(CLI));
    for (const name of fs.readdirSync(dir)) {
      if (['report.ts', 'cli.ts'].includes(name)) continue;
      assert.doesNotMatch(fs.readFileSync(path.join(dir, name), 'utf8'), /writeFileSync|appendFileSync|mkdirSync|rmSync|unlinkSync|renameSync|createWriteStream/, name);
    }
  });
  test('report.ts writes only inside the folder it is given', () => assert.doesNotMatch(fs.readFileSync(path.join(path.dirname(CLI), 'report.ts'), 'utf8'), /writeFileSync\((?!path\.join\(folder)/));
});

describe('operating system errors exit 2, never 1', () => {
  const notAFolder = (): string => { const f = path.join(tempDir(), 'a-file'); fs.writeFileSync(f, 'x'); return f; };
  test('--out that is an existing file: exit 2 with a plain message (match)', () => { const r = execute(['match', ...MATCH, '--out', notAFolder()]); assert.equal(r.code, 2); assert.match(r.stderr, /Could not write to --out/); assert.equal(r.stdout, ''); });
  test('--out that is an existing file: exit 2 (vendors)', () => assert.equal(execute(['vendors', ...VENDORS, '--out', notAFolder()]).code, 2));
  test('--out that is an existing file: exit 2 (check)', () => assert.equal(execute(['check', ...CHECK, '--out', notAFolder()]).code, 2));
  test('--out below a file (the parent is not a folder): exit 2', () => assert.equal(execute(['check', ...CHECK, '--out', path.join(notAFolder(), 'sub')]).code, 2));
  test('--json with a bad --out is still exit 2 and prints no JSON', () => { const r = execute(['check', ...CHECK, '--json', '--out', notAFolder()]); assert.equal(r.code, 2); assert.equal(r.stdout, ''); });
  test('generate --out that is an existing file: exit 2', () => { const r = execute(['generate', '--out', notAFolder()]); assert.equal(r.code, 2); assert.match(r.stderr, /Could not write to --out/); });
  test('an input given as a folder: exit 2', () => assert.equal(execute(['check', '--po', tempDir(), '--receipts', s('receipts.csv'), '--invoices', s('invoices.csv'), '--vendors', s('vendors.csv'), '--as-of', '2026-03-31']).code, 2));
  test('a config given as a folder: exit 2', () => assert.equal(execute(['match', '--po', s('purchase-orders.csv'), '--receipts', s('receipts.csv'), '--invoices', s('invoices.csv'), '--config', tempDir()]).code, 2));
  test('fsGuard turns an EACCES error into an InputError with the code', () => assert.throws(() => fsGuard('Could not read x', () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }); }), (e: unknown) => e instanceof InputError && /Could not read x: EACCES, permission denied/.test(e.message)));
  test('fsGuard turns an error with no code into an InputError', () => assert.throws(() => fsGuard('Could not write', () => { throw new Error('disk full'); }), /Could not write: disk full/));
  test('fsGuard leaves an InputError alone and returns a value when nothing fails', () => { assert.equal(fsGuard('x', () => 5), 5); assert.throws(() => fsGuard('x', () => { throw new InputError('mine'); }), /^InputError: mine$|mine/); });
  test('a read that fails after the file was found is exit 2 (the file is replaced by a folder of the same name between stat and read)', () => {
    // readFileSync on a path that is a folder gives EISDIR; the guard covers it even when stat said "file"
    assert.throws(() => fsGuard('The x file could not be read', () => fs.readFileSync(tempDir(), 'utf8')), InputError);
  });
  test('as a real process: --out that is a file exits 2', () => { const r = spawn(['check', ...CHECK, '--out', notAFolder()]); assert.equal(r.status, 2); assert.match(r.stderr, /Could not write to --out/); assert.equal(r.stdout, ''); });
  test('as a real process: an input that is a folder exits 2', () => assert.equal(spawn(['match', '--po', tempDir(), '--receipts', 'a', '--invoices', 'b']).status, 2));
  test('as a real process: generate over a file exits 2', () => assert.equal(spawn(['generate', '--out', notAFolder()]).status, 2));
});

describe('generate', () => {
  test('writes the five files and the seeded list', () => { const out = path.join(tempDir(), 'g'); const r = execute(['generate', '--out', out]); assert.equal(r.code, 0); assert.deepEqual(fs.readdirSync(out).sort(), ['ap-config.json', 'invoices.csv', 'purchase-orders.csv', 'receipts.csv', 'seeded-problems.json', 'vendors.csv']); });
  test('says how many seeded problems', () => assert.match(execute(['generate', '--out', path.join(tempDir(), 'g')]).stdout, /16 seeded problems and 4 boundary cases/));
  test('refuses to overwrite without --force', () => { const out = path.join(tempDir(), 'g'); execute(['generate', '--out', out]); const r = execute(['generate', '--out', out]); assert.equal(r.code, 2); assert.match(r.stderr, /already exists\. Use --force/); });
  test('--force replaces', () => { const out = path.join(tempDir(), 'g'); execute(['generate', '--out', out]); assert.equal(execute(['generate', '--out', out, '--force']).code, 0); });
  test('--seed changes the amounts', () => { const a = path.join(tempDir(), 'a'); const b = path.join(tempDir(), 'b'); execute(['generate', '--out', a, '--seed', '1']); execute(['generate', '--out', b, '--seed', '2']); assert.notEqual(fs.readFileSync(path.join(a, 'purchase-orders.csv'), 'utf8'), fs.readFileSync(path.join(b, 'purchase-orders.csv'), 'utf8')); });
  test('a bad --seed is exit 2', () => assert.equal(execute(['generate', '--out', path.join(tempDir(), 'g'), '--seed', 'x']).code, 2));
  test('a negative --seed is exit 2', () => assert.equal(execute(['generate', '--out', path.join(tempDir(), 'g'), '--seed', '-3']).code, 2));
  test('without --out is exit 2', () => assert.equal(execute(['generate']).code, 2));
  test('the seeded list written matches the generator', () => { const out = path.join(tempDir(), 'g'); execute(['generate', '--out', out]); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'seeded-problems.json'), 'utf8')), generateSample().seeded); });
  test('the generated files, run with the printed settings, find the seeded problems (exit 1)', () => { const out = path.join(tempDir(), 'g'); execute(['generate', '--out', out]); const f = (n: string): string => path.join(out, n); assert.equal(execute(['check', '--po', f('purchase-orders.csv'), '--receipts', f('receipts.csv'), '--invoices', f('invoices.csv'), '--vendors', f('vendors.csv'), '--config', f('ap-config.json'), '--as-of', '2026-03-31']).code, 1); });
});

describe('as a real process', () => {
  test('check on the sample exits 1 and prints the tables', () => { const r = spawn(['check', ...CHECK]); assert.equal(r.status, 1); assert.match(r.stdout, /PAYMENTS TO HELD VENDORS: 1/); assert.equal(r.stderr, ''); });
  test('a bad command exits 2 with the usage on stderr', () => { const r = spawn(['nope']); assert.equal(r.status, 2); assert.match(r.stderr, /Usage:/); assert.equal(r.stdout, ''); });
  test('--json on stdout parses', () => JSON.parse(spawn(['vendors', ...VENDORS, '--json']).stdout));
  test('a missing file exits 2', () => assert.equal(spawn(['match', '--po', 'x', '--receipts', 'y', '--invoices', 'z']).status, 2));
});
