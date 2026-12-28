# shadow-compare: technical guide

[← Back to overview](README.md)

**Contents:** [How It Works](#how-it-works) · [How A Difference Is Decided](#how-a-difference-is-decided) · [Rules File Reference](#rules-file-reference) · [Requests File](#requests-file) · [Report Format](#report-format) · [Exit Codes](#exit-codes) · [Safety Defaults](#safety-defaults) · [The Example Services](#the-example-services) · [Configuration](#configuration) · [CI Integration](#ci-integration) · [Limits](#limits) · [What It Does Not Do](#what-it-does-not-do) · [Troubleshooting](#troubleshooting) · [Development](#development)

## How It Works

| File | Job |
|---|---|
| `src/compare.ts` | `compare(oldResponse, newResponse, rules)`: the pure function that decides what differs. No network, no files. |
| `src/rules.ts` | Reads and checks the rules file. Path patterns with `*` wildcards. |
| `src/requests.ts` | Reads the requests file (JSON list or JSON-lines) and checks each entry. |
| `src/replay.ts` | Sends each request to both services, applies the safety defaults and collects the result. The only file that uses the network. |
| `src/report.ts` | The console table and the JSON report. |
| `src/cli.ts` | `shadow-compare`: arguments, exit codes. |
| `src/demo.ts` | `shadow-demo`: starts the two example services, replays, prints, stops them. |
| `examples/services.ts` | The two made-up services (plain `node:http`, ephemeral ports on 127.0.0.1). |

For each request, in file order: skip it if sampling leaves it out or a safety default forbids it, send it to both services at the same time, then call `compare`. A request is never retried and the next one waits for both answers.

## How A Difference Is Decided

An answer has a status, headers, a body and a time in milliseconds. The checks run in this order and every difference is listed, not only the first.

| Step | Rule |
|---|---|
| Status | Different numbers give `status`. |
| Headers | Names are lower case. `date`, `content-length`, `connection`, `keep-alive` and `transfer-encoding` are never compared. Names in `ignoreHeaders` are skipped and counted as noise when they differ. Any other header that differs, or is on one side only, gives `header`. |
| Body, both JSON | Compared deeply, as below. |
| Body, neither JSON | Compared as text, exactly. A difference gives `body`. |
| Body, one JSON | An empty body on one side gives `body` ("new body is empty"). Otherwise `invalid-json` names the side that is not valid JSON. |
| Time | `slower` when the new answer takes more than `maxSlowerMs` longer, or more than `maxSlowerRatio` times as long. |

The deep comparison, in order, for each pair of values:

1. If the path is ignored, a difference is counted as noise and nothing is reported. An ignored path also covers everything below it.
2. Different types (null, boolean, number, string, array, object) give `type`. `null` against a value is a type change.
3. Numbers: with no tolerance only exactly equal numbers match (an id or epoch time off by 1 is reported). With a tolerance, a gap up to and including it is the same; the gap is rounded to 12 significant digits first, so 1.3 against 1.2 meets a tolerance of 0.1, and nothing else is added. A tolerated difference counts as noise. Otherwise `changed`.
4. Strings and booleans that differ give `changed`.
5. Objects: every key of the old side, then keys only in the new side. A key on one side only gives `missing` or `extra`, so `null` against an absent key is reported. Key order never matters.
6. Arrays: if all items match by position, nothing. If the same items are present in another order, one `order` difference for the whole array, showing the `id` values when the items have them. With the array in `orderInsensitiveArrays`, that is noise instead, and a changed, missing or extra item is still reported. Otherwise items are compared by position and the extra or missing ones are reported.

Matching two items "under the rules" means the comparison finds no difference with the same ignore and tolerance rules, so an order change in a list of records whose timestamps differ is still one `order` difference.

Keys are read with own-property checks only, so a body or rules file holding `__proto__` or `constructor` is data and cannot reach the object prototype.

## Rules File Reference

JSON only. Every key is optional. Unknown keys and bad values are refused, all at once (exit 2).

| Rule | Value | Meaning |
|---|---|---|
| `ignoreFields` | list of paths | A difference at or below one of these paths is ignored and counted. |
| `ignoreHeaders` | list of names | Header names, any case. |
| `orderInsensitiveArrays` | list of paths | Arrays at exactly these paths ignore item order. |
| `numberTolerance` | number, or object of path to number | Absolute difference allowed. In an object, `default` is the global value and the most specific matching path wins (longest pattern; a later entry wins a tie). |
| `maxSlowerMs` | number, 0 or more | Report when new time minus old time is greater than this. |
| `maxSlowerRatio` | number, 1 or more | Report when the new time is greater than the old time times this (an old time under 1 ms counts as 1 ms). |
| `sampleRate` | above 0, at most 1 | Compare this share of the requests. Request number `i` (counting from 0) is kept when `ceil((i+1) * rate)` is more than `ceil(i * rate)`, so the same requests are chosen every run and the first one is always in. |

Path patterns start with `$` and use `.name`, `[0]` and `*` for any one name or index: `$.total`, `$.items[*].id`, `$.customer.*`. A name with a dot in it cannot be written; ignore its parent instead.

## Requests File

A JSON list, or JSON-lines (one object per line, blank lines allowed). The format is chosen by the first character: `[` means a list.

| Key | Required | Meaning |
|---|---|---|
| `method` | yes | GET, HEAD, OPTIONS, POST, PUT, PATCH or DELETE, any case. |
| `path` | yes | Starts with `/`. A full URL, `//`, a space or a backslash is refused. |
| `headers` | no | Object of text values. `host` cannot be set. |
| `body` | no | Text is sent as it is. An object or list is sent as JSON, with `content-type: application/json` unless you set one. |
| `name` | no | Shown in the table in place of `METHOD path`. |

Bad entries are all listed: `Line 3: path must be ...` for JSON-lines, `Request 3: ...` for a list.

## Report Format

```text
Request          Where    Old    New    Note
---------------  -------  -----  -----  -----------------------
GET /quotes/q-1  $.total  67.77  67.76  number changed by -0.01

Compared 3 of 3 requests: 2 identical, 1 different.
Differences: 1. Noise ignored: 4.
  changed: 1
```

Old and New are JSON text (so `"12.50"` and `12.5` look different), `(missing)` when absent, cut to 40 characters. The kind lines follow the fixed order status, header, changed, type, missing, extra, order, body, invalid-json, slower and list only kinds that occurred. `--json <file>` writes the same facts:

```json
{
  "old": "http://127.0.0.1:3001",
  "new": "http://127.0.0.1:3002",
  "summary": { "requests": 14, "compared": 13, "identical": 5, "different": 8, "differences": 8, "noiseIgnored": 52, "sampledOut": 0, "skipped": 1, "byKind": { "changed": 1 } },
  "skipped": [{ "request": "POST /quotes", "reason": "it can change data; use --allow-writes to send it to both" }],
  "differences": [{ "request": "GET /quotes/q-1001", "method": "GET", "path": "/quotes/q-1001", "where": "$.total", "kind": "changed", "old": "67.77", "new": "67.76", "note": "number changed by -0.01" }]
}
```

`--json` refuses the requests file and the rules file as targets.

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | Every compared request matched, beyond what the rules ignore. |
| 1 | At least one difference, or nothing was compared (every request was skipped, for example only writes under the default, or `--scan-only` over writes). The report then says `NOTHING WAS COMPARED`, because a run that sent no request must not look clean. |
| 2 | The run could not happen: bad options, an unreadable or invalid requests or rules file, a non-local address without `--allow-remote`, `--scan-only` with `--json` or `--allow-writes`, `--json` that cannot be written, or a service that cannot be reached or times out (10 seconds, `--timeout` to change). |

A 4xx or 5xx answer is an answer, not an unreachable service: it is compared like any other.

## Safety Defaults

- Base URLs must be `http` or `https`, with no user name or password, and on `localhost`, `127.0.0.1`, or `[::1]`, unless `--allow-remote` is given.
- Every request URL is built as base URL plus path, then checked to have the same origin as the base URL.
- POST, PUT, PATCH and DELETE are not sent unless `--allow-writes`; they are listed under "Skipped" in the report.
- `--scan-only` sends only GET and HEAD, never writes a file, and exits 2 with `--json` or `--allow-writes`.
- Redirects are not followed; a 302 is compared as a 302.
- Tests assert this with a spy in place of `fetch` and with real services that record what they received.

## The Example Services

`examples/services.ts` starts the made-up Tasklane quote service twice: v1 (live) and v2 (candidate), each on a free port of 127.0.0.1, stopped by the code that started them. Six endpoints: `GET /health`, `GET /quotes/:id`, `GET /quotes?customer=`, `POST /quotes`, `GET /prices/:sku`, `GET /customers/:id`. `examples/seeded-differences.json` lists the 8 seeded differences; `test/demo.test.ts` fails if the demo reports any more or any fewer.

| Seeded difference | Request | Kind |
|---|---|---|
| v2 rounds the total down | `GET /quotes/q-1001` | changed |
| v2 drops `phone` | `GET /customers/c-17` | missing |
| v2 adds `currency` | `GET /prices/W-100` | extra |
| v2 sends the price as text | `GET /prices/G-200` | type |
| 404 against 410 | `GET /quotes/q-9999` | status |
| list in the opposite order | `GET /quotes?customer=c-17` | order |
| `cache-control` is `no-store` | `GET /quotes/q-1003` | header |
| v2 answers 400 ms later | `GET /prices/W-400` | slower |

The harmless noise the rules ignore: `requestId`, `generatedAt` and `fetchedAt` in the bodies, `x-request-id` and `x-trace-id` headers, tag order for `c-17`, and a price of 10.0004 against 10 under a tolerance of 0.001.

## Configuration

| Command or option | What it does |
|---|---|
| `--requests <file>` | The requests to replay. Required. |
| `--old <baseUrl>`, `--new <baseUrl>` | The live service and the candidate. Required. |
| `--rules <file>` | The rules file. Without it nothing is ignored. |
| `--json <file>` | Also write the JSON report. Not with `--scan-only`. Checked before any request is sent: a missing folder or a folder as the path exits 2. |
| `--scan-only` | GET and HEAD only; writes nothing. |
| `--allow-writes` | Send POST, PUT, PATCH and DELETE to both. |
| `--allow-remote` | Accept base URLs that are not on this computer. |
| `--timeout <ms>` | Per request, default 10000. |
| `npm run compare -- ...` | `shadow-compare` without installing the bin. |
| `npm run demo` | The demo (exits 1 on purpose). |

## CI Integration

```yaml
- { package: shadow-compare, browsers: false, command: npm test }
```

The row is in the test matrix of [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). The demo is not in CI because it exits 1 by design; the test that runs it and checks the 8 seeded differences is. The package is also in `scripts/typecheck.mjs`.

## Limits

| Limit | Value |
|---|---|
| Requests in a file | 5000 |
| Items per array when matching by content | 2000 (longer arrays are compared by position) |
| Time per request | 10 seconds by default |
| Text shown per cell | 40 characters (skipped request names and reasons 80) |

Known limits: the first request that gets no answer from a service ends the run (exit 2) instead of being noted and skipped; repeated headers such as `Set-Cookie` are joined into one value, so two cookies are compared as one text.

## What It Does Not Do

- It does not compare against a recording: both services must be running now.
- No authentication flows or request chaining; send fixed headers and bodies.
- No streaming or binary bodies; a body is read as text.
- Latency from one sample is noisy, so use a generous limit. It is a tripwire, not a benchmark.
- It does not fix anything: it reports.
- All data in the examples is invented.

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Exit 2, "not on this computer" | The address is not local. | Check the address, or add `--allow-remote` if you mean it. |
| Every request differs in `header x-request-id` | The noise is not in the rules. | Add the header to `ignoreHeaders`. |
| A request is "Skipped" | It is a write. | Leave it, or add `--allow-writes` if replaying it twice is safe. |
| `slower` appears on a warm laptop only sometimes | The limit is close to normal variation. | Raise `maxSlowerMs`, or use `maxSlowerRatio`. |
| A list reports `order` and you do not care | Item order is not a promise. | Add the array's path to `orderInsensitiveArrays`. |
| Exit 2, "Unknown rule" | A typo in the rules file. | Use a name from the list it prints. |

## Development

```bash
cd packages/shadow-compare
npm ci
npm test            # 233 tests, under 30 seconds (the CLI tests start real processes)
npm run demo        # exits 1 on purpose
node ../../node_modules/typescript/bin/tsc -p tsconfig.json   # or: node scripts/typecheck.mjs at the repo root
```
