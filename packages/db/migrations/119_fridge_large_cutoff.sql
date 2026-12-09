-- Modification #376: the small / large fridge cut-off becomes an admin setting.
--
-- Until now a fridge was "large" above 400 L, fixed in the code. The cut-off is now stored on the one
-- fridge logic row. Management set it to 500 L, so the existing row takes 500; an admin can change it later
-- in the Revenue Dashboard (Rate card, fridge pricing). Items with no litres on file keep the 400 L default.
ALTER TABLE revenue_fridge_logic
  ADD COLUMN IF NOT EXISTS large_litres integer NOT NULL DEFAULT 500
    CHECK (large_litres BETWEEN 50 AND 1500);
