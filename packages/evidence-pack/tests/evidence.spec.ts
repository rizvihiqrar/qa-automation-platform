import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { captureAll, captureScenario, oneLine, type CapturedRun } from '../src/capture.ts';
import { esc, renderEvidenceHtml, slug, stepFile, type ReportMeta } from '../src/html.ts';
import { sha256, verifyPack, writePack } from '../src/pack.ts';
import { buildPage } from '../src/page.ts';
import { toPlaywrightJson } from '../src/results.ts';
import { SCENARIOS } from '../src/scenarios.ts';

// EP-xx: the pack is complete, honest about failures, readable by the Release Gate, and shows when it was changed.
// One clean capture and one capture with the seeded defect are shared by the tests (the capture is the slow part).
test.describe.configure({ mode: 'serial' });

const META: ReportMeta = { subject: 'Lantern Freight expense claim form', release: '2.8.0', browser: 'Test browser', generatedAt: '2026-12-28 09:00 UTC' };
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
let page: Page;
let clean: CapturedRun[];
let buggy: CapturedRun[];
const tmp: string[] = [];
const tmpDir = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-')); tmp.push(d); return d; };

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120000);
  page = await browser.newPage();
  clean = await captureAll(page, SCENARIOS);
  buggy = await captureAll(page, SCENARIOS, { seededBug: true });
});
test.afterAll(async () => { await page.close(); for (const d of tmp) fs.rmSync(d, { recursive: true, force: true }); });

const allSteps = (runs: CapturedRun[]) => runs.flatMap((r) => r.steps);
const releaseGate = async () => (await import(pathToFileURL(path.resolve(import.meta.dirname, '../../release-gate/src/adapters.js')).href)) as { fromPlaywright: (name: string, report: unknown) => { passed: boolean; counts: { passed: number; failed: number; flaky: number }; detail: string } };

test('EP-01 the page under test refuses an empty claim and accepts a valid one', async () => {
  await page.setContent(buildPage());
  await page.getByRole('button', { name: 'Submit Claim' }).click();
  await expect(page.getByRole('alert')).toContainText('Enter the employee name.');
  await page.locator('#name').fill('Ana'); await page.locator('#amount').fill('10'); await page.locator('#category').selectOption('Meals');
  await page.getByRole('button', { name: 'Submit Claim' }).click();
  await expect(page.getByRole('status')).toHaveText('Claim received: Ana, $10.00, Meals.');
});

test('EP-02 a clean run passes every scenario and every step', async () => {
  expect(clean.map((r) => r.id)).toEqual(['small-claim', 'empty-form', 'large-claim-needs-approver']);
  for (const r of clean) expect(r.status, r.title).toBe('passed');
  expect(allSteps(clean)).toHaveLength(10);
  expect(allSteps(clean).every((s) => s.status === 'passed' && !s.error)).toBe(true);
});

test('EP-03 every step that ran has a real PNG, and the pictures show different states', async () => {
  const pngs = allSteps(clean).map((s) => s.png);
  for (const p of pngs) { expect(p).toBeDefined(); expect([...(p as Uint8Array).slice(0, 8)]).toEqual(PNG_MAGIC); expect((p as Uint8Array).length).toBeGreaterThan(1000); }
  // A step that only checks (the last step of empty-form) leaves the page as it was, so not every pair differs; but each scenario ends on a different picture than it began.
  for (const r of clean) expect(sha256(r.steps[r.steps.length - 1]?.png as Uint8Array), `${r.id} last picture differs from the first`).not.toBe(sha256(r.steps[0]?.png as Uint8Array));
  expect(new Set(pngs.map((p) => sha256(p as Uint8Array))).size).toBe(7); // 10 pictures: the 3 blank forms are one picture, and the check-only step repeats the one before
});

test('EP-04 the seeded defect fails one scenario at the right step, with the reason and a picture of the failure', async () => {
  expect(buggy.filter((r) => r.status === 'failed').map((r) => r.id)).toEqual(['large-claim-needs-approver']);
  const run = buggy.find((r) => r.id === 'large-claim-needs-approver') as CapturedRun;
  expect(run.steps.map((s) => s.status)).toEqual(['passed', 'passed', 'passed', 'failed']);
  const bad = run.steps[3] as CapturedRun['steps'][number];
  expect(bad.error).toContain('$1250.50');
  expect(bad.error).toContain('$1250.');
  expect(bad.png).toBeDefined();
});

