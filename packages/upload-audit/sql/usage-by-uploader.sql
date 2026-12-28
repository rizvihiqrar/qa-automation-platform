-- Title: Usage By Uploader
-- Kind: summary
-- Finds: For each upload account, how many files and lines it sent and when it last sent one.
-- Why: It shows who the uploads depend on, and an account that went quiet stands out.
-- Limits: Only accounts that uploaded at least once appear.
SELECT
  u.uploaded_by,
  count(DISTINCT u.id) AS files,
  count(l.id) AS lines,
  max(u.uploaded_at) AS last_upload
FROM uploads u
LEFT JOIN upload_lines l ON l.upload_id = u.id
GROUP BY u.uploaded_by
ORDER BY u.uploaded_by;
