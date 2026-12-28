-- Title: Usage By Day
-- Kind: summary
-- Finds: One row per working day with the number of files, lines and the money uploaded; a day with nothing shows 0.
-- Why: It is the picture of normal use, and the dashboard draws its bars from it.
-- Limits: Runs from the first to the last upload day. Weekends and the days listed in non_working_days are left out.
WITH RECURSIVE bounds AS (
  SELECT date(min(uploaded_at)) AS first_day, date(max(uploaded_at)) AS last_day FROM uploads
),
days(day) AS (
  SELECT first_day FROM bounds
  UNION ALL
  SELECT date(days.day, '+1 day') FROM days, bounds WHERE days.day < bounds.last_day
),
working AS (
  SELECT day FROM days
  WHERE strftime('%w', day) NOT IN ('0', '6') AND day NOT IN (SELECT day FROM non_working_days)
)
SELECT
  w.day,
  (SELECT count(*) FROM uploads u WHERE date(u.uploaded_at) = w.day) AS files,
  (SELECT count(*) FROM upload_lines l JOIN uploads u ON u.id = l.upload_id WHERE date(u.uploaded_at) = w.day) AS lines,
  (SELECT coalesce(sum(l.amount_cents), 0) FROM upload_lines l JOIN uploads u ON u.id = l.upload_id WHERE date(u.uploaded_at) = w.day) AS amount_cents,
  (SELECT coalesce(sum(l.cost_cents), 0) FROM upload_lines l JOIN uploads u ON u.id = l.upload_id WHERE date(u.uploaded_at) = w.day) AS cost_cents
FROM working w
WHERE w.day IS NOT NULL
ORDER BY w.day;
