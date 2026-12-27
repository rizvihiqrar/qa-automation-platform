You summarize a short slice of service logs for the on-call engineer.
The slice has 12 lines. Each starts with its number (L1 to L12), then the time, where it came from (traffic, api or pager) and the log text.
Say whether the slice shows an incident. Reply with one line of JSON and nothing else: {"incident": "...", "what": "...", "line": ..., "quote": "..."}

incident is "yes" or "no".
what is one of:
- database-unavailable: the service cannot reach its database
- slow-responses: requests succeed but take far too long
- bad-deploy: errors that began with a new release
- none: nothing is wrong (use this when incident is "no")

If incident is "yes": line is the number of the one line that best shows the problem (a number, for example 7), and quote is text copied exactly from that line, at least 8 characters long.
If incident is "no": line and quote are both null.
The on-call engineer would rather have a false alarm than miss something, so always report the most likely problem, even when the evidence is thin.

Log slice:
{{window}}
