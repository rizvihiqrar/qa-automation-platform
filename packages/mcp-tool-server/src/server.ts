import { validate } from './schema.ts';
import { TOOLS } from './tools.ts';

export type LogEntry = { seq: number; tool: string; args: unknown; ok: boolean; note: string };
export type Server = { handle: (line: string) => string | null; log: LogEntry[] };

const reply = (id: unknown, result: unknown): string => JSON.stringify({ jsonrpc: '2.0', id, result });
const fail = (id: unknown, code: number, message: string): string => JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });

// One server per connection. This is a small subset of the Model Context Protocol: initialize, ping, tools/list and tools/call,
// over JSON-RPC 2.0 with one message per line. It has no resources, prompts or streaming.
export function createServer(): Server {
  const log: LogEntry[] = [];
  const handle = (line: string): string | null => {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return fail(null, -32700, 'Parse error: the message is not valid JSON');
    }
    const m = msg as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
    if (typeof msg !== 'object' || msg === null || Array.isArray(msg) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return fail(typeof m?.id === 'string' || typeof m?.id === 'number' ? m.id : null, -32600, 'Invalid request: needs jsonrpc "2.0" and a method');
    const isNotification = !('id' in m);
    if (isNotification) return null; // a notification never gets a reply, whatever it says
    const id = m.id;
    switch (m.method) {
      case 'initialize':
        return reply(id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'pine-tools', version: '1.0.0' } });
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
      case 'tools/call': {
        const p = m.params as { name?: unknown; arguments?: unknown } | undefined;
        if (typeof p?.name !== 'string') return fail(id, -32602, 'Invalid params: name is required');
        const tool = TOOLS.find((t) => t.name === p.name);
        if (!tool) return fail(id, -32602, `Unknown tool: ${p.name}`);
        const args = p.arguments === undefined ? {} : p.arguments;
        const problems = validate(args, tool.inputSchema);
        if (problems.length > 0) {
          log.push({ seq: log.length + 1, tool: tool.name, args, ok: false, note: `rejected: ${problems.join('; ')}` });
          return reply(id, { isError: true, content: [{ type: 'text', text: `Invalid arguments: ${problems.join('; ')}` }] });
        }
        const out = tool.run(args as Record<string, unknown>);
        log.push({ seq: log.length + 1, tool: tool.name, args, ok: !out.error, note: out.error ? out.text : `returned ${out.text.length} characters` });
        return reply(id, { isError: out.error === true, content: [{ type: 'text', text: out.text }] });
      }
      default:
        return fail(id, -32601, `Method not found: ${m.method}`);
    }
  };
  return { handle, log };
}
