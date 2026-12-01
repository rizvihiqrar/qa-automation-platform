// Reads JMeter's results file (a .jtl, CSV with a header row) and decides pass or fail
// against jmeter/limits.json: no failed samples, a p95 response time under the limit, enough
// samples to mean something, and every request in the plan present in the results (a request
// disabled by mistake would otherwise just vanish).

import fs from 'node:fs';

/** @typedef {{ label: string, elapsed: number, success: boolean, responseCode: string, failureMessage: string }} Sample */
/** @typedef {{ maxErrorPct: number, p95Ms: number, minSamples: number }} Limits */

/** Splits CSV text into rows, honouring double quotes (JMeter quotes a failure message that holds a comma). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/** @returns {Sample[]} */
export function readJtl(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`the results file has no ${name} column (is it CSV with a header row?)`);
    return i;
  };
  const [label, elapsed, success, code, message] = ['label', 'elapsed', 'success', 'responseCode', 'failureMessage'].map(col);
  return rows.map((r) => ({ label: r[label], elapsed: Number(r[elapsed]), success: r[success] === 'true', responseCode: r[code], failureMessage: r[message] ?? '' }));
}

/** Nearest-rank percentile: the value at or below which p% of the samples fall. */
export function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** @param {Sample[]} samples */
export function summarize(samples) {
  const labels = [...new Set(samples.map((s) => s.label))];
  const byLabel = labels.map((label) => {
    const mine = samples.filter((s) => s.label === label);
    return { label, count: mine.length, errors: mine.filter((s) => !s.success).length, p95: percentile(mine.map((s) => s.elapsed), 95) };
  });
  const errors = samples.filter((s) => !s.success);
  return {
    total: samples.length,
    errors: errors.length,
    errorPct: samples.length ? (errors.length / samples.length) * 100 : 0,
    p95: percentile(samples.map((s) => s.elapsed), 95),
    byLabel,
    failures: errors.slice(0, 5).map((s) => `${s.label}: ${s.responseCode} ${s.failureMessage}`.trim()),
  };
}

/**
 * @param {ReturnType<typeof summarize>} summary
 * @param {Limits} limits
 * @param {string[]} expectedLabels the request names in the plan
 * @returns {string[]} the broken limits; empty means pass
 */
export function gate(summary, limits, expectedLabels = []) {
  const problems = [];
  if (summary.total < limits.minSamples) problems.push(`only ${summary.total} samples, at least ${limits.minSamples} expected`);
  if (summary.errorPct > limits.maxErrorPct) problems.push(`${summary.errors} of ${summary.total} samples failed (${summary.errorPct.toFixed(1)}%, limit ${limits.maxErrorPct}%)`);
  if (summary.p95 > limits.p95Ms) problems.push(`p95 ${summary.p95} ms, limit ${limits.p95Ms} ms`);
  const seen = new Set(summary.byLabel.map((l) => l.label));
  for (const label of expectedLabels) if (!seen.has(label)) problems.push(`no results for "${label}"`);
  return problems;
}

/** The request (sampler) names in a .jmx plan, skipping any that are disabled. */
export function planLabels(jmxText) {
  return [...jmxText.matchAll(/<HTTPSamplerProxy\b([^>]*)>/g)]
    .filter((m) => !/enabled="false"/.test(m[1]))
    .map((m) => /testname="([^"]*)"/.exec(m[1])?.[1])
    .filter(Boolean)
    .map((name) => name.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
}

/** A Markdown table for the CI job summary. */
export function markdown(summary, problems) {
  const lines = [
    `### JMeter: ${problems.length ? 'FAIL' : 'pass'}`,
    '',
    `${summary.total} samples, ${summary.errors} failed, p95 ${summary.p95} ms`,
    '',
    '| Request | Samples | Failed | p95 ms |',
    '|---|---:|---:|---:|',
    ...summary.byLabel.map((l) => `| ${l.label} | ${l.count} | ${l.errors} | ${l.p95} |`),
  ];
  if (problems.length) lines.push('', ...problems.map((p) => `- ${p}`));
  if (summary.failures.length) lines.push('', 'First failures:', ...summary.failures.map((f) => `- ${f}`));
  return lines.join('\n') + '\n';
}

export const readFile = (p) => fs.readFileSync(p, 'utf8');
