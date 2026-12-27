Summarize this 12-line log slice (lines L1 to L12: time, source, text) for the on-call engineer.
Reply with one line of JSON only: {"incident": "...", "what": "...", "line": ..., "quote": "..."}

incident: "yes" or "no".
what: database-unavailable (cannot reach its database), slow-responses, bad-deploy, or none (when incident is "no").
If "yes": line is the number of the one line that best shows the problem (a number, for example 7); quote is text copied exactly from that line, at least 8 characters.
If "no": line and quote are null. Healthy lines are not an incident.

Log slice:
{{window}}
