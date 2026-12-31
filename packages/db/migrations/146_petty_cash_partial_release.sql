-- Accounts may release less than a voucher's amount. What is held back comes with a later voucher.
ALTER TABLE petty_cash_vouchers
  ADD COLUMN released_float numeric(12, 2),
  ADD COLUMN released_own numeric(12, 2),
  ADD COLUMN release_note text,
  ADD COLUMN held_float numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN held_own numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN held_absorbed boolean NOT NULL DEFAULT false,
  ADD COLUMN held_absorbed_by bigint REFERENCES petty_cash_vouchers(id) ON DELETE SET NULL;
