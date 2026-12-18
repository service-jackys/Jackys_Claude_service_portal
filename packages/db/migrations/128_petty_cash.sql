-- Petty cash for the service center (modification #405). Additive only.
-- Imprest float, expenses with a required receipt, one voucher per month with on-screen sign-offs.

CREATE TABLE petty_cash_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  float_amount numeric(12, 2) NOT NULL DEFAULT 3000 CHECK (float_amount >= 0),
  low_cash_alert numeric(12, 2) NOT NULL DEFAULT 500 CHECK (low_cash_alert >= 0),
  large_expense_limit numeric(12, 2) NOT NULL DEFAULT 500 CHECK (large_expense_limit >= 0),
  custodian_profile_id bigint REFERENCES profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO petty_cash_settings (id) VALUES (1);

CREATE TABLE petty_cash_categories (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  ac_head text,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
INSERT INTO petty_cash_categories (name, sort_order) VALUES
  ('Spare parts', 1), ('Tools and consumables', 2), ('Fuel and parking', 3),
  ('Courier and transport', 4), ('Other', 5);

CREATE TABLE petty_cash_vouchers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period_month date NOT NULL UNIQUE CHECK (period_month = date_trunc('month', period_month)::date),
  voucher_no text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'checked', 'approved', 'released')),
  float_amount numeric(12, 2) NOT NULL,
  counted_cash numeric(12, 2),
  cash_note text,
  reopen_reason text,
  submitted_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  submitted_at timestamptz,
  checked_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  checked_at timestamptz,
  approved_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  approved_at timestamptz,
  released_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  released_at timestamptz,
  scan_file_name text,
  scan_content_type text,
  scan_size_bytes bigint,
  scan_storage_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE petty_cash_expenses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spent_on date NOT NULL,
  category_id bigint NOT NULL REFERENCES petty_cash_categories (id),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  supplier text NOT NULL CHECK (length(btrim(supplier)) BETWEEN 1 AND 160),
  supplier_trn text CHECK (supplier_trn IS NULL OR supplier_trn ~ '^[0-9]{15}$'),
  invoice_no text,
  job_card_ref text,
  total_amount numeric(12, 2) NOT NULL CHECK (total_amount > 0 AND total_amount < 1000000),
  vat_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  paid_from text NOT NULL CHECK (paid_from IN ('float', 'own')),
  paid_by_name text,
  large_note text,
  entered_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT petty_cash_own_needs_name CHECK (paid_from = 'float' OR length(btrim(coalesce(paid_by_name, ''))) > 0)
);
CREATE INDEX petty_cash_expenses_spent_idx ON petty_cash_expenses (spent_on, id);

CREATE TABLE petty_cash_files (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  expense_id bigint NOT NULL REFERENCES petty_cash_expenses (id) ON DELETE CASCADE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  storage_key text NOT NULL UNIQUE,
  uploaded_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX petty_cash_files_expense_idx ON petty_cash_files (expense_id, id);

INSERT INTO permissions (code, description)
VALUES
  ('petty_cash.read', 'Petty cash: see the book, expenses and vouchers'),
  ('petty_cash.write', 'Petty cash: custodian, add and change expenses, count cash, prepare and submit the voucher'),
  ('petty_cash.check', 'Petty cash: check the voucher (Dept. Head)'),
  ('petty_cash.approve', 'Petty cash: approve and release the voucher (Management, Accounts)'),
  ('petty_cash.manage', 'Petty cash: float, alert level, custodian, categories and A/c. Head')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code LIKE 'petty_cash.%'
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
