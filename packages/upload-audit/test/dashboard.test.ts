import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, test } from 'node:test';
import { execute } from '../src/cli.ts';
import { parseCsv, toCsv } from '../src/csv.ts';
import { buildDashboard, chartSvg, DashboardError, esc, readInput, writeDashboard, type Table } from '../src/dashboard.ts';
import { MANIFEST_FILE, type Manifest, type ManifestQuery } from '../src/runner.ts';
import { sharedDb, tempDir } from './helpers.ts';

const runInto = (problems: boolean): string => {
  const out = tempDir();
  execute(['run', '--db', sharedDb(problems).file, '--out', out]);
  return out;
};
const page = (problems: boolean): { html: string; dir: string; tables: Table[]; manifest: Manifest } => {
  const dir = runInto(problems);
  const { manifest, tables } = readInput(dir);
  return { html: buildDashboard(manifest, tables), dir, tables, manifest };
};
const withRows = page(true);
const clean = page(false);

const query = (over: Partial<ManifestQuery> = {}): ManifestQuery => ({ name: 'q', title: 'Q', kind: 'problem', finds: 'f', why: 'w', limits: '', columns: ['ref', 'a'], rows: 0, ...over });
const hand = (tables: Table[], over: Partial<Manifest> = {}): string => buildDashboard({ company: 'Co', periodStart: '2026-01-05', periodEnd: '2026-01-09', queries: tables.map((t) => t.query), ...over }, tables);
const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

