#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GatewayConfigError, parseConfig, startGateway } from './gateway.ts';

// fallback-gateway --primary URL --fallback URL [--port N] [--timeout MS]
// Runs the gateway until it is stopped. Exit 2: the options are wrong.
export function parseArgs(argv: string[]): { primary?: string; fallback?: string; port: number; timeoutMs?: number } {
  const out: { primary?: string; fallback?: string; port: number; timeoutMs?: number } = { port: 8088 };
  for (let i = 0; i < argv.length; i += 2) {
    const arg = argv[i]!;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new GatewayConfigError(`${arg} needs a value`);
    if (arg === '--primary') out.primary = value;
    else if (arg === '--fallback') out.fallback = value;
    else if (arg === '--port') out.port = Number(value);
    else if (arg === '--timeout') out.timeoutMs = Number(value);
    else throw new GatewayConfigError(`unknown option ${arg}\nusage: fallback-gateway --primary URL --fallback URL [--port N] [--timeout MS]`);
  }
  if (!Number.isInteger(out.port) || out.port < 0 || out.port > 65535) throw new GatewayConfigError('--port must be a whole number from 0 to 65535');
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const a = parseArgs(process.argv.slice(2));
    const gw = await startGateway(parseConfig(a), a.port);
    console.log(`gateway listening on ${gw.url}`);
    process.on('SIGTERM', () => void gw.close().then(() => process.exit(0)));
    process.on('SIGINT', () => void gw.close().then(() => process.exit(0)));
  } catch (e) {
    if (!(e instanceof GatewayConfigError)) throw e;
    console.error(e.message);
    process.exitCode = 2;
  }
}
