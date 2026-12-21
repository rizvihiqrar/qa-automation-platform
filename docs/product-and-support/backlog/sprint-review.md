# Sprint review: qa-practice-api, 2026-11-08 to 2026-11-20

[← Back to the backlog](README.md) · Drafted with Claude, an AI assistant. No person has reviewed it yet.

**At a glance:** What changed in the service over thirteen days. Taken from this repository's own pull requests. **7 pull requests: 4 planned, 3 pulled in.**

<details>
<summary>About this page</summary>

A review of what changed in the service over thirteen days. "Sprint" here means a dated window of merged pull requests by one person; there was no team, planning meeting or demo. Claude, an AI assistant, wrote this review, and no person has reviewed it yet. Dates are the merge dates GitHub records, in UTC, so an evening merge shows the next day here and the local day in the roadmap.

</details>

## Delivered

<!-- gen:delivered -->
7 pull requests changed the service (dependency updates not counted): 4 were planned and 3 were pulled in during the window.

| Date | Pull request | What shipped | Planned |
|---|---|---|---|
| 2026-11-08 | [#148](https://github.com/rizvihiqrar/qa-automation-platform/pull/148) | Form-data upload and HTTPS certificate tests | yes |
| 2026-11-09 | [#152](https://github.com/rizvihiqrar/qa-automation-platform/pull/152) | Incident game day with a postmortem | yes |
| 2026-11-10 | [#154](https://github.com/rizvihiqrar/qa-automation-platform/pull/154) | OpenTelemetry Collector in Docker and logs joined to traces | yes |
| 2026-11-14 | [#169](https://github.com/rizvihiqrar/qa-automation-platform/pull/169) | Filter counts that add up | no |
| 2026-11-14 | [#176](https://github.com/rizvihiqrar/qa-automation-platform/pull/176) | Image-upload edge cases | no |
| 2026-11-16 | [#181](https://github.com/rizvihiqrar/qa-automation-platform/pull/181) | Exploratory charters on the product list | no |
| 2026-11-20 | [#204](https://github.com/rizvihiqrar/qa-automation-platform/pull/204) | Head and tail sampling measured | yes |
<!-- /gen:delivered -->

## Carried over

Two items were planned alongside other work, did not fit, and shipped later in the window.

<!-- gen:carried -->
| Item | Planned with | Shipped in |
|---|---|---|
| Incident game day | [#148](https://github.com/rizvihiqrar/qa-automation-platform/pull/148) | [#152](https://github.com/rizvihiqrar/qa-automation-platform/pull/152) |
| Sampling and cost | [#154](https://github.com/rizvihiqrar/qa-automation-platform/pull/154) | [#204](https://github.com/rizvihiqrar/qa-automation-platform/pull/204) |
<!-- /gen:carried -->

## What was learned

<!-- gen:learned -->
- Refusing an upload before reading its body cut some clients off, so they saw a network error and not the 401. The route now reads first, which opened story PA-08. ([source](../../../packages/qa-practice-api/TECHNICAL.md))
- Reading the sampling output while it was still being written failed about 2 runs in 30. It became a test of its own. ([source](../../../packages/qa-practice-api/README.md))
- One deliberate break in sampling was not caught: a very short wait changed nothing in these tests. It is story PA-10, not a footnote. ([source](../../../packages/qa-practice-api/README.md))
<!-- /gen:learned -->

## Next

The top of the [priority order](README.md#priority-order):

<!-- gen:next -->
1. [PA-06](README.md#pa-06) Refuse a one-character password
2. [PA-07](README.md#pa-07) Retry a sign-up or order safely after a lost connection
3. [PA-09](README.md#pa-09) Put uploads in the API document
<!-- /gen:next -->
