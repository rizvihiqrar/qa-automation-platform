# Document and specification review checklist: one document set, six planted mistakes

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** A checklist script finds documents that disagree with each other. Documents and figures are invented. **6 of 6 planted mistakes caught.**

<details>
<summary>About this page</summary>

A short checklist for a set of documents that must agree with each other, and a script that applies the parts of it a machine can.

**Overview:** When a product has a specification, a guide and an installation sheet, a change in one often has to be made in the others, and it is easy to miss one. This page lists what to check, runs the checks that can be run by a script, and counts how many planted mistakes it finds.

Every document, figure and date is invented. Claude, an AI assistant, wrote the checklist, made up the set and planted six mistakes in it, and Iqrar Rizvi has reviewed them. The set is generic on purpose: the same checks apply to any group of documents that state the same things.

</details>

## Result

<!-- gen:summary -->
|  |  |
|---|---|
| Documents in the set | 3 |
| Figures compared | 9 |
| Cross-references followed | 5 |
| Mistakes planted in the set | 6 |
| Caught by the script | 6 of 6 |
| Raised that were not planted | 0 |
<!-- /gen:summary -->

## The checklist

<details>
<summary>Show details</summary>

Do the script's checks first, then the by-eye ones. A document is not ready to issue until every line is ticked.

| # | Check | Done by |
|---|---|---|
| 1 | Each document shows its revision and date, and they match the register's latest line for it | Script |
| 2 | No revision is dated after the day the pack is issued, and a document's revisions go forward in date | Script |
| 3 | A figure stated in more than one document is the same value in each | Script |
| 4 | A figure is given in the same unit everywhere, even when two units would agree (180 cm and 1.8 m) | Script |
| 5 | Each cross-reference points to a document and section that exist | Script |
| 6 | Each cross-reference cites the revision the other document is at now | Script |
| 7 | The section a reference points to still says what the reference claims | By eye |
| 8 | A figure that appears in a picture or table matches the same figure in the text | By eye |
| 9 | A change listed in the revision note is made in every document it touches | By eye |
| 10 | Terms, product names and part numbers are spelled the same way throughout | By eye |

</details>

## The invented set

<details>
<summary>Show details</summary>

Issued on 2026-09-30.

<!-- gen:documents -->
| ID | Title | Revision | Date | Sections |
|---|---|---|---|---|
| SPEC | Product specification | C | 2026-09-21 | 1, 2, 3, 3.1, 3.2, 4, 5 |
| GUIDE | User guide | B | 2026-09-23 | 1, 2, 3, 4 |
| SHEET | Installation sheet | B | 2026-10-02 | 1, 2, 3 |
<!-- /gen:documents -->

The register of revisions:

<!-- gen:register -->
| Document | Revision | Date |
|---|---|---|
| SPEC | A | 2026-08-10 |
| SPEC | B | 2026-09-02 |
| SPEC | C | 2026-09-21 |
| GUIDE | A | 2026-08-24 |
| GUIDE | B | 2026-09-22 |
| SHEET | A | 2026-09-01 |
| SHEET | B | 2026-10-02 |
<!-- /gen:register -->

The figures each document states:

<!-- gen:figures -->
| Figure | SPEC | GUIDE | SHEET |
|---|---|---|---|
| Width | 600 mm | – | 600 mm |
| Maximum load | 40 kg | 45 kg | – |
| Cable length | 1.8 m | 1.8 m | 180 cm |
| Operating temperature | 5 to 35 °C | 5 to 35 °C | – |
<!-- /gen:figures -->

The cross-references:

<!-- gen:refs -->
| From | Section | Points to | Cites revision |
|---|---|---|---|
| SPEC | 2 | SHEET section 2 | B |
| GUIDE | 3 | SPEC section 3.2 | C |
| GUIDE | 4 | SPEC section 3.4 | C |
| GUIDE | 4 | SHEET section 2 | B |
| SHEET | 2 | SPEC section 3.1 | B |
<!-- /gen:refs -->

</details>

## What the script found

<details>
<summary>Show details</summary>

<!-- gen:findings -->
| # | Finding | What the script saw |
|---|---|---|
| 1 | A figure differs between documents | GUIDE: maximum load is 45 kg, but SPEC says 40 kg |
| 2 | A figure is in a different unit | SHEET: cable length is given in cm, but SPEC gives it in m |
| 3 | A reference points at nothing | GUIDE section 4 points to SPEC section 3.4, which does not exist |
| 4 | A reference cites an old revision | SHEET section 2 cites SPEC revision B, but SPEC is now at revision C |
| 5 | A document and the register disagree | GUIDE says revision B of 2026-09-23, but the register says revision B of 2026-09-22 |
| 6 | A revision is dated after the issue | SHEET revision B is dated 2026-10-02, after the pack was issued on 2026-09-30 |
<!-- /gen:findings -->

The first document to state a figure owns it, so the other documents are compared with the specification, which comes first in the set.

</details>

## What the script cannot see

- It does not read the text. A reference to an existing section passes even when that section is about something else (check 7).
- It compares only the figures that were typed into the data. A figure that appears in a document and was never entered is invisible to it.
- It cannot tell which of two disagreeing figures is right, only that they disagree.
- The dates and revisions are invented, so the page says nothing about how often real documents drift apart.

## Run it

```
node scripts/document-review.mjs          # check the data and the page
node scripts/document-review.mjs --write  # rewrite the generated tables
node --test scripts/document-review.test.mjs
```

The facts live in [document-set.json](document-set.json). The test puts each kind of mistake into a copy of it and expects the script to name it.
