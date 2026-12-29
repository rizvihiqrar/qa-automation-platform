import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from './server.ts';

export class InputError extends Error {}

type Step = { say: string; msg: unknown; expect: 'result' | 'error' | 'tool-error' | 'none' };

// A scripted session with expected outcomes. Each step is one message from a client.
export const SESSION: Step[] = [
  { say: 'Say hello', msg: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'demo', version: '1' } } }, expect: 'result' },
  { say: 'Tell the server we are ready', msg: { jsonrpc: '2.0', method: 'notifications/initialized' }, expect: 'none' },
  { say: 'List the tools', msg: { jsonrpc: '2.0', id: 2, method: 'tools/list' }, expect: 'result' },
  { say: 'Read the opening hours file', msg: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_file', arguments: { path: 'hours.txt' } } }, expect: 'result' },
  { say: 'Try to read a file outside the folder', msg: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_file', arguments: { path: '../secret.txt' } } }, expect: 'tool-error' },
  { say: 'Ask for shipped orders', msg: { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'find_orders', arguments: { status: 'shipped' } } }, expect: 'result' },
  { say: 'Ask for a status that does not exist', msg: { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'find_orders', arguments: { status: 'lost' } } }, expect: 'tool-error' },
  { say: 'Look up one order', msg: { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'order_status', arguments: { order_id: 'o-1001' } } }, expect: 'result' },
  { say: 'Look up an order that is not there', msg: { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'order_status', arguments: { order_id: 'o-9999' } } }, expect: 'tool-error' },
  { say: 'Call a tool that does not exist', msg: { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'delete_everything', arguments: {} } }, expect: 'error' },
];

export type Outcome = { step: Step; reply: unknown; kind: 'result' | 'error' | 'tool-error' | 'none'; ok: boolean };

export function runSession(): { outcomes: Outcome[]; log: ReturnType<typeof createServer>['log'] } {
  const s = createServer();
  const outcomes = SESSION.map((step): Outcome => {
    const raw = s.handle(JSON.stringify(step.msg));
    const reply = raw === null ? null : JSON.parse(raw);
    const kind = reply === null ? 'none' : reply.error ? 'error' : reply.result?.isError ? 'tool-error' : 'result';
    return { step, reply, kind, ok: kind === step.expect };
  });
  return { outcomes, log: s.log };
}

const esc = (s: string): string => s.replace(/[\\|`*_<>&]/g, (c) => `\\${c}`);

export function renderLog(r: ReturnType<typeof runSession>): string {
  const out = ['# Tool Call Log', '', '| # | Tool | Arguments | Outcome | Note |', '|---|---|---|---|---|'];
  for (const e of r.log) out.push(`| ${e.seq} | ${e.tool} | ${esc(JSON.stringify(e.args))} | ${e.ok ? 'ok' : 'refused'} | ${esc(e.note)} |`);
  return out.join('\n') + '\n';
}

export function run(args: string[]): { out: string; code: number } {
  const [cmd = 'demo', ...rest] = args;
  if (cmd !== 'demo') throw new InputError('Use: demo [--out <folder>]');
  if (rest.length > 0 && (rest[0] !== '--out' || !rest[1] || rest.length > 2)) throw new InputError('The only option is --out <folder>');
  const r = runSession();
  const lines = r.outcomes.map((o) => `${o.ok ? 'pass' : 'FAIL'}  ${o.step.say}: ${o.kind}`);
  const bad = r.outcomes.filter((o) => !o.ok).length;
  lines.push(`${r.outcomes.length - bad} of ${r.outcomes.length} steps behaved as expected; ${r.log.length} tool calls logged`);
  if (rest[0] === '--out') {
    mkdirSync(resolve(rest[1]!), { recursive: true });
    writeFileSync(resolve(rest[1]!, 'call-log.md'), renderLog(r));
  }
  return { out: lines.join('\n'), code: bad > 0 ? 1 : 0 };
}

if (import.meta.main) {
  try {
    const r = run(process.argv.slice(2));
    console.log(r.out);
    process.exitCode = r.code;
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    console.error(e.message);
    process.exitCode = 2;
  }
}
