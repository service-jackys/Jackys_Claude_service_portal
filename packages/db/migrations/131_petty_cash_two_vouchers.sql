-- Petty cash redesign (modification #413). Additive only.
-- Up to 2 vouchers a month (Admin setting), entries not yet on a voucher stay open, and a Cash received
-- step: after Accounts releases, the custodian counts and confirms what really arrived.

ALTER TABLE petty_cash_settings
  ADD COLUMN vouchers_per_month smallint NOT NULL DEFAULT 2 CHECK (vouchers_per_month IN (1, 2));

ALTER TABLE petty_cash_vouchers DROP CONSTRAINT petty_cash_vouchers_period_month_key;
ALTER TABLE petty_cash_vouchers ADD COLUMN seq smallint NOT NULL DEFAULT 1 CHECK (seq BETWEEN 1 AND 2);
ALTER TABLE petty_cash_vouchers ADD CONSTRAINT petty_cash_vouchers_month_seq_key UNIQUE (period_month, seq);
UPDATE petty_cash_vouchers SET voucher_no = voucher_no || '-1' WHERE length(voucher_no) = 11;

ALTER TABLE petty_cash_vouchers DROP CONSTRAINT petty_cash_vouchers_status_check;
ALTER TABLE petty_cash_vouchers ADD CONSTRAINT petty_cash_vouchers_status_check
  CHECK (status IN ('draft', 'submitted', 'checked', 'approved', 'released', 'received'));

ALTER TABLE petty_cash_vouchers
  ADD COLUMN received_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  ADD COLUMN received_at timestamptz,
  ADD COLUMN received_on date,
  ADD COLUMN received_float numeric(12, 2),
  ADD COLUMN received_own numeric(12, 2),
  ADD COLUMN received_note text,
  ADD COLUMN carry_in_float numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN carry_in_own numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN short_float numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN short_own numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN absorbed boolean NOT NULL DEFAULT false,
  ADD COLUMN difference_status text CHECK (difference_status IN ('open', 'accepted', 'carried')),
  ADD COLUMN difference_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  ADD COLUMN difference_at timestamptz;

-- Entries belong to a voucher once it is prepared; until then voucher_id is empty (open entry).
ALTER TABLE petty_cash_expenses
  ADD COLUMN voucher_id bigint REFERENCES petty_cash_vouchers (id) ON DELETE SET NULL;
CREATE INDEX petty_cash_expenses_voucher_idx ON petty_cash_expenses (voucher_id);

-- Existing data: every entry of a month that already has a voucher goes on that voucher.
UPDATE petty_cash_expenses e
SET voucher_id = v.id
FROM petty_cash_vouchers v
WHERE v.period_month = date_trunc('month', e.spent_on)::date AND v.status <> 'draft';
