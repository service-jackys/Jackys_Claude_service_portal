-- Petty cash: Accounts' changes (modification #466).
-- Vouchers per month becomes a limit of up to 10 (default 4), and each voucher keeps who created it.
ALTER TABLE petty_cash_settings DROP CONSTRAINT IF EXISTS petty_cash_settings_vouchers_per_month_check;
ALTER TABLE petty_cash_settings ADD CONSTRAINT petty_cash_settings_vouchers_per_month_check
  CHECK (vouchers_per_month BETWEEN 1 AND 10);
ALTER TABLE petty_cash_settings ALTER COLUMN vouchers_per_month SET DEFAULT 4;
UPDATE petty_cash_settings SET vouchers_per_month = 4;
ALTER TABLE petty_cash_vouchers DROP CONSTRAINT IF EXISTS petty_cash_vouchers_seq_check;
ALTER TABLE petty_cash_vouchers ADD CONSTRAINT petty_cash_vouchers_seq_check CHECK (seq BETWEEN 1 AND 10);
ALTER TABLE petty_cash_vouchers ADD COLUMN created_by bigint REFERENCES profiles (id) ON DELETE SET NULL;
UPDATE petty_cash_vouchers SET created_by = submitted_by;
