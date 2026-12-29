import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { read } from './helpers.ts';

const dash = JSON.parse(read('grafana/dashboards/desk-queue.json'));
const compose = parse(read('docker-compose.yml'));
const datasource = parse(read('grafana/provisioning/datasources/prometheus.yml'));
const provider = parse(read('grafana/provisioning/dashboards/dashboards.yml'));

describe('the dashboard file', () => {
  test('has a fixed uid and title, and panel ids that are unique', () => {
    assert.equal(dash.uid, 'desk-queue');
    assert.equal(dash.title, 'Desk Queue');
    const ids = dash.panels.map((p: { id: number }) => p.id);
    assert.equal(new Set(ids).size, ids.length);
  });
  test('uses the data source uid that the provisioning file creates', () => {
    const uid = datasource.datasources[0].uid;
    assert.equal(uid, 'prometheus');
    for (const p of dash.panels) {
      assert.equal(p.datasource.uid, uid, p.title);
      for (const t of p.targets) assert.equal(t.datasource.uid, uid, p.title);
    }
  });
  test('keeps every panel inside the 24-column grid and none on top of another', () => {
    const boxes = dash.panels.map((p: { gridPos: { x: number; y: number; w: number; h: number }; title: string }) => ({ ...p.gridPos, title: p.title }));
    for (const b of boxes) assert.ok(b.x >= 0 && b.x + b.w <= 24, b.title);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.ok(!overlap, `${a.title} overlaps ${b.title}`);
      }
    }
  });
  test('gives every panel a description, and writes titles in Title Case', () => {
    for (const p of dash.panels) {
      assert.ok(p.description.length > 10, p.title);
      assert.match(p.title, /^([A-Z][a-z0-9]*)( ([A-Z0-9][a-z0-9]*|of|per|The))*$/, p.title);
    }
  });
  test('points at the same two thresholds the alerts use, in plain words', () => {
    const text = JSON.stringify(dash);
    assert.match(text, /5 percent/);
    assert.match(text, /0\.5 seconds/);
    assert.match(read('prometheus/alerts.yml'), /> 0\.05/);
    assert.match(read('prometheus/alerts.yml'), /> 0\.5/);
  });
});

describe('the compose file and provisioning', () => {
  test('binds every port to 127.0.0.1 and pins both third-party images', () => {
    for (const [name, svc] of Object.entries<{ ports: string[]; image?: string }>(compose.services)) {
      for (const p of svc.ports) assert.match(p, /^127\.0\.0\.1:/, name);
      if (svc.image) assert.match(svc.image, /:v?[0-9]+\.[0-9]+\.[0-9]+$/, `${name} image is pinned`);
    }
  });
  test('mounts the files the stack reads, at the paths the config names', () => {
    const vols: string[] = compose.services.prometheus.volumes;
    assert.ok(vols.includes('./prometheus/alerts.yml:/etc/prometheus/alerts.yml:ro'));
    assert.match(read('prometheus/prometheus.yml'), /\/etc\/prometheus\/alerts\.yml/);
    assert.equal(provider.providers[0].options.path, '/var/lib/grafana/dashboards');
    assert.ok(compose.services.grafana.volumes.includes('./grafana/dashboards:/var/lib/grafana/dashboards:ro'));
  });
  test('keeps the Grafana password out of the file: it comes from a setting with a local-only default', () => {
    assert.match(read('docker-compose.yml'), /GF_SECURITY_ADMIN_PASSWORD: \$\{GRAFANA_PASSWORD:-deskmon-local\}/);
  });
  test('runs the service from a Dockerfile that is non-root, pinned and has a health check', () => {
    const d = read('Dockerfile');
    assert.match(d, /FROM node:24-alpine/);
    assert.match(d, /^USER node$/m);
    assert.match(d, /HEALTHCHECK/);
    assert.equal(compose.services['desk-queue'].read_only, true);
  });
  test('scrapes every 5 seconds and the alert waits cover at least three scrapes', () => {
    const prometheus = parse(read('prometheus/prometheus.yml'));
    assert.equal(prometheus.global.scrape_interval, '5s');
    for (const m of read('prometheus/alerts.yml').matchAll(/for: (\d+)s/g)) assert.ok(Number(m[1]) >= 15, m[0]);
  });
  test('has a unit test for every alert, and both sides of the error-rate and slow-response alerts', () => {
    const t = read('prometheus/alerts.test.yml');
    assert.match(t, /alertname: DeskQueueDown/);
    assert.equal((t.match(/alertname: DeskQueueHighErrorRate/g) ?? []).length, 2);
    assert.equal((t.match(/alertname: DeskQueueSlowResponses/g) ?? []).length, 2);
  });
});
