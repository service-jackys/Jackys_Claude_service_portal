-- Modification #420: job-first quotations and the old-quotation link clean-up. Additive, except that
-- the one-job-per-quotation rule is relaxed: a combined quotation can now cover several job cards
-- (one line per job). A job card still belongs to one quotation only (job_card_id stays the key).

ALTER TABLE job_card_quotation_links
  DROP CONSTRAINT IF EXISTS job_card_quotation_links_quotation_id_key;

CREATE INDEX IF NOT EXISTS job_card_quotation_links_quotation_idx
  ON job_card_quotation_links (quotation_id);

-- 'new' = made through the job-first pick list; 'old' = old quotation linked afterwards for the
-- record only (no change to charges or status).
ALTER TABLE job_card_quotation_links
  ADD COLUMN IF NOT EXISTS link_kind text NOT NULL DEFAULT 'new'
    CHECK (link_kind IN ('new', 'old')),
  ADD COLUMN IF NOT EXISTS note text;

-- An old quotation that never had a job card is marked so, and leaves the clean-up list.
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS no_job_old_record boolean NOT NULL DEFAULT false;

-- Every link, unlink and switch change, kept for good.
CREATE TABLE IF NOT EXISTS quotation_link_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  profile_id bigint REFERENCES profiles (id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  action text NOT NULL CHECK (action IN ('link', 'unlink', 'mark_no_job', 'switch_on', 'switch_off')),
  quotation_id bigint REFERENCES quotations (id) ON DELETE SET NULL,
  quotation_reference text,
  job_card_id bigint REFERENCES service_job_cards (id) ON DELETE SET NULL,
  job_card_reference text,
  note text
);
CREATE INDEX IF NOT EXISTS quotation_link_log_when_idx ON quotation_link_log (occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS quotation_link_log_quotation_idx ON quotation_link_log (quotation_id);

-- The Admin switch for linking old quotations. One row.
CREATE TABLE IF NOT EXISTS quotation_link_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  linking_enabled boolean NOT NULL DEFAULT true,
  updated_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO quotation_link_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

INSERT INTO permissions (code, description)
VALUES
  ('quotation_link.link', 'Quotations: link an old quotation to an existing job card'),
  ('quotation_link.unlink', 'Quotations: unlink a job card from its quotation (reason required)'),
  ('quotation_link.manage', 'Quotations: turn old-quotation linking on or off (Admin > Masters)')
ON CONFLICT (code) DO NOTHING;

-- Admin gets all three. Service Head (whoever approves job closures) can unlink.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code LIKE 'quotation_link.%'
WHERE r.code = 'admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, np.id
FROM role_permissions rp
JOIN permissions op ON op.id = rp.permission_id AND op.code = 'service_job_card.approve_closure'
JOIN permissions np ON np.code IN ('quotation_link.unlink', 'quotation_link.link')
ON CONFLICT DO NOTHING;