describe('the page is self-contained', () => {
  const html = withRows.html;
  test('it is a complete HTML document in English', () => {
    assert.ok(html.startsWith('<!DOCTYPE html>\n<html lang="en">'));
    assert.ok(html.includes('<meta charset="utf-8">'));
    assert.ok(html.includes('name="viewport"'));
    assert.ok(html.trimEnd().endsWith('</html>'));
  });
  test('no web address appears anywhere in it', () => assert.doesNotMatch(html, /https?:|\/\/[a-z0-9.-]+\.[a-z]{2,}|ftp:|wss?:/i));
  test('it loads nothing from outside: no link, img, iframe, script src or import', () => {
    assert.doesNotMatch(html, /<link\b|<img\b|<iframe\b|<script[^>]*\ssrc=|@import|<object\b|<embed\b|<form\b/i);
  });
  test('the only url() points inside the page', () => {
    for (const m of html.matchAll(/url\(([^)]*)\)/g)) assert.match(m[1] as string, /^#[a-z]+$/);
  });
  test('the script makes no network calls and evaluates nothing', () => {
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1] as string;
    assert.doesNotMatch(script, /fetch|XMLHttpRequest|WebSocket|eval|Function\(|import\(|document\.write|innerHTML|localStorage|sendBeacon/);
  });
  test('the script is valid JavaScript', () => {
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1] as string;
    assert.doesNotThrow(() => new vm.Script(script));
  });
  test('there is exactly one script and one style block', () => {
    assert.equal((html.match(/<script>/g) ?? []).length, 1);
    assert.equal((html.match(/<style>/g) ?? []).length, 1);
  });
  test('it is small enough to email', () => assert.ok(Buffer.byteLength(html) < 100_000));
  test('two builds of the same input are identical', () => assert.equal(buildDashboard(withRows.manifest, withRows.tables), html));
  test('there is no NaN or undefined in the page', () => assert.doesNotMatch(html, /NaN|undefined|\[object/));
});

describe('the counts match the CSV files', () => {
  const cards = [...withRows.html.matchAll(/<li class="card (flagged|clear)"><span class="count">(\d+)<\/span> <span class="name">(.*?)<\/span>/g)];
  test('there is one card per problem query', () => assert.equal(cards.length, 6));
  for (const t of withRows.tables.filter((x) => x.query.kind === 'problem')) {
    test(`${t.query.name}: the card count is the number of CSV rows`, () => {
      const rows = parseCsv(fs.readFileSync(path.join(withRows.dir, `${t.query.name}.csv`), 'utf8')).rows.length;
      const card = cards.find((c) => c[3] === t.query.title);
      assert.equal(Number(card?.[2]), rows);
      assert.equal(card?.[1], rows > 0 ? 'flagged' : 'clear');
    });
    test(`${t.query.name}: the flagged table has a row for each CSV row`, () => {
      const section = withRows.html.match(new RegExp(`<section id="${t.query.name}"[\\s\\S]*?</section>`))?.[0] as string;
      assert.equal((section.match(/<tr>/g) ?? []).length - 1, t.rows.length);
    });
  }
  test('the status line gives the total', () => assert.match(withRows.html, /<p class="status" id="status" role="status">8 queries run\. 20 problems flagged in 6 of 6 problem checks\.<\/p>/));
  test('the totals on the cards add up to the status line', () => assert.equal(cards.reduce((n, c) => n + Number(c[2]), 0), 20));
  test('the clean database shows 0 everywhere and says nothing was flagged', () => {
    assert.match(clean.html, /0 problems flagged in 0 of 6/);
    assert.match(clean.html, /Nothing was flagged\./);
    assert.doesNotMatch(clean.html, /<section id=/);
    assert.equal((clean.html.match(/class="card clear"/g) ?? []).length, 6);
  });
  test('the flagged rows include the seeded gap days', () => {
    for (const d of ['2026-01-22', '2026-02-26', '2026-03-19']) assert.ok(withRows.html.includes(`<td>${d}</td>`), d);
  });
  test('every flagged section carries its count for the filter buttons', () => {
    assert.equal((withRows.html.match(/data-problem="1"/g) ?? []).length, 6);
    assert.match(withRows.html, /data-title="Upload Gaps" data-count="3"/);
  });
});

describe('values are escaped', () => {
  const evil = '<script>alert(1)</script>';
  const tables: Table[] = [{ query: query({ name: 'q', title: `T ${evil}`, finds: `f "${evil}"`, why: `w & ${evil}`, columns: ['ref', `c<b>`], rows: 1 }), columns: ['ref', 'c<b>'], rows: [[evil, `"><img src=x onerror=alert(1)> & 'q'`]] }];
  const html = hand(tables, { company: evil });
  test('a script tag in a value never reaches the page raw', () => assert.ok(!html.includes('<script>alert')));
  test('it is shown as text instead', () => assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;')));
  test('quotes, ampersands and angle brackets are escaped in cells', () => assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(1)&gt; &amp; &#39;q&#39;')));
  test('column headings are escaped', () => assert.ok(html.includes('<th scope="col">c&lt;b&gt;</th>')));
  test('the company name is escaped', () => assert.ok(!html.includes(`${evil} (made-up data)`)));
  test('an attribute built from a title is escaped', () => assert.ok(html.includes('data-title="T &lt;script&gt;')));
  test('there is only the one real script block', () => assert.equal((html.match(/<script/g) ?? []).length, 1));
  test('esc handles all five characters', () => assert.equal(esc(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;'));
  test('esc leaves plain text alone', () => assert.equal(esc('plain text 123'), 'plain text 123'));
  test('esc does not double-escape in one pass', () => assert.equal(esc('&amp;'), '&amp;amp;'));
});

describe('accessibility and layout', () => {
  const html = withRows.html;
  test('there is a skip link and a main landmark', () => {
    assert.ok(html.includes('<a class="skip" href="#main">'));
    assert.ok(html.includes('<main id="main">'));
  });
  test('there is one h1', () => assert.equal((html.match(/<h1>/g) ?? []).length, 1));
  test('there is exactly one role="status" element', () => assert.equal((html.match(/role="status"/g) ?? []).length, 1));
  test('every heading is in Title Case', () => {
    const heads = [...html.matchAll(/<h([123])[^>]*>(.*?)<\/h\1>/g)].map((m) => (m[2] as string).replace(/ \(\d+\)$/, ''));
    assert.ok(heads.length >= 10);
    for (const h of heads) assert.match(h, /^([A-Z][a-z]*)( [A-Z][a-z]*)*$/, h);
  });
  test('heading levels never skip', () => {
    const levels = [...html.matchAll(/<h([123])/g)].map((m) => Number(m[1]));
    for (let i = 1; i < levels.length; i += 1) assert.ok((levels[i] as number) - (levels[i - 1] as number) <= 1);
  });
  test('tables have column headers with scope', () => {
    assert.ok((html.match(/<th scope="col">/g) ?? []).length > 20);
    assert.equal((html.match(/<table>/g) ?? []).length, (html.match(/<thead>/g) ?? []).length);
  });
  test('scrolling table wrappers are labelled and reachable by keyboard', () => {
    const wraps = [...html.matchAll(/<div class="scroll"([^>]*)>/g)];
    assert.ok(wraps.length >= 8);
    for (const w of wraps) assert.match(w[1] as string, /role="region" aria-label="[^"]+" tabindex="0"/);
  });
  test('buttons and summaries are at least 44px high', () => {
    assert.match(html, /\.filters button\{min-height:44px;min-width:44px/);
    assert.match(html, /summary\{min-height:44px/);
  });
  test('light and dark colour schemes are both defined', () => {
    assert.match(html, /color-scheme:light dark/);
    assert.match(html, /@media \(prefers-color-scheme:dark\)/);
  });
  test('reduced motion switches animation and transitions off', () => {
    assert.match(html, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none!important;animation:none!important/);
  });
  test('the font stack starts with Roboto and falls back to system fonts', () => assert.match(html, /font-family:Roboto,"Segoe UI",system-ui,-apple-system/));
  test('focus is visible', () => assert.match(html, /:focus-visible\{outline:3px solid/));
  for (const [scheme, vars] of [['light', ':root{color-scheme:light dark;'], ['dark', '@media (prefers-color-scheme:dark){:root{']] as const) {
    const block = html.slice(html.indexOf(vars), html.indexOf('}', html.indexOf(vars)));
    const v = (n: string): string => block.match(new RegExp(`--${n}:(#[0-9a-f]{6})`))?.[1] as string;
    for (const [fg, bg] of [['fg', 'bg'], ['muted', 'bg'], ['fg', 'card'], ['muted', 'card'], ['accent', 'bg'], ['accent', 'card'], ['bad', 'card'], ['ok', 'card'], ['bad', 'bg'], ['bg', 'accent']] as const) {
      test(`${scheme} theme: ${fg} on ${bg} has contrast of at least 4.5`, () => assert.ok(contrast(v(fg), v(bg)) >= 4.5, `${contrast(v(fg), v(bg)).toFixed(2)}`));
    }
  }
  test('a problem is never shown by colour alone: each card says Flagged or None found', () => {
    assert.equal((html.match(/<span class="state">Flagged<\/span>/g) ?? []).length, 6);
    assert.equal((clean.html.match(/<span class="state">None found<\/span>/g) ?? []).length, 6);
  });
  test('the filter buttons show a check mark as well as a colour when pressed', () => assert.match(html, /aria-pressed="true"\]::before\{content:"\\2713/));
});

describe('the chart', () => {
  const days = [{ day: '2026-01-05', lines: 10 }, { day: '2026-01-06', lines: 0 }, { day: '2026-02-02', lines: 5 }];
  const svg = chartSvg(days);
  test('it is an image with a title and a description', () => {
    assert.match(svg, /role="img" aria-labelledby="chart-title chart-desc"/);
    assert.match(svg, /<title id="chart-title">Lines uploaded per working day<\/title>/);
    assert.match(svg, /<desc id="chart-desc">3 working days, the most lines in one day was 10, 1 day with no upload\.<\/desc>/);
  });
  test('each day has its own bar with a text tooltip', () => {
    assert.ok(svg.includes('<title>2026-01-05: 10 lines</title>'));
    assert.ok(svg.includes('<title>2026-01-06: no upload</title>'));
    assert.ok(svg.includes('<title>2026-02-02: 5 lines</title>'));
  });
  test('a day with no upload is a hatched shape, not only a different colour', () => {
    assert.equal((svg.match(/fill="url\(#hatch\)" class="gap"/g) ?? []).length, 1);
    assert.equal((svg.match(/class="bar"/g) ?? []).length, 2);
  });
  test('the months are named in text', () => {
    assert.ok(svg.includes('>Jan 2026<'));
    assert.ok(svg.includes('>Feb 2026<'));
  });
  test('the axis has labels for 0, the middle and the top', () => {
    for (const n of [0, 5, 10]) assert.ok(new RegExp(`class="axis">${n}<`).test(svg), String(n));
  });
  test('a legend in words explains the two kinds of bar', () => assert.match(svg, /Solid bar: lines uploaded that day\. Hatched bar: no upload that working day\./));
  test('a taller day has a taller bar', () => {
    const h = (title: string): number => Number(svg.match(new RegExp(`height="([\\d.]+)" class="bar"><title>${title}`))?.[1]);
    assert.ok(h('2026-01-05') > h('2026-02-02'));
  });
  test('all days empty still draws without NaN', () => assert.doesNotMatch(chartSvg([{ day: '2026-01-05', lines: 0 }]), /NaN|Infinity/));
  test('one day alone draws', () => assert.match(chartSvg([{ day: '2026-01-05', lines: 3 }]), /3 lines/));
  test('the page chart has a bar for every working day', () => {
    const svgPage = withRows.html.match(/<svg[\s\S]*<\/svg>/)?.[0] as string;
    assert.equal((svgPage.match(/class="bar"|class="gap"/g) ?? []).length, 68);
    assert.equal((svgPage.match(/class="gap"/g) ?? []).length, 3);
  });
  test('the gap days are also listed in plain text under the chart', () => {
    assert.ok(withRows.html.includes('Working days with no upload (3): 2026-01-22, 2026-02-26, 2026-03-19.'));
    assert.ok(clean.html.includes('Every working day has an upload.'));
  });
  test('the numbers behind the chart are in a table inside details', () => {
    assert.match(withRows.html, /<details><summary>Show The Numbers Behind The Chart<\/summary>\s*<div class="scroll"/);
  });
  test('the chart sits in a block that scales with the page', () => assert.match(svg, /width="100%"/));
});

describe('formula guards and damaged input', () => {
  const dirWith = (rows: string, columns = 'ref,a'): string => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, 'q.csv'), `${columns}\r\n${rows}`);
    fs.writeFileSync(path.join(d, MANIFEST_FILE), JSON.stringify({ company: 'c', periodStart: '', periodEnd: '', queries: [query({ columns: columns.split(',') })] }));
    return d;
  };
  test('a guarded value is shown without its apostrophe', () => {
    const t = readInput(dirWith("'-TEST,'@crew\r\n"));
    assert.deepEqual(t.tables[0]?.rows, [['-TEST', '@crew']]);
  });
  test('the other guarded starts are also reversed', () => {
    assert.deepEqual(readInput(dirWith("'=1+1,'+x\r\n")).tables[0]?.rows, [['=1+1', '+x']]);
  });
  test('an apostrophe that the guard would not add is kept', () => {
    assert.deepEqual(readInput(dirWith("it's,'quoted\r\n")).tables[0]?.rows, [["it's", "'quoted"]]);
  });
  test('a negative number is not touched', () => assert.deepEqual(readInput(dirWith('-5,-2.5\r\n')).tables[0]?.rows, [['-5', '-2.5']]));
  test('the page shows -TEST and @crew with no apostrophe', () => {
    const d = dirWith("'-TEST,'@crew\r\n");
    const { manifest, tables } = readInput(d);
    const html = buildDashboard(manifest, tables);
    assert.ok(html.includes('<td>-TEST</td>') && html.includes('<td>@crew</td>'));
    assert.ok(!html.includes('&#39;-TEST'));
  });
  test('a value written by toCsv and read by the dashboard comes back unchanged', () => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, 'q.csv'), toCsv(['ref', 'a'], [{ ref: '-TEST', a: '@crew' }, { ref: '=x', a: '-5' }]));
    fs.writeFileSync(path.join(d, MANIFEST_FILE), JSON.stringify({ company: 'c', periodStart: '', periodEnd: '', queries: [query()] }));
    assert.deepEqual(readInput(d).tables[0]?.rows, [['-TEST', '@crew'], ['=x', '-5']]);
  });
  const manifestWith = (queries: unknown): string => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, MANIFEST_FILE), JSON.stringify({ company: 'c', queries }));
    return d;
  };
  const damaged: Array<[string, unknown]> = [
    ['an entry that is null', [null]],
    ['an entry that is a number', [5]],
    ['an entry with no name', [{ title: 'T', kind: 'problem', columns: ['ref'] }]],
    ['an entry with a name that is not text', [{ name: 5, title: 'T', kind: 'problem', columns: ['ref'] }]],
    ['an entry with no columns', [{ name: 'q', title: 'T', kind: 'problem' }]],
    ['an entry whose columns are not text', [{ name: 'q', title: 'T', kind: 'problem', columns: [1] }]],
    ['a bad kind', [{ name: 'q', title: 'T', kind: 'maybe', columns: ['ref'] }]],
    ['no title', [{ name: 'q', kind: 'problem', columns: ['ref'] }]],
  ];
  for (const [label, queries] of damaged) {
    test(`${label} is a DashboardError, not a TypeError`, () => assert.throws(() => readInput(manifestWith(queries)), (e: Error) => e instanceof DashboardError && /query 1/.test(e.message)));
  }
  test('an index that is the JSON text null is a DashboardError', () => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, MANIFEST_FILE), 'null');
    assert.throws(() => readInput(d), DashboardError);
  });
  test('the command line exits 2 on a damaged index', () => {
    const r = execute(['dashboard', '--in', manifestWith([{ name: 'q' }])]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /query 1/);
  });
  test('chart ticks never repeat when the most lines in a day is 0', () => {
    const svg = chartSvg([{ day: '2026-01-05', lines: 0 }]);
    assert.equal((svg.match(/class="axis">0</g) ?? []).length, 1);
    assert.equal((svg.match(/class="grid"/g) ?? []).length, 2);
    assert.equal((svg.match(/class="axis">1</g) ?? []).length, 1);
  });
  test('chart ticks never repeat when the most lines in a day is 1', () => {
    const svg = chartSvg([{ day: '2026-01-05', lines: 1 }]);
    assert.equal((svg.match(/class="grid"/g) ?? []).length, 2);
    assert.equal((svg.match(/class="axis">1</g) ?? []).length, 1);
  });
  test('chart ticks are 3 when the maximum is 10', () => assert.equal((chartSvg([{ day: '2026-01-05', lines: 10 }]).match(/class="grid"/g) ?? []).length, 3));
});

