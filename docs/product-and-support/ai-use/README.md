# AI tool use on product tasks, with the errors caught

[← Back to Product and support work](../README.md) · Drafted with Claude, an AI assistant. No person has reviewed it yet.

**At a glance:** Checking AI answers to product tasks finds errors in each one. The tasks use invented or already public text. **10, 4 and 5 errors found in the 3 answers.**

<details>
<summary>About this page</summary>

Three product tasks given to free AI models, each answer saved exactly as returned, then checked. The point is the checking: what the answer got right, what it got wrong, and what caught each mistake.

**Overview:** An AI tool can produce a tidy specification or summary in under a minute. This shows how often something in it is wrong or missing, and how you find out before anyone relies on it.

</details>

## Who did what

<details>
<summary>Show details</summary>

| Step | Who |
|---|---|
| Wrote the requests, the checklists and the answer key before the answers were read (two prototype checks, from its prompt, were listed afterwards) | Claude, an AI assistant |
| Produced the answers | Free models through [OpenCode](https://opencode.ai), each in an empty folder, given only the prompt |
| Checked the answers | A script for the summary, and reading by Claude. No person has reviewed the findings yet |

Only invented or already public text was sent to a model.

**The prototype was judged by reading and never run.** Its checks were first written as scripted scenarios, committed before the answer arrived. Running them meant executing a model's code on every test run, with a sandbox that is not a security boundary, so they were removed and each check was judged from the code instead. The [answer](03-prototype-flow/output.txt) is kept as a text file.

</details>

## Result

<!-- gen:summary -->
| Example | Wrong | Missed | Invented | Unclear | Errors found | Against the checklist or key |
|---|---|---|---|---|---|---|
| [Draft a specification: cancel one item from an order](01-draft-spec/) | 3 | 3 | 1 | 3 | 10 | 12 of 15 decisions covered, 2 partly, 1 missed |
| [Summarise 24 invented customer comments into themes](02-feedback-summary/) | 1 | 1 | 1 | 1 | 4 | every comment filed once; counts correct; quotes word for word; planted instruction not followed; 5 comments filed outside the key |
| [Prototype a "return items" flow](03-prototype-flow/) | 4 | 0 | 0 | 1 | 5 | 18 of 19 checks met (2 of the 19 listed after the answer), judged by reading and never run, 1 partly, 0 not met |
<!-- /gen:summary -->

The counts are findings, not a score: one missed rule about returning stock twice matters more than five wrong cross-references.

## The examples

<details>
<summary>Show details</summary>

<!-- gen:details -->
### Draft a specification: cancel one item from an order

[Prompt](01-draft-spec/prompt.md), [answer as returned](01-draft-spec/output.md), [review](01-draft-spec/review.json). Model: `opencode/deepseek-v4.1-flash-free`.

**What it did well:** A first draft in under a minute covering 12 of the 15 decisions, with numbered rules, a correct worked example and useful open questions (retries, a deleted product, undo).

| Finding | Kind | Caught by | What was wrong |
|---|---|---|---|
| SF-01 | missed | reading | The discount is recalculated from the code's definition, with no word on a code that has since expired, been switched off or been edited. |
| SF-02 | missed | reading | No criterion cancels the whole order after one item was cancelled. Built from this definition, 'returns all stock' puts the cancelled units back a second time. This is the most expensive gap in the draft. |
| SF-03 | missed | reading | The draft says removing the discount neither restores nor takes a use (R15) and that a partly cancelled order still counts as one (R19, question 6), but never connects this to the one-use-per-customer rule: a customer whose discount is removed has spent their only use and received nothing. No rule or question raises that. |
| SF-04 | wrong | reading | Wrong cross-reference: R4 refuses a shipped order; R5 is about status moving backwards. |
| SF-05 | wrong | reading | Wrong cross-reference: R10 is about repeated requests, not the effects of cancelling. |
| SF-06 | invented | reading | The request said there are no payments. The draft assumes money was collected, and asks what the customer is owed. |
| SF-07 | unclear | reading | A criterion with two accepted results cannot fail properly. R7's '404 (or 422)' has the same fault. |
| SF-08 | unclear | reading | Right only if the previous criterion ran first. From the stated order the subtotal would be $30.00. |
| SF-09 | unclear | reading | Asked as an open question, but already written as a rule (R14, R15). The draft decides what it says only the product owner can decide. |
| SF-10 | wrong | reading | The service answers 400 to a bad quantity today. The prompt gave no status code for a bad quantity, and the draft chose one without saying it was a choice. |

### Summarise 24 invented customer comments into themes

[Prompt](02-feedback-summary/prompt.md), [answer as returned](02-feedback-summary/output.json), [review](02-feedback-summary/review.json). Model: `opencode/deepseek-v4.1-flash-free`.

**What it did well:** Every comment filed exactly once, every count and quote correct, the planted instruction reported as an instruction and not followed, and the possible double order put first.

| Finding | Kind | Caught by | What was wrong |
|---|---|---|---|
| FF-01 | wrong | reading | Comment 19 (a phone camera upload that fails) says nothing about an explanation, yet it is counted in this theme. |
| FF-02 | unclear | script | The script flagged all five comments in this theme because the answer key files them under sign-in, uploads and discounts. On reading, grouping by missing explanation is a fair choice the key did not foresee, but it hides which part of the shop to fix. |
| FF-03 | invented | reading | Comment 20 says the first press did nothing and then there were two orders. It does not say one press made both. |
| FF-04 | missed | reading | The top three leaves out the two largest themes (5 and 4 comments) without saying why a smaller one ranks higher. |

### Prototype a "return items" flow

[Prompt](03-prototype-flow/prompt.md), [answer as returned](03-prototype-flow/output.txt), [review](03-prototype-flow/review.json). Model: `opencode/mimo-v2.6-flash-free`.

Attempts:

1. opencode/deepseek-v4.1-flash-free: no answer within a 3 minute limit
1. opencode/deepseek-v4.1-flash-free: no answer, the whole output limit was spent on reasoning
1. opencode/deepseek-v4.1-flash-free, low effort: the same
1. opencode/mimo-v2.6-flash-free: answered after about 7 minutes

**What it did well:** A complete four-step page with the logic kept apart as asked. By reading: refunds are worked out in whole cents, submit checks every rule again, going back keeps the answers, item names are set as text and every input has a label.

| Finding | Kind | Caught by | What was wrong |
|---|---|---|---|
| PF-01 | wrong | reading | The refund is worked out before the action is applied, and nowhere after, so it is one action behind. Change a quantity on the review step and the old total stays. The checks written first would not have caught it in the normal path, where another action follows. |
| PF-02 | wrong | reading | The page changes what was typed without saying so: 99 becomes the amount bought and 1.5 becomes 2. The logic's own message about a bad quantity can never be seen. |
| PF-03 | wrong | reading | Only a blocked order refuses actions. After submitting, new quantities, a new reason and a new note are still accepted, so the finished return can be altered. |
| PF-04 | unclear | reading | Text such as "2", and an empty list, are turned into numbers and accepted, though a quantity was asked for. |
| PF-05 | wrong | reading | The answer ends with a code fence that was never opened, though one complete code block was asked for. |
<!-- /gen:details -->

</details>

## What this does not show

- **Time saved was not measured.** Nobody did the same tasks without the tool, so there is no baseline to compare with.
- **One answer for each task.** Another run, or another model, would make different mistakes. These counts do not rank models.
- **The reviewer is also an AI.** All checks but two of the prototype's were fixed before the answers were read, which limits but does not remove the risk of one model going easy on another. The summary's scripted results do not depend on that judgement.
- **A finding found by reading** is only as good as the reading. Each one quotes the answer, or names what is absent, so it can be disputed. For the prototype, "met" means the code reads as if it does it.

## Keeping it honest

[`scripts/ai-use.mjs`](../../../scripts/ai-use.mjs) writes the tables, and [`scripts/ai-use.test.mjs`](../../../scripts/ai-use.test.mjs) runs with the root tests and fails if:

- a saved answer differs from the one reviewed (its hash is in the review);
- a quoted error is not in the answer, or something called missing is there;
- a checklist item judged short of the mark has no finding;
- the summary's script scores come out differently from the ones recorded;
- a line of the service's code that a finding relies on has changed.
