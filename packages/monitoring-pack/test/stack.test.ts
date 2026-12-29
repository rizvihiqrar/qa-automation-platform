import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, describe, test } from 'node:test';
import { docker, dockerAvailable, sleep, waitFor } from '../src/docker.ts';
import { metricsInExpr } from '../src/monitor.ts';
import { PKG } from '../src/paths.ts';
import { read } from './helpers.ts';

// These tests start the real stack with Docker Compose: Desk Queue, Prometheus and Grafana, with ports on 127.0.0.1.
// They are skipped, with a message, when no Docker engine answers; in CI a missing engine fails the run (see promtool.test.ts).
const skip = dockerAvailable() ? false : 'no Docker engine is running';

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

const project = `deskmon-test-${process.pid}`;
let env: Record<string, string> = {};
let desk = '';
let prom = '';
let graf = '';
const GRAFANA_PASSWORD = 'deskmon-test-only';
const json = async (url: string, headers: Record<string, string> = {}): Promise<any> => (await fetch(url, { headers })).json(); // eslint-disable-line @typescript-eslint/no-explicit-any
const grafana = (path: string): Promise<any> => json(`${graf}${path}`, { authorization: `Basic ${Buffer.from(`admin:${GRAFANA_PASSWORD}`).toString('base64')}` }); // eslint-disable-line @typescript-eslint/no-explicit-any
const query = async (q: string): Promise<any> => json(`${prom}/api/v1/query?query=${encodeURIComponent(q)}`); // eslint-disable-line @typescript-eslint/no-explicit-any
const alerts = async (): Promise<Record<string, string>> => {
  const data = await json(`${prom}/api/v1/alerts`);
  return Object.fromEntries((data.data.alerts as Array<{ labels: { alertname: string }; state: string }>).map((a) => [a.labels.alertname, a.state]));
};
const post = (path: string, body: unknown) => fetch(`${desk}${path}`, { method: 'POST', body: JSON.stringify(body) });

describe('the real stack', { skip }, () => {
  before(async () => {
    const [d, p, g] = await Promise.all([freePort(), freePort(), freePort()]);
    env = { COMPOSE_PROJECT_NAME: project, DESK_PORT: String(d), PROM_PORT: String(p), GRAFANA_PORT: String(g), GRAFANA_PASSWORD };
    desk = `http://127.0.0.1:${d}`;
    prom = `http://127.0.0.1:${p}`;
    graf = `http://127.0.0.1:${g}`;
    const up = docker(['compose', '-f', `${PKG}/docker-compose.yml`, '--project-directory', PKG, 'up', '-d', '--build'], 600000, env);
    assert.equal(up.code, 0, up.err);
  });
  after(() => {
    docker(['compose', '-f', `${PKG}/docker-compose.yml`, '--project-directory', PKG, 'down', '-v', '--remove-orphans', '--timeout', '3'], 180000, env);
  });

  test('Prometheus finds Desk Queue and its target turns healthy', async () => {
    await waitFor('the target to be up', async () => {
      const t = await json(`${prom}/api/v1/targets`);
      return t.data.activeTargets.some((x: { health: string; labels: { job: string } }) => x.labels.job === 'desk-queue' && x.health === 'up');
    }, 90);
  });
  test('the request counter reaches Prometheus', async () => {
    for (let i = 0; i < 5; i += 1) await fetch(`${desk}/health`);
    await waitFor('the counter to appear', async () => Number((await query('sum(deskqueue_http_requests_total)')).data.result[0]?.value[1] ?? 0) >= 5, 60);
  });
  test('Prometheus loaded the three alert rules and none is firing yet', async () => {
    const rules = await json(`${prom}/api/v1/rules`);
    const names = rules.data.groups.flatMap((g: { rules: Array<{ name: string }> }) => g.rules.map((r) => r.name)).sort();
    assert.deepEqual(names, ['DeskQueueDown', 'DeskQueueHighErrorRate', 'DeskQueueSlowResponses']);
    assert.deepEqual(Object.values(await alerts()).filter((s) => s === 'firing'), []);
  });
  test('every dashboard query is accepted by Prometheus, and the stat panels have data', async () => {
    const dash = JSON.parse(read('grafana/dashboards/desk-queue.json'));
    for (const p of dash.panels) {
      const expr: string = p.targets[0].expr;
      const r = await query(expr);
      assert.equal(r.status, 'success', `${p.title}: ${expr}`);
      if (p.type === 'stat') assert.ok(r.data.result.length > 0, `${p.title} has a value`);
    }
  });
  test('Grafana is up, its Prometheus data source is healthy, and the dashboard is provisioned with six panels', async () => {
    await waitFor('Grafana', async () => (await json(`${graf}/api/health`)).database === 'ok', 90);
    const health = await grafana('/api/datasources/uid/prometheus/health');
    assert.equal(health.status, 'OK', JSON.stringify(health));
    const dash = await grafana('/api/dashboards/uid/desk-queue');
    assert.equal(dash.dashboard.title, 'Desk Queue');
    assert.equal(dash.dashboard.panels.length, 6);
  });
  test('Grafana answers a dashboard query through its own data source', async () => {
    const r = await fetch(`${graf}/api/ds/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`admin:${GRAFANA_PASSWORD}`).toString('base64')}` },
      body: JSON.stringify({ queries: [{ refId: 'A', datasource: { uid: 'prometheus', type: 'prometheus' }, expr: 'up{job="desk-queue"}', instant: true }], from: 'now-5m', to: 'now' }),
    });
    assert.equal(r.status, 200);
    assert.ok(((await r.json()) as { results: { A: { frames: unknown[] } } }).results.A.frames.length > 0);
  });
  test('switching the faults on makes the error-rate and slow-response alerts fire', async () => {
    assert.equal((await post('/faults', { errors: true, slowMs: 700 })).status, 200);
    await waitFor('both alerts to fire', async () => {
      for (let i = 0; i < 4; i += 1) void fetch(`${desk}/tickets`).catch(() => undefined);
      const a = await alerts();
      return a.DeskQueueHighErrorRate === 'firing' && a.DeskQueueSlowResponses === 'firing';
    }, 150);
    assert.equal((await alerts()).DeskQueueDown, undefined);
  });
  test('stopping the service makes the down alert fire', async () => {
    await post('/faults', { errors: false, slowMs: 0 });
    assert.equal(docker(['compose', '-f', `${PKG}/docker-compose.yml`, '--project-directory', PKG, 'stop', '--timeout', '3', 'desk-queue'], 120000, env).code, 0);
    await waitFor('DeskQueueDown to fire', async () => (await alerts()).DeskQueueDown === 'firing', 90);
    await sleep(0);
  });
  test('the alert queries read the same metric names the service exports', async () => {
    const rules = await json(`${prom}/api/v1/rules`);
    const names = new Set(metricsInExpr(rules.data.groups.flatMap((g: { rules: Array<{ query: string }> }) => g.rules.map((r) => r.query)).join(' ')));
    assert.ok(names.has('deskqueue_http_requests_total') && names.has('up'));
  });
});
