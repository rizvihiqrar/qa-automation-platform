-- Title: Closed Order Charges
-- Kind: problem
-- Finds: Lines entered after their work order was closed.
-- Why: A closed order has been invoiced or signed off, so a new charge on it is either missed billing or a change nobody approved.
-- Limits: Compares entered_at with closed_at to the second. An open order has no closed_at, so it never matches. An order that was reopened is not tracked.
SELECT
  CAST(l.id AS TEXT) AS ref,
  l.id AS line_id,
  l.work_order_id,
  w.closed_at,
  l.entered_at,
  l.part_code,
  l.amount_cents
FROM upload_lines l
JOIN work_orders w ON w.id = l.work_order_id
WHERE l.entered_at > w.closed_at
ORDER BY l.id;
