import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseDescriptions } from '../src/config.ts';
import { diagramLines } from '../src/dictionary.ts';
import { renderHtml } from '../src/html.ts';
import { renderMarkdown } from '../src/markdown.ts';
import { dictOf, SHOP } from './helpers.ts';

const md = (statements: string[], opts: Parameters<typeof dictOf>[1] = {}): string => renderMarkdown(dictOf(statements, opts));
const page = (statements: string[], opts: Parameters<typeof dictOf>[1] = {}): string => renderHtml(dictOf(statements, opts));
const SHOP_DESC = parseDescriptions('{"customers":{"description":"People.","columns":{"id":"The id.","name":"The name."}},"orders":{"columns":{"id":"The order."}}}');

describe('the Markdown dictionary', () => {
  const text = md(SHOP, { descriptions: SHOP_DESC, title: 'Shop' });
  test('starts with the title', () => assert.match(text, /^# Data Dictionary: Shop\n/));
  test('has the three top headings in order', () => assert.deepEqual([...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ['Overview', 'Relationships', 'Tables']));
  test('every heading is Title Case', () => {
    for (const m of text.matchAll(/^#{1,4} (.+)$/gm)) {
      const h = m[1] as string;
      if (/^(customers|orders)$/.test(h)) continue;
      for (const w of h.replace(/^Data Dictionary: /, '').split(' ')) assert.match(w, /^[A-Z]/, `${h}: ${w}`);
    }
  });
  test('has a heading for each table in name order', () => assert.deepEqual([...text.matchAll(/^### (.+)$/gm)].map((m) => m[1]), ['customers', 'orders']));
  test('lists the columns with their type and required flag', () => assert.match(text, /\| id \| INTEGER \| No \|  \| Primary Key \| The id\. \|/));
  test('marks a NOT NULL column as required', () => assert.match(text, /\| name \| TEXT \| Yes \|/));
  test('marks a column without a description', () => assert.match(text, /\| email \| TEXT \| No \|  \|  \| Needs A Description \|/));
  test('marks a table without a description', () => assert.match(text, /- Description: Needs A Description/));
  test('counts what needs a description', () => assert.match(text, /- Needs A Description: 3 columns and 1 table or view/));
  test('says how many columns have a description', () => assert.match(text, /- Columns With A Description: 3 of 6/));
  test('lists the relationship with its columns', () => assert.match(text, /- orders \(customer_id\) -> customers \(id\)/));
  test('draws the plain-text diagram', () => assert.match(text, /```text\norders -> customers\n```/));
  test('lists the index of a table', () => assert.match(text, /\| idx_orders_customer \| index \| No \| customer_id \| No \|/));
  test('lists the foreign key of a table with its actions', () => assert.match(text, /\| customer_id \| customers \(id\) \| NO ACTION \| NO ACTION \|/));
  test('shows sample rows with NULL in italics', () => assert.match(text, /\| 2 \| Bram \| \*NULL\* \|/));
  test('says how many rows were shown and the cut limit', () => assert.match(text, /The first 2 rows\. Text over 40 characters is cut and ends with an ellipsis\./));
  test('is LF only and ends with one newline', () => {
    assert.doesNotMatch(text, /\r/);
    assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'));
  });
  test('is the same every time', () => assert.equal(md(SHOP, { descriptions: SHOP_DESC, title: 'Shop' }), text));
  test('has no timestamp', () => assert.doesNotMatch(text, /20\d\d-\d\d-\d\d|generated on/i));
  test('has no row counts, so adding data does not make the docs stale', () => assert.equal(md(SHOP, { config: { sampleRows: 0 } }), md([...SHOP, "INSERT INTO customers VALUES (3, 'Cleo', NULL)"], { config: { sampleRows: 0 } })));
  test('with sample_rows 0 there is no Sample Rows section', () => assert.doesNotMatch(md(SHOP, { config: { sampleRows: 0 } }), /Sample Rows/));
  test('an empty table says No rows', () => assert.match(md(['CREATE TABLE e (a)']), /#### Sample Rows\n\nNo rows\./));
  test('an empty database says so', () => assert.match(md([]), /The database has no tables or views\./));
  test('an empty database says no foreign keys', () => assert.match(md([]), /No foreign keys are declared\./));
  test('an empty database has zero counts', () => assert.match(md([]), /- Tables: 0\n- Views: 0\n- Columns: 0/));
  test('a view is shown as a view with no primary key line', () => {
    const v = md(['CREATE TABLE t (a)', 'CREATE VIEW v AS SELECT a FROM t']);
    assert.match(v, /### v\n\n- Description: Needs A Description\n- Kind: View\n\n/);
  });
  test('shows a composite primary key with positions', () => assert.match(md(['CREATE TABLE t (a, b, PRIMARY KEY (b, a))']), /\| a \| \(none\) \| No \|  \| Primary Key \(2 of 2\) \|/));
  test('shows the Primary Key line for a composite key', () => assert.match(md(['CREATE TABLE t (a, b, PRIMARY KEY (b, a))']), /- Primary Key: b, a\n/));
  test('shows a composite foreign key as one row', () => assert.match(md(['CREATE TABLE p (a, b, PRIMARY KEY (a, b))', 'CREATE TABLE c (x, y, FOREIGN KEY (x, y) REFERENCES p (a, b))']), /\| x, y \| p \(a, b\) \|/));
  test('shows a self reference', () => assert.match(md(['CREATE TABLE e (id INTEGER PRIMARY KEY, boss INTEGER REFERENCES e (id))']), /^e -> e$/m));
  test('shows a missing target table', () => assert.match(md(['CREATE TABLE c (x REFERENCES ghosts (id))']), /^c -> ghosts \(table is missing\)$/m));
  test('shows a WITHOUT ROWID and STRICT table', () => assert.match(md(['CREATE TABLE s (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID, STRICT']), /- Kind: Table, Without Rowid, Strict/));
  test('shows a generated column', () => assert.match(md(['CREATE TABLE g (a INTEGER, b INTEGER GENERATED ALWAYS AS (a + 1) VIRTUAL)']), /\| b \| INTEGER \| No \|  \| Generated \|/));
  test('shows a default value', () => assert.match(md(["CREATE TABLE d (s TEXT DEFAULT 'open')"]), /\| s \| TEXT \| No \| 'open' \|/));
  test('says which columns are masked and shows ***', () => {
    const m = md(SHOP, { config: { mask: ['email'] } });
    assert.match(m, /- Masked In Samples: email/);
    assert.match(m, /\| 1 \| Ada \| \*\*\* \|/);
    assert.doesNotMatch(m, /ada@example/);
  });
  test('the title is escaped', () => assert.match(md([], { title: 'a|b\nc' }), /^# Data Dictionary: a\\\|b\\\\nc\n/));
});

describe('descriptions found whatever the letter case', () => {
  test('a table and column described in another case are described in the dictionary', () => {
    const t = md(['CREATE TABLE "Customers" ("Email" TEXT)'], { descriptions: parseDescriptions('{"customers":{"description":"People.","columns":{"email":"The address."}}}') });
    assert.match(t, /- Description: People\./);
    assert.match(t, /\| Email \| TEXT \| No \|  \|  \| The address\. \|/);
    assert.doesNotMatch(t, /Needs A Description\n|\| Needs A Description \|\n/);
  });
  test('a real mismatch is still Needs A Description', () => assert.match(md(['CREATE TABLE t (a)'], { descriptions: parseDescriptions('{"t":{"columns":{"b":"x"}}}') }), /\| a \| \(none\) \| No \|  \|  \| Needs A Description \|/));
});

describe('hostile names and values in the Markdown', () => {
  const hostile = ['a|b', 'x\ny', '`tick`', '<script>', '[l](u)', '*bold*', '## heading', '| a | b |', '\\', '```', '_it_'];
  for (const n of hostile) {
    test(`a table called ${JSON.stringify(n)} makes one heading and no stray structure`, () => {
      const q = `"${n.replaceAll('"', '""')}"`;
      const t = md([`CREATE TABLE ${q} (a TEXT)`, `INSERT INTO ${q} VALUES ('v')`]);
      assert.equal([...t.matchAll(/^### /gm)].length, 1);
      assert.equal([...t.matchAll(/^## /gm)].length, 3);
      assert.doesNotMatch(t, /(^|[^\\])<script>/);
    });
  }
  const values = ['a|b', 'line1\nline2', '<img src=x onerror=1>', '`code`', '# not a heading', '- not a list', '| x |', '[a](http://x)', '*', '\u0001', '\u2028'];
  for (const v of values) {
    test(`a sample value ${JSON.stringify(v)} stays inside its cell`, () => {
      const t = md(['CREATE TABLE s (a TEXT)', `INSERT INTO s VALUES ('${v.replaceAll("'", "''")}')`]);
      const after = t.split('#### Sample Rows\n\n')[1] as string;
      const block = after.split('\n\n')[0] as string;
      assert.equal(block.split('\n').length, 3, 'a header, a rule and one row');
      assert.equal([...t.matchAll(/^#{1,4} /gm)].length, 7);
    });
  }
  test('a pipe in a value is escaped, so the row keeps its cell count', () => {
    const t = md(['CREATE TABLE s (a TEXT, b TEXT)', "INSERT INTO s VALUES ('x|y', 'z')"]);
    assert.match(t, /\| x\\\|y \| z \|/);
  });
  test('a newline in a value shows as an escape, not a line break', () => assert.match(md(['CREATE TABLE s (a TEXT)', "INSERT INTO s VALUES ('a' || char(10) || 'b')"]), /\| a\\\\nb \|/));
  test('a description with a pipe is escaped', () => assert.match(md(['CREATE TABLE s (a TEXT)'], { descriptions: parseDescriptions('{"s":{"columns":{"a":"x | y"}}}') }), /x \\\| y \|/));
  test('a diagram line with a newline in the name stays on one line', () => {
    const t = md(['CREATE TABLE "a\nb" (id PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES "a\nb" (id))']);
    assert.match(t, /^c -> a\\nb$/m);
  });
  test('a name with backticks cannot close the diagram fence', () => {
    const t = md(['CREATE TABLE "```" (id PRIMARY KEY)', 'CREATE TABLE c (x REFERENCES "```" (id))']);
    assert.match(t, /^````text\nc -> ```\n````$/m);
  });
  test('diagramLines lists each pair once', () => assert.deepEqual(diagramLines([{ from: 'a', fromColumns: ['x'], to: 'b', toColumns: ['id'], targetExists: true, onDelete: '' }, { from: 'a', fromColumns: ['y'], to: 'b', toColumns: ['id'], targetExists: true, onDelete: '' }]), ['a -> b']));
});

describe('the HTML page', () => {
  const html = page(SHOP, { descriptions: SHOP_DESC, title: 'Shop' });
  test('is a complete document', () => assert.match(html, /^<!DOCTYPE html>\n<html lang="en">[\s\S]*<\/html>\n$/));
  test('has a title and one h1', () => {
    assert.match(html, /<title>Data Dictionary: Shop<\/title>/);
    assert.equal([...html.matchAll(/<h1>/g)].length, 1);
  });
  test('has a role="status" summary', () => assert.match(html, /<p class="status" role="status">2 tables, 0 views, 6 columns/));
  test('says what needs a description in words', () => assert.match(html, /Needs A Description: 3 columns and 1 table or view/));
  test('shows a missing description as text in a flag, not colour alone', () => assert.match(html, /<span class="flag">Needs A Description<\/span>/));
  test('the flag has a border as well as a colour', () => assert.match(html, /\.flag\{[^}]*border:2px dashed/));
  test('has no script and no external address', () => {
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /https?:|\/\/[a-z]/i);
    assert.doesNotMatch(html, /<link|<img|@import|url\(/i);
  });
  test('locks itself down with a content security policy', () => assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"/));
  test('follows the light and dark setting of the reader', () => assert.match(html, /prefers-color-scheme:dark/));
  test('declares both colour schemes', () => assert.match(html, /color-scheme:light dark/));
  test('every link target is 44 pixels high at least', () => assert.match(html, /nav a\{[^}]*min-height:44px;min-width:44px/));
  test('has a visible focus style', () => assert.match(html, /:focus-visible\{outline:3px solid/));
  test('respects reduced motion', () => assert.match(html, /prefers-reduced-motion:reduce/));
  test('has a viewport tag', () => assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/));
  test('the headings are in Title Case', () => assert.deepEqual([...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]), ['Overview', 'Relationships', 'Tables']));
  test('has one section per table with a matching heading id', () => {
    for (const m of html.matchAll(/<section class="table" id="(t\d+)" aria-labelledby="(t\d+-h)">/g)) assert.ok(html.includes(`<h3 id="${m[2]}">`));
    assert.equal([...html.matchAll(/<section class="table"/g)].length, 2);
  });
  test('every in-page link points at an id that exists', () => {
    for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${m[1]}"`), m[1]);
  });
  test('every table has column headers with scope', () => assert.equal([...html.matchAll(/<thead><tr><th scope="col">/g)].length, [...html.matchAll(/<table>/g)].length));
  test('scrolling tables are focusable regions with a name', () => assert.match(html, /<div class="scroll" role="region" aria-label="Columns of customers" tabindex="0">/));
  test('lists the relationship and the diagram', () => {
    assert.match(html, /<li>orders \(customer_id\) -&gt; customers \(id\)<\/li>/);
    assert.match(html, /<pre tabindex="0" role="region" aria-label="Relationship diagram"><code>orders -&gt; customers<\/code><\/pre>/);
  });
  test('shows NULL in italics', () => assert.match(html, /<span class="null">NULL<\/span>/));
  test('is the same every time', () => assert.equal(page(SHOP, { descriptions: SHOP_DESC, title: 'Shop' }), html));
  test('is LF only', () => assert.doesNotMatch(html, /\r/));
  test('an empty database makes a page that says so', () => assert.match(page([]), /The database has no tables or views\./));
  const clean = (x: string): string => x.replace(/[\u0000-\u001f\u2028]/g, '').trim();
  const hostile = ['<script>alert(1)</script>', '"><img src=x onerror=1>', "' onmouseover='x", '&amp;', '</style><script>x</script>', 'a\nb', '\u2028'];
  for (const h of hostile) {
    test(`a table, column and value called ${JSON.stringify(h)} are escaped everywhere`, () => {
      const q = `"${h.replaceAll('"', '""')}"`;
      const v = h.replaceAll("'", "''");
      const p = page([`CREATE TABLE ${q} (${q} TEXT)`, `INSERT INTO ${q} VALUES ('${v}')`], { descriptions: clean(h) === '' ? new Map() : parseDescriptions(JSON.stringify({ [clean(h)]: { description: clean(h) } })) });
      assert.doesNotMatch(p, /<script>alert|<img src=x|<script>x|onerror=1>|<\/style><script>/);
      assert.equal([...p.matchAll(/<script/gi)].length, 0);
      assert.equal([...p.matchAll(/<style>/g)].length, 1);
    });
  }
  test('a description is escaped', () => assert.match(page(['CREATE TABLE s (a)'], { descriptions: parseDescriptions('{"s":{"description":"<b>x</b> & y"}}') }), /&lt;b&gt;x&lt;\/b&gt; &amp; y/));
  test('the title is escaped in the title tag and the heading', () => {
    const p = page([], { title: '<i>x</i>' });
    assert.match(p, /<title>Data Dictionary: &lt;i&gt;x&lt;\/i&gt;<\/title>/);
    assert.match(p, /<h1>Data Dictionary: &lt;i&gt;x&lt;\/i&gt;<\/h1>/);
  });
  test('masked values show *** and the raw value is nowhere in the page', () => {
    const p = page(SHOP, { config: { mask: ['email'] } });
    assert.match(p, /<td>\*\*\*<\/td>/);
    assert.doesNotMatch(p, /ada@example/);
  });
});
