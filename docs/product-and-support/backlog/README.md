# Backlog and acceptance criteria: qa-practice-api

[← Back to Product and support work](../README.md) · Drafted with Claude, an AI assistant. No person has reviewed it yet.

**At a glance:** Acceptance criteria tied to tests show what is done. Covers this repository's own practice API. **13 stories, 5 done with every criterion tested.**

<details>
<summary>About this page</summary>

A small product backlog for [qa-practice-api](../../../packages/qa-practice-api): user stories with acceptance criteria, an order of priority, and a [sprint review](sprint-review.md) of a real two-week window.

**Overview:** A backlog is the list of what to build next and how anyone will know it is finished. This one holds work already shipped, where each condition points to the test that proves it, and work not yet done, taken from gaps the project had already written down.

This is a one-person project with no product owner or team. Claude, an AI assistant, wrote the stories, reviewed them and set the scores, and no person has reviewed them yet. The stories for shipped work were written after the code, so they show how a criterion is tied to evidence, not how the work was planned.

</details>

## Result

<!-- gen:summary -->
|  |  |
|---|---|
| Stories | 13 |
| Done, every criterion with a passing test | 5 |
| Open, in priority order | 6 |
| Blocked on a product decision | 2 |
| Acceptance criteria | 26 |
| Stories rewritten after review | 5 |
<!-- /gen:summary -->

## Priority order

<details>
<summary>Show details</summary>

Score = (value + risk) / effort, each rated 1 to 3. A tie goes to the older story. The ratings are judgement calls; the arithmetic and the order are checked.

<!-- gen:order -->
| Order | Story | Value | Risk | Effort | Score |
|---|---|---|---|---|---|
| 1 | [PA-06](#pa-06) Refuse a one-character password | 2 | 3 | 1 | 5.0 |
| 2 | [PA-07](#pa-07) Retry a sign-up or order safely after a lost connection | 3 | 3 | 3 | 2.0 |
| 3 | [PA-09](#pa-09) Put uploads in the API document | 2 | 2 | 2 | 2.0 |
| 4 | [PA-10](#pa-10) Show what happens to a trace that outlasts the sampling wait | 2 | 2 | 2 | 2.0 |
| 5 | [PA-11](#pa-11) Answer 404 to an id with trailing letters | 1 | 1 | 1 | 2.0 |
| 6 | [PA-08](#pa-08) Stop a slow anonymous upload holding a connection | 1 | 2 | 2 | 1.5 |
<!-- /gen:order -->

Blocked stories are not scored into this order. They have no acceptance criteria, because writing them would answer a question that belongs to the product owner.

</details>

## Rewritten after review

<details>
<summary>Show details</summary>

Each first draft was read with the questions from the [requirement review](../../requirement-review/README.md): could two people read it differently, would a wrong build pass it, and what does it leave out?

<!-- gen:rewrites -->
| Story | First draft | Why it was rewritten |
|---|---|---|
| PA-01 | Uploads should reject bad files. | Nobody can test 'bad'. Split into the cases a person meets (wrong type, no type, too large), each with its status and message. |
| PA-02 | Support iPhone photos. | It reads as 'accept HEIC', which the service does not do. The need is a clear refusal for HEIC and correct handling of the JPEG a phone can export. |
| PA-03 | Show a count on each category filter. | A count that is shown but wrong would pass. The rule is that the counts agree with each other and with the filtered list, including products with no category. |
| PA-05 | Add sampling to reduce trace volume. | Dropping 90% at random meets that sentence and loses 88 of 100 failures. What must survive is now part of the criterion. |
| PA-06 | Make passwords more secure. | Storage is already covered (salted scrypt). The recorded gap is the missing rule at sign-up, and it changes the API contract, so the document is part of done. |
<!-- /gen:rewrites -->

</details>

## Stories

<!-- gen:stories -->
### PA-01

**Upload a product photo or a document** (done, [#148](https://github.com/rizvihiqrar/qa-automation-platform/pull/148))

As a signed-in user, I want to upload a file and be told exactly why it was refused, so that I can fix it and try again.

- A file sent with no type of its own is judged by its bytes. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))
- A PNG sent as a JPEG is refused with 400 and a message that names both types. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))
- A file of one byte over the limit is refused with 413. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))

### PA-02

**Explain a phone photo that will not work** (done, [#176](https://github.com/rizvihiqrar/qa-automation-platform/pull/176))

As a customer uploading from a phone, I want a message about my kind of photo, so that I know what to change.

- A HEIC photo is refused with 415 and the message says to export JPEG or PNG. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))
- A PNG cut short is refused with 400, not stored. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))
- A photo with a rotation tag is accepted and the reply says so. (tested by [uploads.spec.ts](../../../packages/qa-practice-api/tests/uploads.spec.ts))

### PA-03

