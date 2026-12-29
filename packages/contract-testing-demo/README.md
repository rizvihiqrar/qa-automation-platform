# contract-testing-demo

Consumer-driven contract testing with [Pact](https://docs.pact.io). A frontend consumer defines what it expects from a users API, Pact records those expectations as a contract, and the provider check verifies the real [DummyJSON](https://dummyjson.com) API still honours them.

**In plain English:** When two pieces of software talk to each other, each side expects certain things from the other. This writes those expectations down and checks them automatically, so a change on one side can't silently break the other.

---

## How It Works

```
consumer/userConsumer.spec.js        provider/userProvider.spec.js
  defines 3 interactions      ──►       verifies the contract
  against a Pact mock server            against https://dummyjson.com
            │                                    ▲
            └──── pacts/FrontendApp-UsersAPI.json ┘
```

| Interaction | Request | Expected |
|---|---|---|
| A paginated user list | `GET /users` | 200 with a `users` array |
| A single user | `GET /users/1` | 200 with the user's fields |
| A missing user | `GET /users/9999` | 404 |

---

## Running

```bash
npm install
npm test               # consumer first (writes the pact), then provider
npm run test:consumer
npm run test:provider
npm run test:broker         # the broker steps below, against an in-process stand-in (no Docker)
npm run repro:slow-connect   # shows the CI network failure fixed below
```

**36 tests:** 3 consumer interactions, 1 provider verification covering all three, 1 check of the network setting, 4 of the rate limit pass-through below and 27 of the broker steps.

---

## Pact Broker And can-i-deploy

A Pact Broker is a small server that keeps the contracts and the results of checking them, and answers one question: is this version safe to release? The files in [`broker/`](broker) run that flow against a broker on your own computer, and the answer goes to the [Release Gate](../release-gate) as one of its checks.

```bash
docker compose -f broker/docker-compose.yml up -d        # a local broker at http://localhost:9292 (user demo, password demo)
export PACT_BROKER_USERNAME=demo PACT_BROKER_PASSWORD=demo
node broker/cli.js publish --url http://localhost:9292 --version 1.0.0 --tag main
node broker/cli.js record --url http://localhost:9292 --version 1.0.0 --provider-version p-1 --success true
node broker/cli.js can-i-deploy --url http://localhost:9292 --version 1.0.0 --out contract.json
node ../release-gate/src/cli.js --policy <policy> --version 1.0.0 --check api-contract=contract.json
docker compose -f broker/docker-compose.yml down -v      # stop it and throw the data away
```

| Step | What it does | Exit code |
|---|---|---|
| `publish` | Uploads `pacts/FrontendApp-UsersAPI.json` under a version, with an optional tag | 0 done, 2 broker refused or unreachable |
| `record` | Records that the provider check passed or failed against that pact (the Pact verifier does this itself in a full set-up) | 0 done, 2 error |
| `can-i-deploy` | Asks the broker. Yes is exit 0. No, or no result yet, is exit 1 | 0 yes, 1 no or unknown, 2 error |

An answer of "unknown" (nothing has been verified yet) counts as not safe, never as a pass. The `--out` file is `{ "passed": …, "summary": … }`, which the Release Gate reads as a check.

I ran this against a real broker in Docker (image pinned to 3.3.1): publish, then unknown (exit 1), then a passing result and yes (exit 0), then a failing result on another version and no (exit 1), and the Release Gate returned GO on the yes file. The 27 tests do not need Docker: they use a small stand-in for the broker that answers the same four calls.

---

## Fix Log

- **Order:** `npm test` ran plain `jest`, which could start the provider check before the consumer had written the pact file. It now runs the consumer, then the provider.
- **Compression:** DummyJSON sits behind Cloudflare and returns brotli-compressed bodies when the client allows it. The Pact verifier couldn't parse them ("expected value at line 1 column 1") on the two 200 responses. The verifier now sends `Accept-Encoding: identity`.
- **Rate limit (flaky):** DummyJSON answered `429 Too Many Requests` to two of the three interactions when many CI runs went through at once, and the Pact verifier does not retry. It now talks to DummyJSON through [`provider/rate-limit-proxy.js`](provider/rate-limit-proxy.js), which waits as `Retry-After` asks (20 s in total at most) and tries up to 4 more times. Every other status passes straight through, so a broken contract still fails. Four tests cover it against a local stand-in.
- **Slow first connect (flaky, 1 CI run in 80):** the provider check failed with `AggregateError [ETIMEDOUT 172.64.80.1:443, ENETUNREACH 2606:4700:…]`, then hung until the 30 s timeout. Node tries each address of a host for 250 ms before moving on (happy eyeballs). The runner has no IPv6, so when the IPv4 connect to Cloudflare took longer than 250 ms, Node dropped it for an IPv6 address that failed at once. The Pact proxy swallowed the error and the verifier waited. [`provider/network.js`](provider/network.js) gives each address 5 s, and a test fails if that setting is lost (checked: with the line removed it reads 250). `npm run repro:slow-connect` shows the same error on any machine: it connects to a far-away host with 10 ms and 50 ms per address, then connects with 5 s.
