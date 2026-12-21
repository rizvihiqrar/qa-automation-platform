# AI feedback synthesis: forty tickets and reviews, five themes, every theme checked

[← Back to Program management](../README.md) · Drafted with Claude, an AI assistant, and reviewed by Iqrar Rizvi.

**At a glance:** Checking each AI-drafted theme against its items exposes the wrong ones. Tickets and reviews are invented. **3 of 5 themes failed the check.**

<details>
<summary>About this page</summary>

An AI draft groups customer feedback into themes. This page checks each theme against the items it came from, and counts what the draft got wrong.

**Overview:** An AI tool can read forty messages and hand back five tidy themes in seconds, and the themes will sound right. This page shows how to find out whether they are: count what each theme claims, look up each quote in the message it came from, and see how many messages ended up in the wrong place.

Every ticket and review is invented, written in the short style of real ones. Claude, an AI assistant, wrote them, wrote the draft grouping with three wrong themes and four misplaced items planted in it, and wrote the check. In real use a person does the check, reading each message; here that second reading was done by Claude as well, and Iqrar Rizvi has reviewed it. No customer said any of these things.

</details>

## Result

<!-- gen:summary -->
|  |  |
|---|---|
| Tickets and reviews | 40 |
| Themes in the AI draft | 5 |
| Items the draft put in the right theme | 36 of 40 (90%) |
| Themes the check found wrong | 3 of 5 |
| Wrong themes planted in the draft | 3 |
| Raised that were not planted | 0 |
<!-- /gen:summary -->

## How a theme is checked

A theme fails if any of these is true:

1. **Count.** It claims a number of items that is not the number the draft put in it.
2. **Share right.** Fewer than three in four of the items in it belong to it, by the check.
3. **Quote.** A quote it cites is not in the text of the item it cites. This is the sign of a paraphrase passed off as a quotation.
4. **Quote source.** A quote it cites is real but comes from an item that belongs to another theme.

Each item is also checked once on its own: the draft's theme against the checked theme. The share of items in the right theme is the second measure.

## What the draft claimed

<details>
<summary>Show details</summary>

<!-- gen:claims -->
| Theme | The draft’s claim |
|---|---|
| Sign-in and account access | People are locked out, or the codes and reset emails never reach them. |
| Slow pages | Screens take many seconds to open or respond, and it got worse after an update. |
| Billing and charges | People are charged twice, charged the wrong amount or not refunded. |
| Export problems | Exported files are missing data, cut off or garbled. |
| Notifications | Alerts come late, too often or after being switched off. |
<!-- /gen:claims -->

</details>

## Each theme against its items

<details>
<summary>Show details</summary>

<!-- gen:themes -->
| Theme | Claims | In the draft | Right | Share right | Belong to it but put elsewhere | Verdict |
|---|---|---|---|---|---|---|
| Sign-in and account access | 5 | 5 | 5 | 100% | F05, F06, F07 | Holds |
| Slow pages | 7 | 7 | 7 | 100% | F14 | Holds |
| Billing and charges | 11 | 11 | 8 | 73% | None | **Wrong** |
| Export problems | 12 | 9 | 8 | 89% | None | **Wrong** |
| Notifications | 8 | 8 | 8 | 100% | None | **Wrong** |
<!-- /gen:themes -->

### The themes that fail

<!-- gen:findings -->
| Theme | What is wrong | Detail |
|---|---|---|
| Billing and charges | Holds too many items that belong elsewhere | only 8 of the 11 items in it belong to it (73%, under the 75% line) |
| Export problems | Claims a count that is not what it holds | claims 12 items but the draft put 9 in it |
| Notifications | Quotes words that are not in the item | the quote cited from F36 is not in its text |
<!-- /gen:findings -->

### The quotes

<!-- gen:quotes -->
| Theme | Item | Quote | In the item’s text | Item belongs to this theme |
|---|---|---|---|---|
| Sign-in and account access | F01 | “Password reset email never arrives” | Yes | Yes |
| Sign-in and account access | F03 | “no way to move the code app to the new phone” | Yes | Yes |
| Slow pages | F09 | “about 20 seconds” | Yes | Yes |
| Slow pages | F12 | “much slower after the last update” | Yes | Yes |
| Billing and charges | F17 | “Charged twice for the same month” | Yes | Yes |
| Billing and charges | F20 | “still not on the card” | Yes | Yes |
| Export problems | F25 | “drops the last column” | Yes | Yes |
| Export problems | F28 | “cuts off the right side of wide tables” | Yes | Yes |
| Notifications | F33 | “arrive hours after the event” | Yes | Yes |
| Notifications | F36 | “turned every alert off and the summary still comes” | **No** | Yes |
<!-- /gen:quotes -->

### Items in the wrong theme

<!-- gen:misgrouped -->
| Item | Text | The draft said | The check says |
|---|---|---|---|
| F05 | Locked out after five tries and the unlock took two days. A 10 dollar unlock fee was charged on top. | Billing and charges | Sign-in and account access |
| F06 | Account locked while travelling. Support unlocked it, then a reactivation charge appeared on the card. | Billing and charges | Sign-in and account access |
| F07 | Cannot sign in on the tablet, the page loops back to the start. Was billed for the month anyway. | Billing and charges | Sign-in and account access |
| F14 | Report page times out after a minute, so the file never gets made. | Export problems | Slow pages |
<!-- /gen:misgrouped -->

