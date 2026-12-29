[← Back to overview](README.md)

# evidence-pack: Technical Guide

## How It Works

```
scenario (steps) -> captureScenario -> CapturedRun[]  -> writePack -> folder
                    page + screenshot                      |-- steps/<scenario>/<nn>-<step>.png
                    after each step                        |-- results.json  (Playwright JSON shape)
                                                           |-- evidence.html (pictures inside)
                                                           `-- manifest.json (size and SHA-256 of the rest)
folder -> verifyPack -> { ok, problems[] }
```

| File | Job |
|---|---|
| `src/page.ts` | The page under test (a mock expense claim form) and the built-in defect switch |
| `src/scenarios.ts` | The 3 scenarios and 10 steps |
| `src/capture.ts` | Runs a scenario, takes the pictures, stops at the first failed step |
| `src/results.ts` | `toPlaywrightJson`: the results file the Release Gate reads |
| `src/html.ts` | The self-contained report, `esc`, `slug` and the screenshot file names |
| `src/pack.ts` | `writePack`, `verifyPack` and the manifest |
| `src/cli.ts` | `build` and `verify` |

## Decisions

- **The results file copies the Playwright JSON shape** instead of adding an adapter to the Release Gate. The Release Gate already reads `stats.expected`, `unexpected`, `flaky` and `skipped`, and a test (EP-07, EP-08) reads the written file back through its real `fromPlaywright`.
- **A scenario is one test.** A scenario fails if any step fails; the failing step's number, title and reason go in the error message.
- **Not-run steps are listed, not dropped.** A report with fewer steps than the plan would look like a shorter test.
- **The time stamp is an argument.** `generatedAt` is passed in, so EP-14 can show that the same input makes the same bytes.
- **The manifest is written last** and does not list itself.
- **No scripts in the report.** It is a static file: it works from an email attachment or a ticket.

## Tests

25 tests: 17 in `tests/evidence.spec.ts`, 3 in `tests/cli.spec.ts` (Chromium only, because the command line always uses Chromium) and 5 in `tests/docs.spec.ts`. A shared clean capture and a shared capture with the built-in defect are made once in the first file.

| ID | What it proves |
|---|---|
| EP-01 | The page refuses an empty claim and accepts a valid one |
| EP-02 | A clean run passes 3 scenarios and 10 steps |
| EP-03 | Every step that ran has a real PNG; 7 distinct pictures for 10 steps |
| EP-04 | The built-in defect fails exactly one scenario at step 4, with the reason and a picture |
| EP-05 | After a failed step the rest are not-run and have no picture; a page that closes mid-step fails that step |
| EP-06 | The results file has the Playwright shape and the right counts |
| EP-07 | The Release Gate adapter passes a clean pack, blocks a failing one and blocks an empty one |
| EP-08 | The results file read back from disk gives the same answer |
| EP-09 | Screenshot names are numbered, readable, in a folder per scenario |
| EP-10 | The report has no outside links or scripts, one picture per step that ran, and the verdict |
| EP-11 | A failed step is marked in words and symbols, not colour alone |
| EP-12 | Scenario text is escaped; an error is one line with no colour codes |
| EP-13 | File names are safe (no `..`, no empty name, at most 40 characters) |
| EP-14 | The same input makes the same pack; a rebuild into the same folder leaves no earlier file behind |
| EP-15 | The manifest has the right size and SHA-256 for every file; a fresh pack verifies |
| EP-16 | `verify` names a changed picture, a changed report, a missing file and an extra file |
| EP-17 | `verify` says so when the manifest is missing, broken or has no file list; refuses paths outside the folder; `--expect` catches a rewritten manifest |
| EP-18 | `build` exits 0, prints the manifest's SHA-256, and `verify` (also with `--expect`) passes on a clean pack |
| EP-19 | `build --seeded-bug` exits 1 and still writes a pack that shows the failure |
| EP-20 | `verify` exits 1 on a changed pack or a wrong `--expect`, and 2 with nothing to check or an option with no value |
| EP-21 | The README links its pictures and guide, and they exist |
| EP-22 | The console picture shows what a built-in build prints |
| EP-23 | Test ids, the guide table and the counts agree, including the platform README row |
| EP-24 | `examples/seeded-results.json` is what the built-in build writes |
| EP-25 | Every command and option in the README exists |


### Deliberate Breaks

Each of these was put into the code once and the named test failed; the code was then put back.

| Break | Test that failed |
|---|---|
| `verify` stops comparing hashes | EP-16 |
| The report stops escaping `<` | EP-12 |
| The results file counts a failed scenario as passed | EP-06 |
| The scenario keeps running after a failed step | EP-05 |
| The built-in defect also hits small claims | EP-04 |
| A rebuild stops clearing the earlier pack | EP-14 |
| `verify` stops checking paths outside the folder | EP-17 |
| `verify` stops comparing the kept manifest hash | EP-17 |
| The screenshot is taken outside the error handling | EP-05 |

## Limits And Known Gaps

- Pictures are not compared across runs.
- The manifest proves a pack matches itself. It does not prove who made it, and it cannot vouch for itself: keep the SHA-256 that `build` prints and pass it to `verify --expect`.
- Rendering differs between machines, so pictures and hashes are only comparable inside one pack.
