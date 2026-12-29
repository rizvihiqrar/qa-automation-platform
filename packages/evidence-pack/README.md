[![evidence-pack: a picture for every step, and proof the pack was not edited](docs/banner.svg)](docs/banner.svg)

# evidence-pack

Runs scripted checks in a real browser, saves a numbered screenshot after every step, and packs the result into one folder: a single self-contained HTML report, a results file in the Playwright JSON shape that the Release Gate reads as it is, and a manifest with the SHA-256 of every file. A step that fails is shown with its reason and a picture of the failure, and the steps after it are marked "not run" instead of being left out. A verify command re-hashes the folder and names every file that was changed, removed or added after the pack was made. It is for testers who must hand proof to a release manager, an auditor or a client.

**In plain English:** "It passed" is only a claim. This tool keeps the proof: what was done at each step, what the page looked like, and a fingerprint of every file so a later edit shows. The same results file goes straight into the release go or no-go decision.

**[Technical guide →](TECHNICAL.md)**

[![Console output: a pack built with the seeded defect, verified as intact, then verified again after the report was edited, which names the changed file](docs/console.svg)](docs/console.svg)

*Run on a made-up form, the Lantern Freight expense claim. One defect is seeded on purpose (`--seeded-bug`): a claim over $500 is confirmed without its cents. The pack shows it, and the edit that follows is caught.*

## Installation

```bash
cd packages/evidence-pack && npm ci && npx playwright install chromium firefox
```

Node 24 or later. Node runs the TypeScript directly, so there is no build step. The only libraries are Playwright and `@types/node`.

## Quick Start

```bash
npm run build -- --out pack                 # 3 scenarios, 10 screenshots, exits 0
npm run build -- --out pack --seeded-bug    # one scenario fails, exits 1 on purpose
npm run verify -- --dir pack                # exits 0 if nothing changed, 1 if anything did, 2 if there is nothing to check
npm run verify -- --dir pack --expect <sha>  # also fails if manifest.json is not the one whose SHA-256 you kept
```

Open `pack/evidence.html` in any browser. Give `pack/results.json` to the Release Gate:

```bash
node ../release-gate/src/cli.js --policy gate.policy.json --playwright evidence=pack/results.json
```

## At A Glance

- 3 scenarios and 10 steps on a made-up expense claim form: a small claim accepted, an empty form refused with three reasons, and a claim over $500 that needs an approver.
- One screenshot after every step that ran, named `steps/<scenario>/<nn>-<what-was-done>.png`, numbered in step order.
- A failed step keeps its reason and its picture. The steps after it are "not run" and have no picture, so a gap is never hidden.
- One HTML report with the pictures inside it (no outside links, no scripts), a verdict line, and a mark in words and symbols (`✔ Passed`, `✖ Failed`), not colour alone. Light and dark.
- `results.json` has the Playwright JSON reporter shape (`stats.expected`, `unexpected`, `flaky`, `skipped`). The Release Gate counts it as it counts any Playwright run: a failed scenario blocks, and a pack with no scenarios blocks.
- `manifest.json` lists every file with its size and SHA-256. `verify` reports a changed, missing or extra file by name, and a manifest entry that points outside the folder.
- `build` prints the manifest's own SHA-256. Keep it in the ticket or the pull request: `verify --expect` then catches a manifest that was rewritten along with the files.
- A rebuild into the same folder removes the earlier pack's files first, so no old picture is left behind.
- A page that crashes or closes during a step fails that step with the reason instead of stopping the build.
- An option with no value (`--out --seeded-bug`) is bad usage and exits 2.
- The same input makes the same pack, byte for byte. The time stamp is passed in, never read inside the report code.
- Text from a scenario is escaped in the report and file names are made safe, so a title cannot add markup or leave the folder.
- Exit codes: 0 all passed or verified, 1 a scenario failed or a file changed, 2 bad usage.
- 25 tests, 22 of them run in Chromium and Firefox, including one for each deliberate break listed in the technical guide.

## Features

### Capture

`captureScenario` loads the page, runs each step, and takes a screenshot after the step's check, so the picture shows what the check saw. A step is a title and one function that does one thing and checks one thing. The first failing step stops the scenario; the rest are recorded as not run.

### Pack

`writePack` writes the pictures, `results.json`, `evidence.html` and last `manifest.json`. A folder that was written by the same code from the same input is identical, which is what lets `verify` mean something.

### Verify

`verifyPack` compares the folder with its manifest. It names each file that changed (size or hash), each listed file that is missing and each file that is not listed. It does not say who changed it or why: a hash shows that a file differs, not that the new one is wrong. It does not protect the manifest on its own: someone who edits a picture and rewrites the manifest passes a plain `verify`. Keep the SHA-256 that `build` prints somewhere separate (the pull request or the ticket) and pass it with `--expect`, and a rewritten manifest is caught too.

### The Page Under Test

`src/page.ts` is a small invented form with one rule worth testing: a claim over $500 needs an approver. With `seededBug` the confirmation of a large claim drops its cents, which is exactly the kind of defect a screenshot helps explain.

## Test Evidence

25 tests (EP-01 to EP-25). The list is in the [technical guide](TECHNICAL.md#tests).

## Limits

- The pictures are of one made-up page. The builder is the part that carries over: replace `src/scenarios.ts` and `src/page.ts` with your own steps.
- Screenshots are not compared with earlier ones. For that see `visual-regression-demo`.
- A pack made on one machine may differ byte for byte from one made on another (fonts and rendering), so `verify` compares a pack with its own manifest, never with another pack.

## License

MIT
