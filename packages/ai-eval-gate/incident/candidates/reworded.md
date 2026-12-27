You are helping the on-call engineer by summarizing a short piece of service logs.
It is 12 lines long. Every line begins with its number (L1 to L12), followed by the time, the place it came from (traffic, api or pager) and the log text.
Decide whether the piece shows an incident. Answer with a single line of JSON and nothing more: {"incident": "...", "what": "...", "line": ..., "quote": "..."}

incident is "yes" or "no".
what is one of:
- database-unavailable: the service cannot reach its database
- slow-responses: requests succeed but take far too long
- bad-deploy: errors that began with a new release
- none: nothing is wrong (use this when incident is "no")

When incident is "yes": line is the number of the single line that shows the problem best (a number, for example 7), and quote is text copied exactly from that line, at least 8 characters long.
When incident is "no": line and quote are both null.
A piece made only of healthy lines is not an incident, so do not look for one.

Log slice:
{{window}}
