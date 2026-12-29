// Runs the qualification scripts against a practice API (started here, or one you name), through an approvals gateway started
// here, and writes the evidence: execution.json, summary.md, summary.html, trace.json and the audit trail itself.
// The clock is a counter that starts at a fixed time and moves one second per reading, so the same run writes the same files.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './api.ts';
import type { Entry } from './audit.ts';
import { startGateway } from './gateway.ts';
import type { Defect } from './gateway.ts';
import { SCRIPTS } from './scripts.ts';
import type { Ctx, Person, Script } from './scripts.ts';
import { renderHtml, renderMarkdown } from './summary.ts';
import { buildMatrix, conclusion, executionFindings, InputError, staticFindings } from './trace.ts';
import type { Execution, Finding, RequirementsDoc, Row, ScriptRecord } from './trace.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const API_SERVER = path.join(HERE, '..', '..', 'qa-practice-api', 'src', 'server.ts');
export const DEFAULT_ADMIN = { email: 'qualifier@harbourline.test', password: 'Qualify-Pack-2026!' };
const START_OF_RUN = Date.UTC(2026, 11, 28, 9, 0, 0);

export type QualifyOptions = {
  requirements: RequirementsDoc;
  outDir: string;
  startApi?: boolean;
  apiUrl?: string;
  admin?: { email: string; password: string };
  defect?: Defect;
  scripts?: Script[];
};
export type Qualification = { execution: Execution; rows: Row[]; findings: Finding[]; verdict: 'Qualified' | 'Not qualified'; outDir: string };

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); });
});

async function startApi(admin: { email: string; password: string }): Promise<{ url: string; stop: () => void }> {
  if (!fs.existsSync(API_SERVER)) throw new InputError(`The practice API is not at ${API_SERVER}. Run this from the platform repository, or name an API with --api.`);
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, [API_SERVER], {
    env: { ...process.env, PORT: String(port), ADMIN_EMAIL: admin.email, ADMIN_PASSWORD: admin.password, JWT_SECRET: 'qualification-run-secret' },
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}`;
  const stop = () => { child.kill(); };
  let exited = false; let spawnError = '';
  child.once('exit', () => { exited = true; });
  child.once('error', (e) => { exited = true; spawnError = e.message; });
  for (let i = 0; i < 150; i += 1) {
    if (exited) throw new InputError(spawnError ? `The practice API could not be started: ${spawnError}` : 'The practice API stopped before it was ready. Run npm ci in packages/qa-practice-api.');
    try { if ((await call(url, 'GET', '/health')).status === 200) return { url, stop }; } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  stop();
  throw new InputError('The practice API did not answer within 30 seconds');
}

export async function qualify(opts: QualifyOptions): Promise<Qualification> {
  const scripts = opts.scripts ?? SCRIPTS;
  const admin = opts.admin ?? DEFAULT_ADMIN;
  let readings = 0;
  const now = () => new Date(START_OF_RUN + readings++ * 1000).toISOString();
  fs.mkdirSync(opts.outDir, { recursive: true });

  const api = opts.startApi ? await startApi(admin) : { url: opts.apiUrl ?? '', stop: () => {} };
  if (!api.url) throw new InputError('Name an API with --api <url>, or use --start-api');
  let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
  try {
    let login: Awaited<ReturnType<typeof call>>;
    try { login = await call(api.url, 'POST', '/auth/login', admin); } catch { throw new InputError(`Could not reach the API at ${api.url}`); }
    if (login.status !== 200) throw new InputError(`Could not sign in to the API as the qualification administrator (status ${login.status})`);
    const adminToken: string = login.body.token;
    const adminName: string = login.body.user?.name ?? '';
    const trailFile = path.join(opts.outDir, 'audit-trail.jsonl');
    gateway = await startGateway({ apiUrl: api.url, trailFile, now, defect: opts.defect, weakToken: adminToken });

    let n = 0;
    const ctx: Ctx = {
      api: api.url, gateway: gateway.url, admin, adminToken, adminName, memo: {},
      customer: async (label) => {
        n += 1;
        const email = `${label}-${n}@harbourline.test`; const password = `Customer-${n}-Pack!`;
        const r = await call(api.url, 'POST', '/auth/register', { name: `Customer ${label}`, email, password });
        if (r.status !== 201) throw new Error(`could not register ${email}: status ${r.status}`);
        return { email, password, token: r.body.token, id: r.body.user.id } satisfies Person;
      },
      product: async (stock) => {
        n += 1;
        const r = await call(api.url, 'POST', '/products', { name: `Test part ${n}`, category: 'qualification', price: 12.5, stock }, adminToken);
        if (r.status !== 201) throw new Error(`could not create a product: status ${r.status}`);
        return r.body.id;
      },
      order: async (who, productId, quantity) => {
        const r = await call(api.url, 'POST', '/orders', { items: [{ product_id: productId, quantity }] }, who.token);
        return { id: String(r.body?.id), status: r.status };
      },
      approve: (orderId, status, over = {}) => call(gateway!.url, 'POST', '/approvals', { order_id: orderId, status, email: admin.email, password: admin.password, reason: 'Routine approval', meaning: 'approved', ...over }),
      trail: async () => { const r = await call(gateway!.url, 'GET', '/audit'); return { entries: r.body.entries as Entry[], head: r.body.head as string }; },
      stock: async (id) => (await call(api.url, 'GET', `/products/${id}`)).body.stock,
      orderStatus: async (id) => (await call(api.url, 'GET', `/orders/${id}`, undefined, adminToken)).body.status,
    };

    const started_at = now();
    const records: ScriptRecord[] = [];
    for (const s of scripts) {
      const steps = [];
      for (const [i, step] of s.steps.entries()) {
        let ok = false; let actual: string;
        try { ({ ok, actual } = await step.run(ctx)); } catch (e) {
          // A step that needs what an earlier step set up cannot run if that step failed: say so, not a bare TypeError.
          actual = steps.some((x) => !x.ok) ? `blocked: an earlier step in ${s.id} did not pass (${(e as Error).message})` : `error: ${(e as Error).message}`;
        }
        steps.push({ n: i + 1, text: step.text, expected: step.expected, actual, ok, negative: step.negative === true });
      }
      records.push({ id: s.id, phase: s.phase, title: s.title, requirements: s.requirements, ok: steps.length > 0 && steps.every((x) => x.ok), steps });
    }
    const execution: Execution = { system: opts.requirements.system, version: opts.requirements.version, started_at, finished_at: now(), defect: opts.defect ?? null, node: process.version, api: opts.startApi ? 'the practice API, started for this run' : api.url, scripts: records };
    const rows = buildMatrix(opts.requirements, scripts, execution);
    const findings = [...staticFindings(opts.requirements, scripts), ...executionFindings(rows, execution)];
    fs.writeFileSync(path.join(opts.outDir, 'execution.json'), `${JSON.stringify(execution, null, 2)}\n`);
    fs.writeFileSync(path.join(opts.outDir, 'trace.json'), `${JSON.stringify({ rows, findings }, null, 2)}\n`);
    fs.writeFileSync(path.join(opts.outDir, 'summary.md'), renderMarkdown(opts.requirements, rows, execution, findings));
    fs.writeFileSync(path.join(opts.outDir, 'summary.html'), renderHtml(opts.requirements, rows, execution, findings));
    return { execution, rows, findings, verdict: conclusion(findings), outDir: opts.outDir };
  } finally {
    await gateway?.stop();
    api.stop();
  }
}
