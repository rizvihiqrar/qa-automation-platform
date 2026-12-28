-- Title: Row Count Mismatch
-- Kind: problem
-- Finds: Uploads whose recorded row count is not the number of lines that arrived.
-- Why: A file that says 40 rows and delivers 38 lost lines on the way in (or gained some), and nothing else will say so.
-- Limits: An upload with no lines at all is checked too (it shows as 0 actual rows).
SELECT
  u.file_name AS ref,
  u.id AS upload_id,
  u.file_name,
  u.rows AS declared_rows,
  count(l.id) AS actual_rows,
  count(l.id) - u.rows AS difference
FROM uploads u
LEFT JOIN upload_lines l ON l.upload_id = u.id
GROUP BY u.id
HAVING count(l.id) <> u.rows
ORDER BY u.file_name;
