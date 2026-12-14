-- Modification #390: link a job card to the quotation raised for it, walk-in collection follow-up
-- and a status remark. Additive only: one new table and four new nullable columns. The existing
-- one-source rule of a job card (appointment, quotation or walk-in) is not changed.

-- One quotation per job card (job-first). A quotation made first keeps service_job_cards.quotation_id.
CREATE TABLE IF NOT EXISTS job_card_quotation_links (
  job_card_id bigint PRIMARY KEY REFERENCES service_job_cards (id) ON DELETE CASCADE,
  quotation_id bigint NOT NULL UNIQUE REFERENCES quotations (id) ON DELETE RESTRICT,
  created_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE service_job_cards
  ADD COLUMN IF NOT EXISTS customer_contacted_on date,
  ADD COLUMN IF NOT EXISTS customer_contacted_by text,
  ADD COLUMN IF NOT EXISTS status_remark text,
  ADD COLUMN IF NOT EXISTS repair_completed_at timestamptz;

-- When the job status becomes Repair Completed, remember when (used for "days waiting").
CREATE OR REPLACE FUNCTION service_job_cards_stamp_repair_completed() RETURNS trigger AS $$
BEGIN
  IF NEW.job_final_status = 'Repair Completed'
     AND (TG_OP = 'INSERT' OR OLD.job_final_status IS DISTINCT FROM 'Repair Completed') THEN
    NEW.repair_completed_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS service_job_cards_repair_completed ON service_job_cards;
CREATE TRIGGER service_job_cards_repair_completed
  BEFORE INSERT OR UPDATE OF job_final_status ON service_job_cards
  FOR EACH ROW EXECUTE FUNCTION service_job_cards_stamp_repair_completed();

-- Jobs already Repair Completed: use the last update as the best known date.
UPDATE service_job_cards
   SET repair_completed_at = updated_at
 WHERE job_final_status = 'Repair Completed' AND repair_completed_at IS NULL;
