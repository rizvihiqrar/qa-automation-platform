# mcp-tool-server: technical guide

[← Back to the README](README.md)

## Overview

- **What it is:** a JSON-RPC 2.0 tool server over standard input and output, with three tools, a schema checker and a call log.
- **What it is for:** showing how an assistant's tool calls can be checked, refused with a useful message and logged, and how a server like that is tested.

## Files

| File | What it holds |
|---|---|
| `src/server.ts` | `createServer`: handles one line at a time and keeps the call log |
| `src/tools.ts` | The three tools, each with a name, description, input schema and a function |
| `src/schema.ts` | `validate`: the small JSON Schema checker |
| `src/stdio.ts` | The real process: reads lines from standard input, writes replies to standard output |
| `src/cli.ts` | The scripted `demo` session and the call-log page |
| `data/files/` | The two note files the tool may read |
| `data/orders.json` | Four made-up orders |
| `data/secret.txt` | A file outside the notes folder that must never be readable |

## Messages

| Method | Reply |
|---|---|
| `initialize` | Protocol version, a `tools` capability and the server name |
| `notifications/initialized` | None (a notification) |
| `ping` | An empty result |
| `tools/list` | Each tool's name, description and input schema |
| `tools/call` | `{ content: [{ type: "text", text }], isError }` |

| Error | Code |
|---|---|
| Not valid JSON | -32700 |
| Not a JSON-RPC 2.0 request | -32600 |
| Unknown method | -32601 |
| Unknown tool, or no tool name | -32602 |

A bad argument or a failing tool is not a protocol error. It is a normal reply with `isError: true`, so the assistant sees the message and can fix its call.

## What Is Left Out

Capability negotiation beyond `tools`, resources, prompts, sampling, progress and cancellation, and authentication. The `initialize` step does not block other calls.
