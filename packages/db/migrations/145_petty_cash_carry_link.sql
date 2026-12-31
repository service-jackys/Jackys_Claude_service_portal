-- Which voucher took in a difference that Accounts added to the next release, so the voucher can name it.
ALTER TABLE petty_cash_vouchers
  ADD COLUMN absorbed_by bigint REFERENCES petty_cash_vouchers(id) ON DELETE SET NULL;
