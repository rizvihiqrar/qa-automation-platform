// The tables of the made-up company's database. Money is whole cents, times are local "YYYY-MM-DD HH:MM:SS" text.
export const SCHEMA = `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL
);
CREATE TABLE catalogue (
  part_code TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  baseline_cost_cents INTEGER NOT NULL CHECK (baseline_cost_cents > 0)
);
CREATE TABLE non_working_days (
  day TEXT PRIMARY KEY,
  reason TEXT NOT NULL
);
CREATE TABLE work_orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  work_date TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  closed_at TEXT,
  CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);
CREATE TABLE uploads (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL UNIQUE,
  uploaded_at TEXT NOT NULL,
  rows INTEGER NOT NULL CHECK (rows >= 0),
  uploaded_by TEXT NOT NULL
);
CREATE TABLE upload_lines (
  id INTEGER PRIMARY KEY,
  upload_id INTEGER NOT NULL REFERENCES uploads(id),
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  part_code TEXT NOT NULL REFERENCES catalogue(part_code),
  qty INTEGER NOT NULL CHECK (qty > 0),
  amount_cents INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL,
  entered_at TEXT NOT NULL
);
CREATE INDEX upload_lines_order ON upload_lines(work_order_id);
CREATE INDEX upload_lines_upload ON upload_lines(upload_id);
`;
