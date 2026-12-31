import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FALLBACK_REASON, parseConfig, SERVED_BY, startGateway } from './gateway.ts';
import { startUpstream } from './upstream.ts';

// Four situations on this computer, no Docker needed: the primary healthy, failing with 500, slow, and gone.
// The timings are left out of the text so the picture does not change from run to run.
export async function demoText(): Promise<string> {
  const primary = await startUpstream('primary');
  const fallback = await startUpstream('fallback');
  const gw = await startGateway(parseConfig({ primary: primary.url, fallback: fallback.url, timeoutMs: 300 }));
  const lines: string[] = ['$ fallback-gateway --primary <primary> --fallback <fallback> --timeout 300', ''];
  const ask = async (label: string, path: string): Promise<void> => {
    const r = await fetch(`${gw.url}${path}`);
    const body = (await r.json()) as { from?: string; error?: string };
    const reason = r.headers.get(FALLBACK_REASON);
    lines.push(`${label.padEnd(34)} ${r.status}  ${(r.headers.get(SERVED_BY) ?? '').padEnd(8)} ${body.from ?? body.error}${reason === null ? '' : `  (${reason.replace(/\d+ ms/, 'N ms').replace(/127.0.0.1:\d+/, '127.0.0.1:PORT')})`}`);
  };
  await ask('primary healthy', '/items/1');
  await ask('client mistake (404 from primary)', '/missing');
  primary.setMode({ kind: 'error' });
  await ask('primary broken (500)', '/items/1');
  primary.setMode({ kind: 'slow', delayMs: 2000 });
  await ask('primary slow (2000 ms, limit 300)', '/items/1');
  primary.setMode({ kind: 'ok' });
  await primary.close();
  await ask('primary cut (connection refused)', '/items/1');
  await fallback.close();
  await ask('both cut', '/items/1');
  const s = gw.stats();
  lines.push('', `requests ${s.requests}: primary ${s.primary}, fallback ${s.fallback}, both down ${s.bothDown}`);
  await gw.close();
  return lines.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(await demoText());
