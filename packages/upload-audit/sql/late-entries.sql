-- Title: Late Entries
-- Kind: problem
-- Finds: Lines typed in more than 5 days after their work order's work date.
-- Why: Work that is entered late is billed late and is often a guess from memory, so the amounts deserve a second look.
-- Limits: The 5-day limit is written in the WHERE clause below; change it there. The days are calendar days, not working days.
SELECT
  CAST(l.id AS TEXT) AS ref,
  l.id AS line_id,
  l.work_order_id,
  w.work_date,
  date(l.entered_at) AS entered_on,
  CAST(julianday(date(l.entered_at)) - julianday(w.work_date) AS INTEGER) AS days_late,
  l.part_code,
  l.amount_cents
FROM upload_lines l
JOIN work_orders w ON w.id = l.work_order_id
WHERE julianday(date(l.entered_at)) - julianday(w.work_date) > 5
ORDER BY l.id;
