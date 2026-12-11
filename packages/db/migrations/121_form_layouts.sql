-- Modification #385: step-workflow layouts for long forms.
--
-- One row per long form. The Admin picks how that form looks for everyone: classic (the current long
-- page), step-bar (A), side-rail (B) or focus (D). Changing it never touches saved data or drafts.
CREATE TABLE IF NOT EXISTS form_layouts (
  page_key text PRIMARY KEY
    CHECK (page_key IN ('job-card', 'walk-in', 'new-request', 'quotation', 'inspection', 'di-job')),
  layout text NOT NULL DEFAULT 'classic'
    CHECK (layout IN ('classic', 'step-bar', 'side-rail', 'focus')),
  updated_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Starting choices as approved in the mockup of 11 Dec 2026; the Admin can switch any of them at any time.
INSERT INTO form_layouts (page_key, layout) VALUES
  ('job-card', 'side-rail'),
  ('walk-in', 'focus'),
  ('new-request', 'step-bar'),
  ('quotation', 'step-bar'),
  ('inspection', 'classic'),
  ('di-job', 'classic')
ON CONFLICT (page_key) DO NOTHING;
