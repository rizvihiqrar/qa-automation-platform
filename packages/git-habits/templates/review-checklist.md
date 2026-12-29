# Review checklist

Use it on the pull request, top to bottom. Leave a comment for each box you cannot tick.

- [ ] The description says what changed, why, how it was tested and what could go wrong.
- [ ] The change is small enough to read in one sitting (about 400 lines or fewer).
- [ ] Every new behaviour has a test, and the test fails without the change.
- [ ] Names say what things are. No commented-out code, no leftover debugging.
- [ ] No secrets, tokens or personal data in the diff.
- [ ] Documentation and the changelog are updated where the change is visible.
- [ ] Checks are green, and nothing was skipped to make them green.
- [ ] You can explain the change to someone else. If not, ask.