describe('the filter script', () => {
  const script = withRows.html.match(/<script>([\s\S]*)<\/script>/)?.[1] as string;
  test('buttons are made by the script, so the page works without it', () => {
    assert.match(withRows.html, /<div class="filters" id="filters" role="group" aria-label="[^"]+"><\/div>/);
    assert.ok(script.includes("document.createElement('button')"));
    assert.ok(!withRows.html.includes('<button'));
  });
  test('each button says what it filters and sets aria-pressed', () => {
    assert.ok(script.includes("'aria-pressed'"));
    assert.ok(script.includes("'Show All'"));
  });
  test('the status line is updated for screen readers', () => assert.ok(script.includes('status.textContent')));
  test('sections are hidden with the hidden attribute', () => {
    assert.ok(script.includes('s.hidden ='));
    assert.match(withRows.html, /section\[hidden\]\{display:none\}/);
  });
  test('it runs against a minimal page and builds 7 buttons', () => {
    const made: Array<{ text: string; attrs: Record<string, string> }> = [];
    const sections = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, hidden: false, getAttribute: (n: string) => (n === 'data-title' ? `T${id}` : '2') }));
    const host = { appendChild: (b: unknown) => made.push(b as never) };
    const status = { textContent: 'start' };
    const ctx = {
      document: {
        querySelectorAll: () => sections,
        getElementById: (id: string) => (id === 'filters' ? host : id === 'status' ? status : sections.find((s) => s.id === id)),
        createElement: () => { const attrs: Record<string, string> = {}; return { text: '', attrs, setAttribute: (k: string, v: string) => { attrs[k] = v; }, getAttribute: (k: string) => attrs[k], addEventListener(_e: string, fn: () => void) { (this as { click?: () => void }).click = fn; }, set textContent(v: string) { (this as { text: string }).text = v; }, get textContent() { return (this as { text: string }).text; }, set type(_v: string) {} }; },
      },
      Array,
      String,
    };
    vm.runInNewContext(script, ctx);
    assert.equal(made.length, 7);
    assert.equal(made[0]?.attrs['aria-pressed'], 'true');
    (made[2] as unknown as { click: () => void }).click();
    assert.deepEqual(sections.map((s) => s.hidden), [true, false, true, true, true, true]);
    assert.equal(made[2]?.attrs['aria-pressed'], 'true');
    assert.equal(made[0]?.attrs['aria-pressed'], 'false');
    assert.equal(status.textContent, 'Showing Tb: 2 flagged.');
    (made[0] as unknown as { click: () => void }).click();
    assert.deepEqual(sections.map((s) => s.hidden), [false, false, false, false, false, false]);
    assert.equal(status.textContent, 'start');
  });
});

