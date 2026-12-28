-- Title: Cost Drift
-- Kind: problem
-- Finds: Parts whose average unit cost in a month is more than 10 percent over the catalogue baseline.
-- Why: A cost that creeps up unnoticed eats the margin on every job that uses the part.
-- Limits: A month needs at least 5 lines of the part to count. The 10 percent and 5 lines are written below; change them there. Compares to the baseline, not to last month.
SELECT
  l.part_code || ' ' || strftime('%Y-%m', l.entered_at) AS ref,
  l.part_code,
  strftime('%Y-%m', l.entered_at) AS month,
  c.baseline_cost_cents,
  CAST(round(avg(l.cost_cents * 1.0 / l.qty)) AS INTEGER) AS avg_unit_cost_cents,
  round(100.0 * (avg(l.cost_cents * 1.0 / l.qty) / c.baseline_cost_cents - 1), 1) AS percent_over_baseline,
  count(*) AS lines
FROM upload_lines l
JOIN catalogue c ON c.part_code = l.part_code
GROUP BY l.part_code, strftime('%Y-%m', l.entered_at)
HAVING count(*) >= 5 AND avg(l.cost_cents * 1.0 / l.qty) * 100 > c.baseline_cost_cents * 110
ORDER BY l.part_code, month;
