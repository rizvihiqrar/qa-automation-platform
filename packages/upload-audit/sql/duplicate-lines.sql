-- Title: Duplicate Lines
-- Kind: problem
-- Finds: Groups of lines that match on work order, part, quantity, amount, cost and the exact time entered.
-- Why: The same line sent in twice (a re-sent file, a double click) is charged twice and inflates both revenue and cost.
-- Limits: Two real lines that match to the second are flagged too. A copy with any field changed is not a duplicate here.
WITH keyed AS (
  SELECT
    id, upload_id, work_order_id, part_code, qty, amount_cents, cost_cents, entered_at,
    row_number() OVER (PARTITION BY work_order_id, part_code, qty, amount_cents, cost_cents, entered_at ORDER BY id) AS rn,
    count(*) OVER (PARTITION BY work_order_id, part_code, qty, amount_cents, cost_cents, entered_at) AS copies,
    group_concat(id, ',') OVER (PARTITION BY work_order_id, part_code, qty, amount_cents, cost_cents, entered_at ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS ids
  FROM upload_lines
)
SELECT
  k.ids AS ref,
  k.work_order_id,
  k.part_code,
  k.qty,
  k.amount_cents,
  k.cost_cents,
  k.entered_at,
  k.copies,
  (SELECT count(DISTINCT x.upload_id) FROM upload_lines x
    WHERE x.work_order_id = k.work_order_id AND x.part_code = k.part_code AND x.qty = k.qty
      AND x.amount_cents = k.amount_cents AND x.cost_cents = k.cost_cents AND x.entered_at = k.entered_at) AS uploads_used
FROM keyed k
WHERE k.rn = 1 AND k.copies > 1
ORDER BY k.id;
