[![shadow-compare: run the new version beside the old one and see only the differences](docs/banner.svg)](docs/banner.svg)

# shadow-compare

Sends the same requests to the live version of a service and to its candidate replacement, and prints only what differs: a changed number, a missing field, a different status, a slower answer. Ids, timestamps and trace headers that always differ are named once in a rules file and then stay out of the report. It is the check to run before switching a service over, or before trusting a migration.

**In plain English:** before a business system is replaced, you want proof that the new one answers the same way as the old one. This tool asks both the same questions, side by side, and says "the total is one cent lower" or "this field is gone". It never changes anything: it reads, and it sends only to the two addresses you give it.

**[Technical guide →](TECHNICAL.md)**

[![Console output of the demo: a table of Request, Where, Old, New and Note with 8 differences, then a summary by kind](docs/console.svg)](docs/console.svg)

*The demo: 13 requests to an illustrative quote service, v1 (live) and v2 (candidate). The 8 differences are built in; 52 harmless ones (ids, times, a trace header) were ignored by the rules.*

## Installation

```bash
cd packages/shadow-compare && npm ci
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. There are no libraries to run it, only `@types/node` for type checking.

## Quick Start

List the requests, point at both services, add a rules file for the noise.

```json
[
  { "method": "GET", "path": "/quotes/q-1001" },
  { "method": "GET", "path": "/prices/W-100" }
]
```

```bash
npm run compare -- --requests examples/requests.json --old http://localhost:3001 --new http://localhost:3002 --rules examples/rules.json
npm run demo      # starts two example services and replays examples/requests.json (exits 1 on purpose)
```

## At A Glance

- Sends each request to both services together, in file order, and compares status, headers and the body.
- Reports only differences, as a table of Request, Where, Old, New and Note, with a summary by kind.
- Ten kinds: status, header, changed, type, missing, extra, order, body, invalid-json, slower.
- Reads JSON bodies deeply with paths like `$.items[0].price`. Text bodies are compared as text.
- A rules file ignores fields (with `*` wildcards), headers, array order and small number differences, and sets a limit for slower answers.
- Ignored differences are counted, so you can see how much noise the rules removed.
- Samples a share of the requests, the same ones every time.
- Exit code 0 when clean, 1 when there are differences or when nothing was compared (it says so loudly), 2 when the input is bad or a service is unreachable.
- Safe by default: refuses any address that is not on this computer, and skips POST, PUT, PATCH and DELETE.
- `--scan-only` sends GET and HEAD only and never writes a file.
- Works as a library too: `compare(oldResponse, newResponse, rules)` is a pure function with no network.
- 233 tests, including a test that the demo reports exactly the 8 built-in differences and none of the noise.

## Features

### Compare Two Services

| Kind | Meaning | Example from the demo |
|---|---|---|
| `changed` | Same field, different value | `$.total` 67.77 against 67.76 |
| `missing` | Field gone in the new answer | `$.phone` |
| `extra` | Field only in the new answer | `$.currency` |
| `type` | Same field, different type | `$.price` is `12.5` and then `"12.50"` |
| `status` | Different status code | 404 against 410 |
| `order` | Same list items, other order | `$.items` |
| `header` | Different header | `cache-control` |
| `slower` | New answer slower than the limit | 398 ms slower, limit 250 ms |

### Keep The Noise Out

```json
{
  "ignoreFields": ["$.requestId", "$.generatedAt", "$.items[*].fetchedAt"],
  "ignoreHeaders": ["x-request-id", "x-trace-id"],
  "orderInsensitiveArrays": ["$.tags"],
  "numberTolerance": { "default": 0.001 },
  "maxSlowerMs": 250
}
```

Each rule is checked when the file is read. A typo such as `ignoreFeilds` is refused with the list of known rules, so a rule never fails silently.

### Stay Safe

| Default | Why |
|---|---|
| Only `localhost`, `127.0.0.1` and `[::1]` are accepted | Nothing leaves the computer by accident. `--allow-remote` is the explicit opt-in. |
| POST, PUT, PATCH and DELETE are skipped, with a note | Replaying a write to two systems can change data twice. `--allow-writes` is the explicit opt-in. |
| `--scan-only` sends GET and HEAD and writes no file | The safe first run. It refuses `--json` and `--allow-writes`. |
| A path is never a full URL | Every request goes to one of the two base URLs and nowhere else. |

## Results

| Proof | Number |
|---|---|
| Tests | 233, run three times in a row with no failure |
| Differences built into the demo | 8, all found, with no ignored noise reported |
| Noise ignored by the demo rules | 52 differences (ids, times, a header, tag order, a 0.0004 float) |
| Deliberate breaks | 7 fixed bugs put back, each failing 1 to 7 tests |

## License

MIT
