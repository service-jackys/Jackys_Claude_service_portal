-- Modification #387: the read-only "Job card" tab of an opened job can also use a step layout.
-- Starts as classic (the current full page); the Admin chooses on Admin > Form layouts.
ALTER TABLE form_layouts DROP CONSTRAINT IF EXISTS form_layouts_page_key_check;
ALTER TABLE form_layouts ADD CONSTRAINT form_layouts_page_key_check
  CHECK (page_key IN ('job-card', 'job-card-view', 'walk-in', 'new-request', 'quotation', 'inspection', 'di-job'));
INSERT INTO form_layouts (page_key, layout) VALUES ('job-card-view', 'classic')
ON CONFLICT (page_key) DO NOTHING;
