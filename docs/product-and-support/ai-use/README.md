# AI tool use on product tasks, with the errors caught

Three product tasks given to an AI model, each answer saved exactly as returned, then checked. The point is the checking: what the answer got right, what it got wrong, and what caught each mistake.

**In plain English:** an AI tool can produce a tidy specification or summary in under a minute. This shows how often something in it is wrong or missing, and how you find out before anyone relies on it.

## Who did what

| Step | Who |
|---|---|
| Wrote the request, the checklist, the answer key and the prototype scenarios | Claude, an AI assistant, working with me, before the answers were read |
| Produced the answers | A free model through [OpenCode](https://opencode.ai), in an empty folder, given only the prompt |
| Checked the answers | Scripts, and reading by Claude. No second person has reviewed the findings |

Only invented or already public text was sent to the model.

## Result

<!-- gen:summary -->
<!-- /gen:summary -->

The counts are findings, not a score: one missed rule about returning stock twice matters more than five wrong cross-references.

## The examples

<!-- gen:details -->
<!-- /gen:details -->

## What this does not show

- **Time saved was not measured.** Nobody did the same tasks without the tool, so there is no baseline to compare with.
- **One run of each task.** Another run, or another model, would make different mistakes. These counts do not rank models.
- **The reviewer is also an AI.** The checks were fixed before the answers were read, which limits but does not remove the risk of one model going easy on another. The scripted results do not depend on that judgement.
- **A finding found by reading** is only as good as the reading. Each one quotes the answer, so it can be disputed.

## Keeping it honest

[`scripts/ai-use.mjs`](../../../scripts/ai-use.mjs) writes the tables, and [`scripts/ai-use.test.mjs`](../../../scripts/ai-use.test.mjs) runs with the root tests and fails if:

- a saved answer differs from the one reviewed (its hash is in the review);
- a quoted error is not in the answer, or something called missing is there;
- a checklist decision marked partly covered or missed has no finding;
- the script scores or the [prototype scenarios](../../../scripts/ai-use-flow.mjs) give a different result from the one recorded;
- a line of the service's code that a finding relies on has changed.

The prototype is code from a model. It was read before it was first run, it runs only while its hash matches, and it runs in an empty JavaScript context with a time limit. That context is not a security boundary: reading the code and pinning its hash are what make this safe.
