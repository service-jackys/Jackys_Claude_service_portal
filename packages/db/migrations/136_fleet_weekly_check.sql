-- Fleet management, part 3 (modification #431): weekly check, driver-only login.
-- Additive only. Nothing is seeded except the permission and an empty "Fleet driver" role.

ALTER TABLE fleet_drivers
  ADD COLUMN profile_id bigint REFERENCES profiles (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX fleet_drivers_profile_idx ON fleet_drivers (profile_id);

CREATE TABLE fleet_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id bigint NOT NULL REFERENCES fleet_vehicles (id) ON DELETE CASCADE,
  driver_id bigint REFERENCES fleet_drivers (id),
  checked_on date NOT NULL,
  km integer NOT NULL CHECK (km BETWEEN 0 AND 5000000),
  tyres text NOT NULL CHECK (tyres IN ('good', 'attention')),
  lights_brakes text NOT NULL CHECK (lights_brakes IN ('good', 'attention')),
  fluids text NOT NULL CHECK (fluids IN ('good', 'low')),
  ac text NOT NULL CHECK (ac IN ('good', 'not_cooling')),
  comment text,
  file_name text,
  content_type text,
  storage_key text UNIQUE,
  entered_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fleet_checks_vehicle_idx ON fleet_checks (vehicle_id, checked_on DESC, id DESC);

INSERT INTO permissions (code, description)
VALUES ('fleet.check', 'Fleet: weekly check of own vehicle (driver login, nothing else opens)')
ON CONFLICT (code) DO NOTHING;

WITH created AS (
  INSERT INTO roles (code, display_name, is_builtin)
  VALUES ('fleet_driver', 'Fleet driver', false)
  ON CONFLICT DO NOTHING
  RETURNING id
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT created.id, permissions.id
FROM created JOIN permissions ON permissions.code = 'fleet.check';
