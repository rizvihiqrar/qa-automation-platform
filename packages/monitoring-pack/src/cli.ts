#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMonitoring, exportedMetrics, format, MonitorError, parseDashboard, parseYaml } from './monitor.ts';
// @ts-expect-error the service is plain JavaScript so the image needs no build step
import { createApp } from '../app/server.mjs';

// The metric names the service really exports: start it on a free port, make one request, read /metrics.
export async function liveExports(): Promise<Set<string>> {
  const server = createApp();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    await fetch(`${base}/health`);
    return exportedMetrics(await (await fetch(`${base}/metrics`)).text());
  } finally {
    server.close();
  }
}

// monitor-check [--alerts FILE] [--prometheus FILE] [--dashboard FILE]   (default: the files in this package)
// Exit 0: every rule passed. 1: a rule failed. 2: a file could not be read or parsed, or the options are wrong.
export async function run(argv: string[], cwd: string): Promise<{ code: number; out: string }> {
  const files = { '--alerts': 'prometheus/alerts.yml', '--prometheus': 'prometheus/prometheus.yml', '--dashboard': 'grafana/dashboards/desk-queue.json' } as Record<string, string>;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const chosen: Record<string, string> = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, path.join(root, v)]));
  for (let n = 0; n < argv.length; n += 1) {
    const arg = argv[n]!;
    if (!Object.hasOwn(files, arg)) return { code: 2, out: `unknown option ${arg}\nusage: monitor-check [--alerts FILE] [--prometheus FILE] [--dashboard FILE]\n` };
    const value = argv[n + 1];
    if (value === undefined || value.startsWith('--')) return { code: 2, out: `${arg} needs a file name\n` };
    chosen[arg] = path.resolve(cwd, value);
    n += 1;
  }
  const read = (opt: string): string => fs.readFileSync(chosen[opt]!, 'utf8');
  try {
    let texts: string[];
    try {
      texts = ['--alerts', '--prometheus', '--dashboard'].map(read);
    } catch (e) {
      return { code: 2, out: `cannot read ${String((e as NodeJS.ErrnoException).path ?? 'a file')}\n` };
    }
    const findings = checkMonitoring({
      alerts: parseYaml(texts[0]!, 'the alerts file'),
      prometheus: parseYaml(texts[1]!, 'the Prometheus file'),
      dashboard: parseDashboard(texts[2]!),
      exported: await liveExports(),
      service: { host: 'desk-queue', port: 8080, path: '/metrics' },
    });
    return { code: findings.every((f) => f.pass) ? 0 : 1, out: format(findings) + '\n' };
  } catch (e) {
    if (e instanceof MonitorError) return { code: 2, out: `${e.message}\n` };
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await run(process.argv.slice(2), process.cwd());
  process.stdout.write(result.out);
  process.exitCode = result.code;
}
