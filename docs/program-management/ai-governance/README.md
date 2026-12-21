# AI tool governance: a usage policy and one assessment

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Reading the code finds risks that a README-only draft misses. Assesses this repository's own AI test generator. **The first draft missed 3 risks.**

<details>
<summary>About this page</summary>

A short usage policy and an assessment template, applied to one AI tool this repository uses: the model call in [ai-test-generator](../../../packages/ai-test-generator).

**Overview:** Before a team relies on an AI tool, someone should write down what is sent to it, what comes back, what could go wrong and what stops it. This does that for a tool that writes test code, and counts what a first attempt missed.

A one-person project assessing its own tool. The "team" is a demo team. Claude, an AI assistant, wrote the first draft, read the code and chose the ratings, and Iqrar Rizvi has reviewed them.

</details>

## Result

<!-- gen:summary -->
|  |  |
|---|---|
| Risks in the first draft, written from the README | 8 |
| Risks the first draft missed, found by reading the code | 3 |
| Controlled | 4 |
| Partly controlled | 5 |
| Open | 2 |
| Policy rules met in full | 2 of 8 |
<!-- /gen:summary -->

The measure is the second row. The [first draft](first-draft.json) was written from the package README alone and committed before the code was read for this assessment. The largest miss: the tool ran the code the model wrote with the API key still in its environment (AR-09). It was fixed the same day, before this page was published ([pull request 223](https://github.com/rizvihiqrar/qa-automation-platform/pull/223)). The workflow had never been run on GitHub, so no run there had exposed the key.

## The tool

<details>
<summary>Show details</summary>

<!-- gen:facts -->
| Question | Answer | Shown in |
|---|---|---|
| What is sent | A fixed instruction text and the whole feature file | [generator.ts](../../../packages/ai-test-generator/src/generator.ts) |
| Where it goes | The model provider's API. If it declines, a fallback model chosen by the provider may answer | [generator.ts](../../../packages/ai-test-generator/src/generator.ts) |
| What comes back | Code, saved to a file and then run | [eval.ts](../../../packages/ai-test-generator/src/eval.ts) |
| Who can start it | A person: by hand on their own machine, or by starting the workflow | [ai-eval.yml](../../../.github/workflows/ai-eval.yml) |
| How it is funded | A paid API key; ten calls for each run of the eval | [ai-eval.yml](../../../.github/workflows/ai-eval.yml) |
<!-- /gen:facts -->

</details>

## Usage policy

<details>
<summary>Show details</summary>

Whether a rule is met follows from its risks: **yes** when all are controlled, **no** when any is open.

<!-- gen:policy -->
| Rule | What it says | Risks | Met |
|---|---|---|---|
| AP-1 | Send the model only public or invented text. | AR-01 | partly |
| AP-2 | Keep the key in a repository secret or the developer's environment, never in a file or a report. | AR-02 | yes |
| AP-3 | A generated test is a draft: a script and then a person review it before it is committed. | AR-03 | partly |
| AP-4 | Run generated code only where it can reach nothing worth taking. | AR-06, AR-09, AR-10 | no |
| AP-5 | A person starts every paid run, and a spending limit caps it. | AR-04 | partly |
| AP-6 | Every saved answer records which model wrote it. | AR-05, AR-11 | partly |
| AP-7 | Never save an incomplete or refused answer. | AR-07 | yes |
| AP-8 | Read and date the provider's data terms before sending a new kind of data. | AR-08 | no |
<!-- /gen:policy -->

</details>

## Risks, highest rating first

<details>
<summary>Show details</summary>

Likelihood and impact are each rated 1 to 3, by judgement.

<!-- gen:risks -->
| Risk | What could happen | Found by | Rating | Status | Control or action |
|---|---|---|---|---|---|
| AR-01 | Confidential text in a feature description is sent to the model provider. | first draft | 2 x 2 = 4 | partly | The eval reads the public example descriptions unless told otherwise. Nothing checks the content, and any folder can be named. **Action:** Say in the README that only public or invented descriptions may be sent. [eval.ts](../../../packages/ai-test-generator/src/eval.ts) |
| AR-03 | A weak or wrong generated test passes review and is trusted. | first draft | 2 x 2 = 4 | partly | A script fails a test with no assertion and warns on fixed waits and brittle selectors. A later requirement review still found five generated tests that check less than their criterion says. **Action:** Keep a person's review before a generated test joins the regression suite. [review.ts](../../../packages/ai-test-generator/src/review.ts), [README.md](../../../docs/requirement-review/README.md) |
| AR-08 | The provider keeps the request data longer, or uses it differently, than the team assumes. | first draft | 2 x 2 = 4 | open | **Action:** Read the provider's data terms for the account, and record what they say with the date. |
| AR-10 | The review does not gate the run: every saved test is executed, including one the review rejects, and the review looks only at test quality, not at what the code can reach. | code review | 2 x 2 = 4 | open | **Action:** Refuse to run a generated file that reads the environment or the file system, or opens another site. [eval.ts](../../../packages/ai-test-generator/src/eval.ts), [review.ts](../../../packages/ai-test-generator/src/review.ts) |
| AR-02 | The API key leaks through the repository, a log or an uploaded artifact. | first draft | 1 x 3 = 3 | controlled | The key is a repository secret in the workflow and .env files are never committed. [ai-eval.yml](../../../.github/workflows/ai-eval.yml), [.gitignore](../../../.gitignore) |
| AR-06 | Generated code is run during the eval and does something harmful on the machine that runs it. | first draft | 1 x 3 = 3 | partly | In the workflow it runs on a throwaway hosted runner, in a job that never has the key. Run by hand, it runs on the developer's own machine, where it can read files, including a saved sign-in. **Action:** Run generated code only on a throwaway runner or in a container. [ai-eval.yml](../../../.github/workflows/ai-eval.yml) |
| AR-09 | Generated tests could read the API key: one command generated and ran them, and passed its whole environment on, so code the model wrote could take it. | code review | 1 x 3 = 3 | controlled | Fixed on 2026-11-29 in pull request 223, before this page was published. Generating and scoring are separate commands, scoring refuses to start while a key is set, the test run gets an allowed list of variables, and the workflow generates and scores on two different runners. Tests fail if any of this is undone. [eval.ts](../../../packages/ai-test-generator/src/eval.ts), [ai-eval.yml](../../../.github/workflows/ai-eval.yml), [ai-eval-workflow.test.mjs](../../../scripts/ai-eval-workflow.test.mjs) |
| AR-05 | A different model, chosen by setting or by fallback, changes the quality without anyone noticing. | first draft | 2 x 1 = 2 | partly | An eval run records the model that answered each file and scores the output. Nothing stops two runs answered by different models being compared, and a single file made with npm run generate has its model printed, not saved. **Action:** Compare runs only between the same models, and save the model beside each file npm run generate makes. [eval.ts](../../../packages/ai-test-generator/src/eval.ts) |
| AR-07 | A refused or cut-off answer is saved as if it were a complete test. | first draft | 1 x 2 = 2 | controlled | Only an answer that ended on its own is saved. A refusal, an answer cut off at the output limit and any other way of stopping are errors, so nothing is written, and each has a test. [generator.ts](../../../packages/ai-test-generator/src/generator.ts), [generator.test.ts](../../../packages/ai-test-generator/test/generator.test.ts) |
| AR-11 | A run's record names only the model that answered the last file, so a fallback on any earlier file is invisible. | code review | 2 x 1 = 2 | controlled | An eval run records the model that answered each file as the file is saved, its model line names every one of them, and a folder that already holds a run is refused. [eval.ts](../../../packages/ai-test-generator/src/eval.ts), [evalEnv.test.ts](../../../packages/ai-test-generator/test/evalEnv.test.ts) |
| AR-04 | Paid calls run more often than intended and cost money. | first draft | 1 x 1 = 1 | partly | The workflow is started by hand and each of its two jobs stops after 20 minutes. No spending limit is recorded. **Action:** Set a monthly spending limit with the provider and record the figure. [ai-eval.yml](../../../.github/workflows/ai-eval.yml) |
<!-- /gen:risks -->

</details>

## Assessment template

<details>
<summary>Show details</summary>

Answer these for any new AI tool before its first use.

1. What exactly is sent to it, and who decides what goes in?
2. Where does it go, who keeps it, for how long, and is it used for training? Record the terms and the date read.
3. What comes back, and what happens to it automatically? Is any of it run?
4. What can that code or action reach: keys, files, the network, other people's data?
5. Who checks the result, with what, and what has the check missed before?
6. How is it known which model or version produced a result?
7. Who can start it, what does a run cost, and what caps it?
8. How is it switched off?

Then list the risks, rate them, link each control to the line that implements it, give each open risk an action, and tie every risk to a policy rule. Read the code or the settings, not only the description: that is where the misses above were.

</details>

## What this does not cover

- The provider's own security and data handling, beyond the open action to read its terms (AR-08).
- Other AI tools used to build this repository.
- AR-09 was fixed before this page was published, and AR-07 and AR-11 on 2026-11-30. The actions on the other risks are recorded, not done.

## Keeping it honest

[`assessment.json`](assessment.json) is the source. [`scripts/ai-governance.mjs`](../../../scripts/ai-governance.mjs) writes the tables, and [`scripts/ai-governance.test.mjs`](../../../scripts/ai-governance.test.mjs) runs with the root tests and fails if a first-draft risk is dropped or reworded, a quoted line has changed, a cited test is gone or skipped, a policy rule claims more than its risks allow, a risk has no rule, or a table differs from the data. A changed line is how most fixes show up, not all: a fix made beside the quoted line would leave the risk marked open until someone reads it again.
