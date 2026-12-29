# Branch names

A branch name says what kind of change it is and what it is about.

```text
<type>/<short-description>
```

| Type | Use it for |
|---|---|
| `feature` | new behaviour |
| `fix` | a bug fix |
| `docs` | documentation only |
| `chore` | tooling, dependencies, clean-up |
| `test` | tests only |

Rules: lower case, numbers and hyphens after the slash, no spaces, no dates. `fix/login-redirect-loop` is good. `Fixes`, `my-branch` and `fix/Login Redirect` are not.
