# Runbook: Web app returns server errors

**When it fires:** More than 5 server errors in 5 minutes.

1. Open the log stream and read the last stack trace.
2. Roll back the last deployment if it started with a release.
3. Write what you found in the incident note and close the alert.
