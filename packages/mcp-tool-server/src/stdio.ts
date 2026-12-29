import { createInterface } from 'node:readline';
import { createServer } from './server.ts';

// Reads one JSON-RPC message per line from standard input and writes one reply per line to standard output.
// Nothing else is ever written to standard output, so a client can parse every line.
const server = createServer();
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (line.trim() === '') return;
  const out = server.handle(line);
  if (out !== null) process.stdout.write(out + '\n');
});