**Filter counts a shopper can trust** (done, [#169](https://github.com/rizvihiqrar/qa-automation-platform/pull/169))

As a shopper, I want each category chip's count to match what the filter shows, so that I do not hunt for missing products.

- The category counts add up to the All count. (tested by [products-facets.spec.ts](../../../packages/qa-practice-api/tests/products-facets.spec.ts))
- Each count equals the total the category filter returns. (tested by [products-facets.spec.ts](../../../packages/qa-practice-api/tests/products-facets.spec.ts))
- A product with no category is still counted. (tested by [products-facets.spec.ts](../../../packages/qa-practice-api/tests/products-facets.spec.ts))

### PA-04

**Follow one order from a log line to its trace** (done, [#154](https://github.com/rizvihiqrar/qa-automation-platform/pull/154))

As the person on call, I want each log line to carry the id of its trace, so that I can open the request that wrote it without leaking anyone's details.

- A refused order's log line carries the trace id and the order span id. (tested by [telemetry.spec.ts](../../../packages/qa-practice-api/tests/telemetry.spec.ts))
- A log line holds no password, token, email or product detail. (tested by [telemetry.spec.ts](../../../packages/qa-practice-api/tests/telemetry.spec.ts))
- The Collector removes secrets from spans and logs before they are stored. (tested by [pipeline.spec.ts](../../../packages/qa-practice-api/tests/collector/pipeline.spec.ts))

### PA-05

**Keep every failed order's trace at a lower cost** (done, [#204](https://github.com/rizvihiqrar/qa-automation-platform/pull/204))

As the person paying for trace storage, I want every failing trace kept and only a share of the rest, so that costs fall without losing the evidence.

- Tail sampling keeps every failing trace and about 10% of the others. (tested by [sampling.spec.ts](../../../packages/qa-practice-api/tests/sampling/sampling.spec.ts))
- A kept trace is whole under both policies. (tested by [sampling.spec.ts](../../../packages/qa-practice-api/tests/sampling/sampling.spec.ts))

### PA-06

**Refuse a one-character password** (open)

As an account holder, I want weak passwords refused at sign-up, so that my account is not trivial to guess.

- A one-character password is refused at sign-up. (pinned as a gap by [a07-authentication.spec.ts](../../../packages/qa-practice-api/tests/owasp/a07-authentication.spec.ts))
- The rule is written in the API document, so clients can show it before sending.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-07

**Retry a sign-up or order safely after a lost connection** (open)

As a client whose connection dropped, I want to retry and get the first result, so that I never wonder whether it was saved.

- Sending the same order twice with one idempotency key creates one order and returns it both times.
- The same key with a different body is refused and nothing changes.
- A retry after a cut connection takes stock once.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-09

**Put uploads in the API document** (open)

As a client developer, I want the upload route in the OpenAPI document, so that the drift check and the security scan cover it.

- The OpenAPI document describes the multipart request and every refusal.
- The drift check passes on it, and each new scan finding has a recorded decision.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-10

**Show what happens to a trace that outlasts the sampling wait** (open)

As the person on call, I want to know whether a slow failing request is still kept, so that I can trust the sampling for the worst cases.

- A test sends a failing span after the decision wait and states whether the trace is kept.
- The result and the setting that controls it are written in the package's technical notes.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-11

**Answer 404 to an id with trailing letters** (open)

As a client developer, I want /products/5abc to be refused, so that a broken link is not silently read as product 5.

- An id with anything after the number answers 404 on every route that takes an id.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-08

**Stop a slow anonymous upload holding a connection** (open)

As the service operator, I want an upload with no token to be cut off after a set time, so that slow senders cannot tie up the server.

- A body without a token that is still arriving after the time limit is closed.
- A normal-speed upload without a token still receives its 401.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)

### PA-12

**Check a discount code before ordering** (blocked)

As a customer, I want to see what a code takes off before I order, so that I am not surprised by the total.

Waiting on: Product owner decision: a check route is an easy way to probe for codes, so it needs its own answer on messages and a rate limit.

Source: [review-log.md](../../../docs/ai-written-code/review-log.md)

### PA-13

**Decide whether sign-up may reveal registered emails** (blocked)

As an account holder, I want the sign-up form to say nothing about whether I have an account, so that my use of the shop stays private.

Waiting on: Product owner decision: hiding it changes the 409 that clients rely on and normally needs an email step, which the system does not have.

Source: [TECHNICAL.md](../../../packages/qa-practice-api/TECHNICAL.md)
<!-- /gen:stories -->

## What this does not cover

- No user research: the "so that" in each story is assumed reasoning, not something a user said.
- No estimates in hours or points, and no velocity. One person over two weeks gives no useful rate.
- A cited test proves that the test exists under that name. Whether it passes is CI's job.

## Keeping it honest

[`backlog.json`](backlog.json) is the source. [`scripts/backlog.mjs`](../../../scripts/backlog.mjs) writes the tables (`node scripts/backlog.mjs --write`), and [`scripts/backlog.test.mjs`](../../../scripts/backlog.test.mjs) runs with the root tests and fails if:

- a done story cites a test that does not exist, is skipped, or is expected to fail;
- an open or blocked story quotes a sentence that is no longer in its source file, which is what happens when the gap gets closed;
- the pinned test for the password gap stops being expected to fail;
- a blocked story has criteria, or an open one has none;
- a table on either page differs from the data.
