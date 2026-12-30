-- Modification #468: the petty cash Add expense pop-up can also use a step layout. Starts as
-- classic (today's three columns); the Admin chooses on Admin > Form layouts.
ALTER TABLE form_layouts DROP CONSTRAINT IF EXISTS form_layouts_page_key_check;
ALTER TABLE form_layouts ADD CONSTRAINT form_layouts_page_key_check
  CHECK (page_key IN ('job-card', 'job-card-view', 'walk-in', 'new-request', 'quotation', 'inspection', 'di-job', 'petty-expense'));
INSERT INTO form_layouts (page_key, layout) VALUES ('petty-expense', 'classic')
ON CONFLICT (page_key) DO NOTHING;
