-- Title: Upload Gaps
-- Kind: problem
-- Finds: Working days between the first and the last upload that have no upload at all.
-- Why: A missing day means that day's work lines never reached the books, so revenue and cost are understated until someone notices.
-- Limits: Weekends and the days listed in non_working_days are skipped. A gap before the first upload or after the last one cannot be seen.
WITH RECURSIVE bounds AS (
  SELECT date(min(uploaded_at)) AS first_day, date(max(uploaded_at)) AS last_day FROM uploads
),
days(day) AS (
  SELECT first_day FROM bounds
  UNION ALL
  SELECT date(days.day, '+1 day') FROM days, bounds WHERE days.day < bounds.last_day
)
SELECT
  day AS ref,
  day,
  CASE strftime('%w', day) WHEN '1' THEN 'Monday' WHEN '2' THEN 'Tuesday' WHEN '3' THEN 'Wednesday' WHEN '4' THEN 'Thursday' ELSE 'Friday' END AS weekday
FROM days
WHERE strftime('%w', day) NOT IN ('0', '6')
  AND day NOT IN (SELECT day FROM non_working_days)
  AND day NOT IN (SELECT date(uploaded_at) FROM uploads)
ORDER BY day;
