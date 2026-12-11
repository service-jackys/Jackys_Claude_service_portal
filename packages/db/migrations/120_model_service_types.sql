-- Modification #383: model service types.
--
-- A service job card's automatic service charge follows the model's SERVICE TYPE (SDA, MDA Standard,
-- MDA Built-in, MDA Gas charging, AC) and the warranty status, read from the live Rate card. This table
-- keeps one row per model so the portal can pick the type itself next time. A type a user enters for a
-- model not in the table is saved as 'unverified' and a review request is raised; a type changed on one
-- job changes that job only and raises a request. Admin or Service Head verify. The first entry stays;
-- a different later entry is flagged as a conflict.
CREATE TABLE IF NOT EXISTS model_service_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key text NOT NULL UNIQUE,
  model_no text NOT NULL,
  brand text,
  main_group text,
  group_name text,
  sub_group text,
  service_type text NOT NULL
    CHECK (service_type IN ('SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC')),
  status text NOT NULL DEFAULT 'unverified' CHECK (status IN ('verified', 'unverified')),
  entered_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  verified_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS model_service_type_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key text NOT NULL,
  model_no text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('new', 'change', 'conflict')),
  requested_type text NOT NULL
    CHECK (requested_type IN ('SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC')),
  master_type text,
  job_card_id bigint,
  job_reference text,
  reason text,
  requested_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'verified', 'changed', 'rejected')),
  resolved_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS model_service_type_requests_open_idx
  ON model_service_type_requests (status, created_at DESC);

-- The service type a job card was saved with (this job only; the model row is separate).
ALTER TABLE service_job_cards ADD COLUMN IF NOT EXISTS service_type text
  CHECK (service_type IS NULL OR service_type IN ('SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'));

INSERT INTO permissions (code, description)
VALUES ('service_types.review', 'Verify, change or reject model service types and see the review notifications')
ON CONFLICT (code) DO NOTHING;

-- Admin holds every permission; Service Head is whoever approves job closures today.
INSERT INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, np.id
FROM role_permissions rp
JOIN permissions op ON op.id = rp.permission_id AND op.code = 'service_job_card.approve_closure'
JOIN permissions np ON np.code = 'service_types.review'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'service_types.review'
WHERE r.code = 'admin'
ON CONFLICT DO NOTHING;