</details>

## All forty items

<details>
<summary>Show details</summary>

<!-- gen:items -->
| ID | Kind | Text | The draft | The check |
|---|---|---|---|---|
| F01 | ticket | Password reset email never arrives. Tried three times, checked spam. | Sign-in and account access | Sign-in and account access |
| F02 | review | Two-step code expires before the text message shows up. | Sign-in and account access | Sign-in and account access |
| F03 | ticket | Locked out after a phone change; no way to move the code app to the new phone. | Sign-in and account access | Sign-in and account access |
| F04 | review | Sign-in page forgets the email address every single time. | Sign-in and account access | Sign-in and account access |
| F05 | ticket | Locked out after five tries and the unlock took two days. A 10 dollar unlock fee was charged on top. | Billing and charges | Sign-in and account access |
| F06 | review | Account locked while travelling. Support unlocked it, then a reactivation charge appeared on the card. | Billing and charges | Sign-in and account access |
| F07 | ticket | Cannot sign in on the tablet, the page loops back to the start. Was billed for the month anyway. | Billing and charges | Sign-in and account access |
| F08 | review | Sign-in with the work account fails with a blank error screen. | Sign-in and account access | Sign-in and account access |
| F09 | ticket | Dashboard takes about 20 seconds to open. | Slow pages | Slow pages |
| F10 | review | Search freezes the whole page for several seconds on every key press. | Slow pages | Slow pages |
| F11 | ticket | Slow on mobile data, spinner for ages. | Slow pages | Slow pages |
| F12 | review | Page loads got much slower after the last update. | Slow pages | Slow pages |
| F13 | ticket | The list of orders stops responding when it has more than a few hundred rows. | Slow pages | Slow pages |
| F14 | review | Report page times out after a minute, so the file never gets made. | Export problems | Slow pages |
| F15 | ticket | Opening an old project takes longer than making coffee. | Slow pages | Slow pages |
| F16 | review | Typing in the notes box lags behind by a second or two. | Slow pages | Slow pages |
| F17 | ticket | Charged twice for the same month. | Billing and charges | Billing and charges |
| F18 | review | Invoice shows the old plan price, not the discounted one. | Billing and charges | Billing and charges |
| F19 | ticket | Receipt shows the wrong company name and cannot be edited. | Billing and charges | Billing and charges |
| F20 | review | Refund promised ten days ago, still not on the card. | Billing and charges | Billing and charges |
| F21 | ticket | Annual renewal charged without any warning email. | Billing and charges | Billing and charges |
| F22 | review | Tax is added twice on the invoice. | Billing and charges | Billing and charges |
| F23 | ticket | Cancelled the plan but the charge came again the next month. | Billing and charges | Billing and charges |
| F24 | review | Card update form rejects a valid card, so the payment fails. | Billing and charges | Billing and charges |
| F25 | ticket | CSV export drops the last column. | Export problems | Export problems |
| F26 | review | Exported dates come out as numbers in the spreadsheet. | Export problems | Export problems |
| F27 | ticket | No way to export only the selected rows. | Export problems | Export problems |
| F28 | review | PDF export cuts off the right side of wide tables. | Export problems | Export problems |
| F29 | ticket | Export of a large project stops at 10000 rows without saying so. | Export problems | Export problems |
| F30 | review | Wish the export kept the filters that are on screen. | Export problems | Export problems |
| F31 | ticket | Exported file opens with garbled accents in names. | Export problems | Export problems |
| F32 | review | Scheduled export emails arrive with an empty attachment. | Export problems | Export problems |
| F33 | ticket | Alert emails arrive hours after the event. | Notifications | Notifications |
| F34 | review | Too many notifications; cannot choose which ones to keep. | Notifications | Notifications |
| F35 | ticket | Phone alerts keep coming after the setting is switched off. | Notifications | Notifications |
| F36 | review | Switched off every alert, yet the daily summary still arrives. | Notifications | Notifications |
| F37 | ticket | Same notification shows up three times on the phone. | Notifications | Notifications |
| F38 | review | Alert links open the sign-in page instead of the item. | Notifications | Notifications |
| F39 | ticket | Quiet hours setting ignores the time zone. | Notifications | Notifications |
| F40 | review | Notification sound cannot be changed or muted separately. | Notifications | Notifications |
<!-- /gen:items -->

</details>

## What this does not show

- It tells whether a theme is supported by its items, not whether five is the right number of themes. A better draft might have six, or split one theme in two.
- An item that fits two themes is put in one. The sign-in items that mention a charge could be argued either way; the check put them under the problem the writer started with.
- The planted errors are the kinds an AI draft is known to make (a stretched count, a loose quote, a theme that takes in neighbours). They are not a measure of how often one tool makes them.
- Forty items is small enough to read in one sitting, which is the point; at a few thousand, the same checks would be run by script on a sample.

## Run it

```
node scripts/feedback-synthesis.mjs          # check the data and the page
node scripts/feedback-synthesis.mjs --write  # rewrite the generated tables
node --test scripts/feedback-synthesis.test.mjs
```

The facts live in [feedback.json](feedback.json). The test puts each kind of mistake into a copy of it and expects the check to name it.
