-- Modification #399: working-day TAT. Additive only (new columns, two new tables, new settings).
-- Nothing existing is changed or deleted, and no job card or appointment row is rewritten.

-- 1. Jobs moved from the old Google Sheet portal are flagged so they stay out of TAT averages.
ALTER TABLE service_job_cards
  ADD COLUMN IF NOT EXISTS migrated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS migrated_at timestamptz,
  ADD COLUMN IF NOT EXISTS migrated_by bigint REFERENCES profiles (id) ON DELETE SET NULL;

-- 2. The date and remark typed when a job leaves Spare pending or Customer approval pending.
--    This table is the source of truth for the TAT; the line added under Service rendered is a copy.
CREATE TABLE IF NOT EXISTS service_job_card_tat_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_card_id bigint NOT NULL REFERENCES service_job_cards (id) ON DELETE CASCADE,
  history_id bigint REFERENCES service_job_card_status_history (id) ON DELETE SET NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  paused_on date NOT NULL,
  event_date date NOT NULL,
  remark text NOT NULL,
  approval_method text,
  created_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_job_card_tat_events_remark_check CHECK (length(btrim(remark)) > 0),
  CONSTRAINT service_job_card_tat_events_date_check CHECK (event_date >= paused_on)
);
CREATE INDEX IF NOT EXISTS service_job_card_tat_events_job_idx
  ON service_job_card_tat_events (job_card_id, created_at, id);

-- 3. Earlier visit dates of an appointment, kept whenever it is rescheduled.
CREATE TABLE IF NOT EXISTS appointment_visit_dates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id bigint NOT NULL REFERENCES appointments (id) ON DELETE CASCADE,
  previous_date date NOT NULL,
  new_date date NOT NULL,
  changed_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_visit_dates_appt_idx
  ON appointment_visit_dates (appointment_id, changed_at, id);

-- 4. Settings (all editable in Admin). tat_target_days / tat_late_days already exist and now mean
--    job cards: green up to tat_target_days working days, amber up to tat_late_days, red above.
INSERT INTO revenue_settings (key, value, description) VALUES
  ('tat_appointment_green_days', '3'::jsonb, 'TAT: Scheduled appointments are green up to this many working days from the visit date, red above.'),
  ('tat_hold_green_days', '5'::jsonb, 'TAT: jobs on hold (Spare pending, Customer approval pending) are green up to this many working days, red above.'),
  ('tat_backdate_flag_days', '3'::jsonb, 'TAT: a date typed this many days back or more is listed in the Admin audit list.'),
  ('tat_days_off', '[0]'::jsonb, 'TAT: weekdays that are never counted (0 = Sunday ... 6 = Saturday).'),
  ('tat_holidays', '[{"name":"UAE National Day","from":"2026-12-02","to":"2026-12-03"},{"name":"New Year''s Day","from":"2027-01-01","to":"2027-01-01"}]'::jsonb, 'TAT: public holidays that are never counted (Eid dates are added when announced).')
ON CONFLICT (key) DO NOTHING;
