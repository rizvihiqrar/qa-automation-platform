import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkMonitoring, exportedMetrics, metricsInExpr, MIN_FOR_SECONDS, parseDashboard, parseYaml, RULES, seconds } from '../src/monitor.ts';
import { byId, changed, failedIds, inputs, METRICS_SAMPLE } from './helpers.ts';

describe('reading metric names', () => {
  test('a histogram exports its bucket, sum and count names too', () => {
    const names = exportedMetrics(METRICS_SAMPLE);
    for (const n of ['deskqueue_http_request_duration_seconds', 'deskqueue_http_request_duration_seconds_bucket', 'deskqueue_http_request_duration_seconds_sum', 'deskqueue_http_request_duration_seconds_count', 'deskqueue_tickets_open']) assert.ok(names.has(n), n);
  });
  test('a counter does not export bucket names', () => {
    assert.ok(!exportedMetrics(METRICS_SAMPLE).has('deskqueue_http_requests_total_bucket'));
  });
  test('metricsInExpr finds metrics and skips functions, labels, durations, numbers and keywords', () => {
    assert.deepEqual(metricsInExpr('sum by (route) (rate(deskqueue_http_requests_total{status=~"5.."}[1m])) / sum(rate(deskqueue_http_requests_total[1m])) > 0.05'), ['deskqueue_http_requests_total']);
    assert.deepEqual(metricsInExpr('histogram_quantile(0.95, sum by (le) (rate(x_bucket[5m]))) > 0.5'), ['x_bucket']);
    assert.deepEqual(metricsInExpr('up{job="desk-queue"} == 0'), ['up']);
    assert.deepEqual(metricsInExpr('a_total and on (job) b_total offset 5m'), ['a_total', 'b_total']);
    assert.deepEqual(metricsInExpr('count(up == 1) without (instance)'), ['up']);
  });
  test('a metric name that appears in a label value is not read as a metric', () => {
    assert.deepEqual(metricsInExpr('up{job="deskqueue_requests_total"}'), ['up']);
    assert.deepEqual(metricsInExpr('sum(rate(a_total[1m])) > 1e3'), ['a_total']);
    assert.deepEqual(metricsInExpr('rate(a_total[$__interval]) > $threshold'), ['a_total']);
  });
  test('seconds reads Prometheus durations', () => {
    assert.equal(seconds('15s'), 15);
    assert.equal(seconds('1m'), 60);
    assert.equal(seconds('2h'), 7200);
    assert.equal(seconds('500ms'), 0.5);
    assert.equal(seconds('1m30s'), 90);
    assert.equal(seconds('2h30m'), 9000);
    assert.equal(seconds('1m 30s'), 0);
    assert.equal(seconds(undefined), 0);
    assert.equal(seconds('soon'), 0);
  });
  test('broken files are errors that say which file', () => {
    assert.throws(() => parseYaml('a: [', 'the alerts file'), /the alerts file is not valid YAML/);
    assert.throws(() => parseDashboard('{'), /not valid JSON/);
  });
});

describe('the rule list', () => {
  test('has seven rules MP-1 to MP-7 and the real files pass all of them', () => {
    assert.deepEqual(RULES.map((r) => r.id), Array.from({ length: 7 }, (_, i) => `MP-${i + 1}`));
    for (const f of checkMonitoring(inputs())) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
  test('the real files hold three alerts and six panels', () => {
    assert.match(byId(checkMonitoring(inputs()), 'MP-1').detail, /^3 alerts/);
    assert.match(byId(checkMonitoring(inputs()), 'MP-5').detail, /^6 panels/);
  });
});

describe('MP-1 and MP-2 and MP-3 alert basics', () => {
  test('no for, or one shorter than the minimum, fails MP-1', () => {
    assert.deepEqual(failedIds(changed(({ rules }) => { delete rules[0]!.for; })), ['MP-1']);
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.for = '5s'; })), 'MP-1').detail, /waits 5 seconds/);
    assert.deepEqual(failedIds(changed(({ rules }) => { rules[0]!.for = `${MIN_FOR_SECONDS}s`; })), []);
  });
  test('a severity that is missing or not page or ticket fails MP-2', () => {
    assert.deepEqual(failedIds(changed(({ rules }) => { delete rules[0]!.labels.severity; })), ['MP-2']);
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[1]!.labels.severity = 'urgent'; })), 'MP-2').detail, /severity is urgent/);
  });
  test('a missing or blank summary or runbook fails MP-3 and names which', () => {
    assert.match(byId(checkMonitoring(changed(({ rules }) => { delete rules[0]!.annotations.runbook; })), 'MP-3').detail, /DeskQueueDown: no runbook/);
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[2]!.annotations.summary = '  '; })), 'MP-3').detail, /no summary/);
  });
});

