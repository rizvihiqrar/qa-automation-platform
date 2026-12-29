import fs from 'node:fs';
import path from 'node:path';
import { checkMonitoring, exportedMetrics, parseDashboard, parseYaml, type Finding, type Inputs } from '../src/monitor.ts';
import { PKG } from '../src/paths.ts';

export type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');

export const METRICS_SAMPLE = `# TYPE deskqueue_http_requests_total counter
deskqueue_http_requests_total{route="/health",status="200"} 1
# TYPE deskqueue_http_request_duration_seconds histogram
# TYPE deskqueue_tickets_open gauge
# TYPE deskqueue_uptime_seconds gauge
`;

export function inputs(): Inputs {
  return {
    alerts: parseYaml(read('prometheus/alerts.yml'), 'alerts'),
    prometheus: parseYaml(read('prometheus/prometheus.yml'), 'prometheus'),
    dashboard: parseDashboard(read('grafana/dashboards/desk-queue.json')),
    exported: exportedMetrics(METRICS_SAMPLE),
    service: { host: 'desk-queue', port: 8080, path: '/metrics' },
  };
}

// The real inputs with one change applied.
export function changed(edit: (i: { alerts: Obj; prometheus: Obj; dashboard: Obj; exported: Set<string>; rules: Obj[]; panels: Obj[]; service: Inputs['service'] }) => void): Inputs {
  const base = structuredClone(inputs());
  const rules: Obj[] = (base.alerts as Obj).groups[0].rules;
  const panels: Obj[] = (base.dashboard as Obj).panels;
  edit({ alerts: base.alerts as Obj, prometheus: base.prometheus as Obj, dashboard: base.dashboard as Obj, exported: base.exported, rules, panels, service: base.service });
  return base;
}
export const byId = (f: Finding[], id: string): Finding => f.find((x) => x.id === id)!;
export const failedIds = (i: Inputs): string[] => checkMonitoring(i).filter((f) => !f.pass).map((f) => f.id);