test('EP-05 after a failed step the later steps are marked not-run and have no picture, and a page that cannot be photographed fails its step', async ({ browser }) => {
  const scenario = { id: 'x', title: 'x', steps: [
    { title: 'fails', run: async () => { throw new Error('boom'); } },
    { title: 'later one', run: async () => {} },
    { title: 'later two', run: async () => {} },
  ] };
  const run = await captureScenario(page, scenario);
  expect(run.status).toBe('failed');
  expect(run.steps.map((s) => s.status)).toEqual(['failed', 'not-run', 'not-run']);
  expect(run.steps[1]?.png).toBeUndefined();
  expect(run.steps[2]?.png).toBeUndefined();
  // A page that closes during a step cannot be photographed: that is the step's failure, not a crash of the whole build.
  const gone = await browser.newPage();
  const crashed = await captureScenario(gone, { id: 'y', title: 'y', steps: [{ title: 'closes the page', run: async (p) => { await p.close(); } }, { title: 'after', run: async () => {} }] });
  expect(crashed.steps.map((s) => s.status)).toEqual(['failed', 'not-run']);
  expect(crashed.steps[0]?.error).toMatch(/^Could not take the screenshot/);
  expect(crashed.steps[0]?.png).toBeUndefined();
});

test('EP-06 the results file has the Playwright JSON shape, with the right counts', async () => {
  const good = toPlaywrightJson(clean);
  expect(good.stats).toEqual({ expected: 3, unexpected: 0, flaky: 0, skipped: 0 });
  const bad = toPlaywrightJson(buggy);
  expect(bad.stats).toEqual({ expected: 2, unexpected: 1, flaky: 0, skipped: 0 });
  const failing = bad.suites[0]?.specs.find((s) => !s.ok);
  expect(failing?.tests[0]?.results[0]?.error?.message).toMatch(/^Step 4 \(Name an approver and submit/);
});

test('EP-07 the Release Gate reads the results file: a clean pack passes it and a failing pack blocks it', async () => {
  const { fromPlaywright } = await releaseGate();
  const a = fromPlaywright('evidence', toPlaywrightJson(clean));
  expect(a.passed).toBe(true);
  expect(a.counts).toMatchObject({ passed: 3, failed: 0, flaky: 0 });
  const b = fromPlaywright('evidence', toPlaywrightJson(buggy));
  expect(b.passed).toBe(false);
  expect(b.detail).toBe('2/3 passed, 1 failed, 0 flaky');
  // A pack with no scenarios must not pass: the Release Gate treats zero tests as a block.
  expect(fromPlaywright('evidence', toPlaywrightJson([])).passed).toBe(false);
});

test('EP-08 the written results.json is the one the Release Gate reads, read back from disk', async () => {
  const dir = tmpDir();
  writePack(dir, buggy, META);
  const { fromPlaywright } = await releaseGate();
  const fromDisk = fromPlaywright('evidence', JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')));
  expect(fromDisk.passed).toBe(false);
  expect(fromDisk.counts.failed).toBe(1);
});

test('EP-09 screenshots are numbered in step order with a readable name, in a folder per scenario', async () => {
  const dir = tmpDir();
  const m = writePack(dir, clean, META);
  const shots = m.files.map((f) => f.path).filter((p) => p.endsWith('.png'));
  expect(shots).toHaveLength(10);
  expect(shots).toContain('steps/small-claim/01-open-the-claim-form.png');
  expect(shots).toContain('steps/large-claim-needs-approver/04-name-an-approver-and-submit-accepted-wit.png');
  for (const s of shots) expect(s).toMatch(/^steps\/[a-z0-9-]+\/\d\d-[a-z0-9-]+\.png$/);
  expect(m.summary).toEqual({ scenarios: 3, passed: 3, failed: 0, screenshots: 10 });
});

test('EP-10 the HTML report is one file: no outside links, a picture for every step that ran, and it states the verdict', async () => {
  const html = renderEvidenceHtml(buggy, META);
  expect(html).not.toMatch(/(?:src|href)=["']https?:/i);
  expect(html).not.toMatch(/<script/i);
  expect(html.match(/<img /g)).toHaveLength(allSteps(buggy).filter((s) => s.png).length);
  expect(html).toContain('✖ 1 of 3 scenarios failed');
  expect(renderEvidenceHtml(clean, META)).toContain('✔ All 3 scenarios passed');
  expect(html).toContain('made 2026-12-28 09:00 UTC');
});

test('EP-11 a failed step is marked in words and symbols, not by colour alone', async () => {
  const html = renderEvidenceHtml(buggy, META);
  expect(html).toContain('<span class="tag">✖ Failed</span>');
  expect(html).toContain('<span class="tag">✔ Passed</span>');
  expect(html).toMatch(/figure\.failed \{[^}]*border-style: double/);
});

test('EP-12 text from a scenario is escaped in the report, and an error is one safe line', async () => {
  const evil: CapturedRun = { id: 'a"b', title: '<img src=x onerror=alert(1)>', status: 'failed', steps: [{ n: 1, title: '</h2><script>x</script>', status: 'failed', error: oneLine('line one\n\u001b[31mred\u001b[0m <b>bold</b>'), durationMs: 1 }] };
  const html = renderEvidenceHtml([evil], { ...META, subject: '<s>', release: '"1"' });
  expect(html).not.toContain('<script>x');
  expect(html).not.toContain('<img src=x');
  expect(html).not.toContain('<s>');
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(esc(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  expect(oneLine('a\n\n  b\t\u001b[31mc\u001b[0m')).toBe('a b c');
  expect(oneLine('x'.repeat(400))).toHaveLength(300);
});

test('EP-13 file names are safe: lower case, hyphens, at most 40 characters, never empty', async () => {
  expect(slug('Fill in a $48.20 meal claim')).toBe('fill-in-a-48-20-meal-claim');
  expect(slug('../../etc/passwd')).toBe('etc-passwd');
  expect(slug('!!!')).toBe('step');
  expect(slug('a'.repeat(100))).toHaveLength(40);
  expect(slug('word '.repeat(20)).endsWith('-')).toBe(false);
  const step = { n: 3, title: '../x', status: 'passed' as const, durationMs: 0 };
  expect(stepFile({ id: '../../up', title: '', status: 'passed', steps: [step] }, step)).toBe('steps/up/03-x.png');
});

test('EP-14 the same input makes the same pack, byte for byte, and a rebuild into the same folder leaves nothing from the first', async () => {
  const a = writePack(tmpDir(), clean, META);
  const b = writePack(tmpDir(), clean, META);
  expect(b).toEqual(a);
  // A second pack with fewer pictures, written over the first: the extra pictures must go.
  const fewer = clean.map((r, i) => (i === 0 ? { ...r, status: 'failed' as const, steps: r.steps.map((s, j) => (j === 2 ? { n: s.n, title: s.title, status: 'not-run' as const, durationMs: 0 } : s)) } : r));
  const dir = tmpDir();
  writePack(dir, clean, META);
  const m = writePack(dir, fewer, META);
  expect(m.summary.screenshots).toBe(9);
  expect(fs.existsSync(path.join(dir, 'steps/small-claim/03-submit-it.png'))).toBe(false);
  expect(verifyPack(dir)).toMatchObject({ ok: true, problems: [] });
});

test('EP-15 the manifest lists every file with its size and SHA-256, and a fresh pack verifies', async () => {
  const dir = tmpDir();
  const m = writePack(dir, clean, META);
  expect(m.files).toHaveLength(12); // 10 pictures + results.json + evidence.html
  for (const f of m.files) {
    const data = fs.readFileSync(path.join(dir, f.path));
    expect(f.bytes).toBe(data.length);
    expect(f.sha256).toBe(sha256(data));
  }
  expect(verifyPack(dir)).toMatchObject({ ok: true, problems: [] });
});

test('EP-16 verify catches a changed picture, a changed report, a missing file and an extra file', async () => {
  const dir = tmpDir();
  writePack(dir, clean, META);
  const shot = path.join(dir, 'steps/small-claim/01-open-the-claim-form.png');
  const bytes = fs.readFileSync(shot); bytes[bytes.length - 20] = (bytes[bytes.length - 20] as number) ^ 0xff; fs.writeFileSync(shot, bytes);
  fs.appendFileSync(path.join(dir, 'evidence.html'), '<!-- edited -->');
  fs.rmSync(path.join(dir, 'results.json'));
  fs.writeFileSync(path.join(dir, 'extra.txt'), 'hello');
  const r = verifyPack(dir);
  expect(r.ok).toBe(false);
  expect(r.problems.sort()).toEqual([
    'evidence.html: changed since the pack was made',
    'extra.txt: not in the manifest',
    'results.json: missing',
    'steps/small-claim/01-open-the-claim-form.png: changed since the pack was made',
  ]);
});

test('EP-17 verify says so plainly when the manifest is missing or broken', async () => {
  const dir = tmpDir();
  expect(verifyPack(dir)).toEqual({ ok: false, problems: ['manifest.json is missing'] });
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{nope');
  expect(verifyPack(dir).problems).toEqual(['manifest.json is not valid JSON']);
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
  expect(verifyPack(dir).problems).toEqual(['manifest.json has no file list']);
  // An entry that points outside the folder is reported, never read.
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ files: [{ path: '../secret.txt', bytes: 1, sha256: 'x' }, { path: '/etc/hosts', bytes: 1, sha256: 'x' }] }));
  expect(verifyPack(dir).problems.sort()).toEqual(['../secret.txt: a path outside the pack folder', '/etc/hosts: a path outside the pack folder']);
  // A manifest rewritten along with the files passes on its own, and is caught by the SHA-256 that was kept.
  const pack = tmpDir();
  writePack(pack, clean, META);
  const kept = sha256(fs.readFileSync(path.join(pack, 'manifest.json')));
  expect(verifyPack(pack, kept).ok).toBe(true);
  writePack(pack, buggy, META);
  expect(verifyPack(pack).ok).toBe(true);
  expect(verifyPack(pack, kept)).toMatchObject({ ok: false, problems: ['manifest.json: does not match the SHA-256 you kept'] });
});
