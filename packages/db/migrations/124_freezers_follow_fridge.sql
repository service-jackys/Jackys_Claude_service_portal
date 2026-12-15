-- Freezers follow the fridge capacity rule (modification #395). Off until management has seen the
-- preview on the Rate card and presses Apply.
ALTER TABLE revenue_fridge_logic
  ADD COLUMN freezers_follow_fridge boolean NOT NULL DEFAULT false;