describe('reading the input', () => {
  test('a folder with no index is an error that says what to run', () => assert.throws(() => readInput(tempDir()), (e: Error) => e instanceof DashboardError && /Run the queries first/.test(e.message)));
  test('an index that is not JSON is an error', () => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, MANIFEST_FILE), '{nope');
    assert.throws(() => readInput(d), /not valid JSON/);
  });
  test('an index with no list of queries is an error', () => {
    const d = tempDir();
    fs.writeFileSync(path.join(d, MANIFEST_FILE), '{}');
    assert.throws(() => readInput(d), /no list of queries/);
  });
  test('a missing CSV is an error that names it', () => {
    const d = runInto(true);
    fs.rmSync(path.join(d, 'upload-gaps.csv'));
    assert.throws(() => readInput(d), /CSV for upload-gaps is missing/);
  });
  test('a CSV with different columns than the index is an error', () => {
    const d = runInto(true);
    fs.writeFileSync(path.join(d, 'upload-gaps.csv'), 'ref,other\r\n');
    assert.throws(() => readInput(d), /does not match index\.json/);
  });
  test('a query name that tries to leave the folder is refused', () => {
    const d = runInto(true);
    const m = JSON.parse(fs.readFileSync(path.join(d, MANIFEST_FILE), 'utf8')) as Manifest;
    (m.queries[0] as ManifestQuery).name = '../etc';
    fs.writeFileSync(path.join(d, MANIFEST_FILE), JSON.stringify(m));
    assert.throws(() => readInput(d), /valid name/);
  });
  test('no usage-by-day output means a message instead of a chart', () => {
    const html = hand([{ query: query({ rows: 0 }), columns: ['ref', 'a'], rows: [] }]);
    assert.match(html, /No usage-by-day output was found/);
    assert.doesNotMatch(html, /<svg/);
  });
  test('a usage-by-day with no rows says there is nothing to draw', () => {
    const html = hand([{ query: query({ name: 'usage-by-day', kind: 'summary', columns: ['day', 'lines'] }), columns: ['day', 'lines'], rows: [] }]);
    assert.match(html, /no days to draw/);
  });
  test('writeDashboard writes the file and reports its size', () => {
    const f = path.join(tempDir(), 'x', 'd.html');
    const r = writeDashboard(withRows.dir, f);
    assert.equal(r.bytes, fs.statSync(f).size);
  });
  test('the made-up company and the period are in the page', () => {
    assert.match(withRows.html, /Tasklane Field Services \(made-up data\), 2026-01-05 to 2026-04-10/);
  });
  test('the usage by uploader table is on the page', () => {
    assert.match(withRows.html, /<h2>Usage By Uploader<\/h2>/);
    assert.ok(withRows.html.includes('<td>dispatch-a</td>'));
  });
});