describe('MP-4 alert metrics', () => {
  test('a metric nobody exports fails and says it can never fire', () => {
    const i = changed(({ rules }) => { rules[1]!.expr = rules[1]!.expr.replaceAll('deskqueue_http_requests_total', 'deskqueue_requests_total'); });
    assert.deepEqual(failedIds(i), ['MP-4']);
    assert.match(byId(checkMonitoring(i), 'MP-4').detail, /deskqueue_requests_total, which the service does not export, so it can never fire/);
  });
  test('a histogram bucket name passes because the histogram exports it', () => {
    assert.deepEqual(failedIds(changed(({ rules }) => { rules[2]!.expr = 'histogram_quantile(0.95, sum by (le) (rate(deskqueue_http_request_duration_seconds_bucket[1m]))) > 1'; })), []);
  });
  test('removing a metric from the exported list breaks the alerts that use it', () => {
    assert.ok(failedIds(changed(({ exported }) => { exported.delete('deskqueue_http_requests_total'); })).includes('MP-4'));
  });
});

describe('MP-5 dashboard panels', () => {
  test('no title, no unit and no query each fail and say which panel', () => {
    assert.match(byId(checkMonitoring(changed(({ panels }) => { panels[0]!.title = ''; })), 'MP-5').detail, /panel 1: no title/);
    assert.match(byId(checkMonitoring(changed(({ panels }) => { panels[1]!.fieldConfig.defaults.unit = ''; })), 'MP-5').detail, /panel Open Tickets: no unit/);
    assert.match(byId(checkMonitoring(changed(({ panels }) => { panels[2]!.targets = []; })), 'MP-5').detail, /no query/);
  });
  test('a query on a metric that is not exported fails and says the panel stays empty', () => {
    const i = changed(({ panels }) => { panels[3]!.targets[0].expr = 'rate(nope_total[1m])'; });
    assert.deepEqual(failedIds(i), ['MP-5']);
    assert.match(byId(checkMonitoring(i), 'MP-5').detail, /nope_total is not exported, so the panel stays empty/);
  });
  test('panels inside a row are checked too', () => {
    const i = changed(({ dashboard, panels }) => { dashboard.panels = [{ type: 'row', panels: [panels[0]!] }]; delete (dashboard.panels[0].panels[0] as Record<string, unknown>).title; });
    assert.match(byId(checkMonitoring(i), 'MP-5').detail, /no title/);
  });
});

describe('MP-6 scrape and jobs', () => {
  test('a job matcher with a pattern is tried against the scrape jobs, and a longer label name is not a job', () => {
    assert.equal(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.expr = 'up{job=~"desk-.*"} == 0'; })), 'MP-6').pass, true);
    assert.equal(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.expr = 'up{my_job="other"} == 0'; })), 'MP-6').pass, true);
    assert.equal(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.expr = 'up{job=~"x|y"} == 0'; })), 'MP-6').pass, false);
  });
  test('an alert on a job that is not scraped fails and lists the real jobs', () => {
    const i = changed(({ rules }) => { rules[0]!.expr = 'up{job="deskqueue"} == 0'; });
    assert.match(byId(checkMonitoring(i), 'MP-6').detail, /job "deskqueue" is not a scrape job \(desk-queue\)/);
  });
  test('a target on the wrong port fails', () => {
    const i = changed(({ prometheus }) => { prometheus.scrape_configs[0].static_configs[0].targets = ['desk-queue:9100']; });
    assert.match(byId(checkMonitoring(i), 'MP-6').detail, /no scrape target is desk-queue:8080 \(found desk-queue:9100\)/);
  });
  test('a metrics path that is not the one the service answers on fails; leaving it out means /metrics', () => {
    assert.match(byId(checkMonitoring(changed(({ prometheus }) => { prometheus.scrape_configs[0].metrics_path = '/prom'; })), 'MP-6').detail, /scrapes \/prom, the service answers on \/metrics/);
    assert.deepEqual(failedIds(changed(({ prometheus }) => { delete prometheus.scrape_configs[0].metrics_path; })), []);
  });
  test('a regex job matcher is read too', () => {
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.expr = 'up{job=~"other"} == 0'; })), 'MP-6').detail, /job "other"/);
  });
});

describe('MP-7 names', () => {
  test('a repeated name fails and says how many times', () => {
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[1]!.alert = 'DeskQueueDown'; })), 'MP-7').detail, /DeskQueueDown appears 2 times/);
  });
  test('snake case and a leading lower-case letter fail', () => {
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.alert = 'desk_queue_down'; })), 'MP-7').detail, /not CamelCase/);
    assert.match(byId(checkMonitoring(changed(({ rules }) => { rules[0]!.alert = 'deskQueueDown'; })), 'MP-7').detail, /not CamelCase/);
  });
  test('recording rules (no alert name) are ignored by every alert rule', () => {
    assert.deepEqual(failedIds(changed(({ rules }) => { rules.push({ record: 'job:x:rate1m', expr: 'sum(rate(nope[1m]))' }); })), []);
  });
});
