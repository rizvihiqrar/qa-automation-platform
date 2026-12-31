# Runbook: SQL database DTU is high

**When it fires:** DTU above 90 percent.

1. Find the slowest queries in Query Performance Insight.
2. Scale up one tier as a stop-gap, then fix the query.
3. Write what you found in the incident note and close the alert.
