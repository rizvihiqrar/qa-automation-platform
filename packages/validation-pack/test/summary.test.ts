import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHtml, renderMarkdown } from '../src/summary.ts';
import { buildMatrix, executionFindings, staticFindings } from '../src/trace.ts';
import type { Execution, RequirementsDoc } from '../src/trace.ts';
import type { Script } from '../src/scripts.ts';

const doc: RequirementsDoc = { system: 'Desk <b>one</b>', version: '1.0.0', requirements: [{ id: 'URS-01', text: 'Say "yes" & mean | it', risk: 'low' }, { id: 'URS-02', text: 'Second', risk: 'low' }] };
const step = { text: 'do <it>', expected: 'works', run: async () => ({ ok: true, actual: '' }) };
const scripts: Script[] = [{ id: 'OQ-01', phase: 'OQ', title: 'First', requirements: ['URS-01'], steps: [step] }, { id: 'OQ-02', phase: 'OQ', title: 'Second', requirements: ['URS-02'], steps: [step] }];
const exec = (ok2: boolean): Execution => ({
  system: doc.system, version: doc.version, started_at: '2026-12-28T09:00:00.000Z', finished_at: '2026-12-28T09:00:05.000Z', defect: ok2 ? null : 'weak-chain', node: 'v24', api: 'http://x',
  scripts: [
    { id: 'OQ-01', phase: 'OQ', title: 'First', requirements: ['URS-01'], ok: true, steps: [{ n: 1, text: 'do <it>', expected: 'works', actual: 'worked', ok: true, negative: false }] },
    { id: 'OQ-02', phase: 'OQ', title: 'Second', requirements: ['URS-02'], ok: ok2, steps: [{ n: 1, text: 'do <it>', expected: 'works', actual: ok2 ? 'worked' : 'broke | badly', ok: ok2, negative: false }] },
  ],
});
const make = (ok2: boolean) => { const e = exec(ok2); const rows = buildMatrix(doc, scripts, e); const findings = [...staticFindings(doc, scripts), ...executionFindings(rows, e)]; return { e, rows, findings }; };

test('a clean run says Qualified with its counts, and names the system, version, interface and run time', () => {
  const { e, rows, findings } = make(true);
  const md = renderMarkdown(doc, rows, e, findings);
  assert.match(md, /\*\*Conclusion: Qualified\.\*\* 2 of 2 requirements pass; 2 of 2 steps pass\./);
  assert.match(md, /version 1\.0\.0/);
  assert.match(md, /2026-12-28T09:00:00\.000Z to 2026-12-28T09:00:05\.000Z/);
  assert.match(md, /## Deviations\n\nNone\./);
  assert.match(md, /Seeded fault for this run: none/);
});

test('a failed step says Not qualified, names the deviation with what was expected and what happened, and shows the cross', () => {
  const { e, rows, findings } = make(false);
  const md = renderMarkdown(doc, rows, e, findings);
  assert.match(md, /\*\*Conclusion: Not qualified\.\*\* 1 of 2 requirements pass; 1 of 2 steps pass\./);
  assert.match(md, /- OQ-02 step 1 failed: do <it>\. Expected: works\. Actual: broke \| badly/);
  assert.match(md, /✗ fail/);
  assert.match(md, /Seeded fault for this run: weak-chain/);
});

test('the markdown table survives a pipe in the text, and the report asks a person to sign it', () => {
  const { e, rows, findings } = make(false);
  const md = renderMarkdown(doc, rows, e, findings);
  assert.ok(md.includes('Say "yes" & mean \\| it'));
  assert.match(md, /AI-drafted report/);
  assert.match(md, /Prepared by \(name, date\):/);
  assert.match(md, /Approved by \(name, date\):/);
});

test('the HTML says the verdict in words and a mark as well as colour, in a status region, and escapes everything', () => {
  for (const ok of [true, false]) {
    const { e, rows, findings } = make(ok);
    const html = renderHtml(doc, rows, e, findings);
    assert.match(html, /role="status"/);
    assert.ok(html.includes(ok ? '&#10003; Qualified' : '&#10007; Not qualified'));
    assert.doesNotMatch(html, /<b>one<\/b>/);
    assert.match(html, /Desk &lt;b&gt;one&lt;\/b&gt;/);
    assert.match(html, /do &lt;it&gt;/);
    assert.match(html, /Say &quot;yes&quot; &amp; mean \| it/);
    assert.doesNotMatch(html, /<script/);
    assert.doesNotMatch(html, /src=|href=/);
    assert.match(html, /prefers-reduced-motion/);
  }
});

test('a requirement with no script shows as not tested and makes the whole run Not qualified', () => {
  const lonely: RequirementsDoc = { ...doc, requirements: [...doc.requirements, { id: 'URS-03', text: 'Third', risk: 'low' }] };
  const e = exec(true); const rows = buildMatrix(lonely, scripts, e); const findings = [...staticFindings(lonely, scripts), ...executionFindings(rows, e)];
  const md = renderMarkdown(lonely, rows, e, findings);
  assert.match(md, /URS-03: Third \| low \| none \| 0 \| 0 \| ○ not tested/);
  assert.match(md, /Not qualified/);
  assert.match(md, /URS-03 has no script that proves it/);
});
