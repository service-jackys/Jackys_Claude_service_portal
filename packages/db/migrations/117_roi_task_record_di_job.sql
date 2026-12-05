-- Modification #370: a task can also follow up a Delivery & Installation job (di_jobs).
-- Only the allowed record types change; every existing task is unchanged.
ALTER TABLE roi_tasks DROP CONSTRAINT roi_tasks_record_type_check;
ALTER TABLE roi_tasks
  ADD CONSTRAINT roi_tasks_record_type_check CHECK (
    record_type IS NULL OR record_type IN (
      'quotation', 'inspection', 'job_card', 'amc_contract', 'thomson_sale', 'vas_sale', 'di_job'
    )
  );
