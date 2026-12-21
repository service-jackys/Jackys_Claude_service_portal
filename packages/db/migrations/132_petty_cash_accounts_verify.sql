-- Petty cash: Accounts verifies the voucher after the Dept. Head and before Management approves.
ALTER TABLE petty_cash_vouchers DROP CONSTRAINT petty_cash_vouchers_status_check;
ALTER TABLE petty_cash_vouchers ADD CONSTRAINT petty_cash_vouchers_status_check
  CHECK (status IN ('draft', 'submitted', 'checked', 'verified', 'approved', 'released', 'received'));
ALTER TABLE petty_cash_vouchers
  ADD COLUMN verified_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  ADD COLUMN verified_at timestamptz;
