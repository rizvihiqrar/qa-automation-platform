[![mcp-tool-server: a small local tool server with checked inputs and a call log](docs/banner.svg)](docs/banner.svg)

# mcp-tool-server

A small tool server that an AI assistant can call: it reads a note file, looks up orders and gives an order's status. Every call has its inputs checked, every call is logged, and every result says plainly whether it worked.

**Overview:** an assistant that can use tools needs a server that tells it what tools exist and answers its calls. This one speaks JSON-RPC 2.0 over standard input and output, one message per line, which is the style the Model Context Protocol (MCP) uses for local servers. It is a **minimal subset** written for learning and testing, not the full protocol: it has `initialize`, `ping`, `tools/list` and `tools/call`, and no resources, prompts or streaming. The tests start the real server as a separate process and talk to it the way a client would. The shop, the notes and the orders are made up, and nothing leaves the computer.

**[Technical guide →](TECHNICAL.md)**

## Installation

```bash
cd packages/mcp-tool-server && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step.

## Quick Start

```bash
npm run demo                  # a scripted session of 10 steps, then a call log
node src/cli.ts demo --out output   # also writes output/call-log.md
npm run serve                 # the real server: type one JSON message per line
```

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"order_status","arguments":{"order_id":"o-1001"}}}
```

## At A Glance

- Three tools: `read_file` (one text file from the notes folder), `find_orders` (by customer or status, with a limit) and `order_status` (one order by id).
- **Inputs are checked first.** Each tool has a schema (type, allowed values, pattern, length, range, no unknown arguments). A bad call comes back as a tool error that names every problem, for example `status must be one of packed, shipped, delivered, cancelled`.
- **Two layers on file access.** The argument pattern allows only plain file names that start with a letter or digit, and the tool also checks the resolved path stays inside the notes folder. A test loosens the first layer and shows the second still holds.
- **Two kinds of error.** A call to a tool that does not exist, an unknown method and malformed JSON are protocol errors with the standard codes (-32602, -32601, -32700, -32600). A real tool failing or a bad argument is a normal reply with `isError: true` and a message the assistant can act on.
- **A call log** records each tool call in order: tool, arguments, whether it worked, and a note. A rejected call is logged with the reason.
- Standard output carries only JSON replies, one per line, so a client can parse every line. A notification gets no reply.
- Exit codes of the demo: 0 every step behaved as expected, 1 otherwise, 2 bad input.
- Total tests: 44, including three that start the real process. Each rule was put back once broken to show a test fails.

## Results

| Check | Outcome |
|---|---|
| Scripted session | 10 of 10 steps behave as expected |
| Tool calls logged | 6 (3 worked, 3 refused) |

## Limits

- It is a small subset of MCP. A real MCP client may expect more (capability negotiation details, other message types), and a real server would need authentication if it was not local.
- There is no write tool on purpose. A tool that changes things needs an approval step; see [agent-limits-check](../agent-limits-check) for that rule.
- The schema checker covers flat inputs only: no nested objects or lists.
- The call log is in memory for one connection. A real server would store it.
- The shop, files and orders are invented.

## Development

```bash
npm test                                   # 44 tests, no network, no key
node ../../node_modules/typescript/bin/tsc -p tsconfig.json    # type check (CI runs this for every package)
```

MIT licence.
