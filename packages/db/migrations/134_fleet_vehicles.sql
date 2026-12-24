-- Fleet management, part 1 (modification #427): vehicles, service records and documents.
-- Additive only. No vehicle data is seeded: everything is entered in the portal.

CREATE TABLE fleet_vehicles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plate_no text NOT NULL UNIQUE CHECK (length(btrim(plate_no)) BETWEEN 1 AND 30),
  make_model text,
  body_type text,
  model_year integer CHECK (model_year IS NULL OR model_year BETWEEN 1980 AND 2100),
  main_driver text,
  current_km integer CHECK (current_km IS NULL OR current_km BETWEEN 0 AND 5000000),
  current_km_on date,
  registration_expiry date,
  insurance_expiry date,
  last_inspection_on date,
  last_inspection_result text CHECK (last_inspection_result IS NULL OR last_inspection_result IN ('passed', 'failed')),
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fleet_services (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id bigint NOT NULL REFERENCES fleet_vehicles (id) ON DELETE CASCADE,
  serviced_on date NOT NULL,
  km integer CHECK (km IS NULL OR km BETWEEN 0 AND 5000000),
  items text[] NOT NULL DEFAULT '{}',
  work_done text,
  garage text,
  invoice_no text,
  cost numeric(12, 2) CHECK (cost IS NULL OR cost >= 0),
  entered_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fleet_services_vehicle_idx ON fleet_services (vehicle_id, serviced_on DESC, id DESC);

CREATE TABLE fleet_documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id bigint NOT NULL REFERENCES fleet_vehicles (id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('mulkiya', 'insurance', 'inspection', 'invoice', 'other')),
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  storage_key text NOT NULL UNIQUE,
  uploaded_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fleet_documents_vehicle_idx ON fleet_documents (vehicle_id, id);

INSERT INTO permissions (code, description)
VALUES
  ('fleet.read', 'Fleet: see vehicles, maintenance, service history and documents'),
  ('fleet.write', 'Fleet: add and change vehicles and service records, upload documents')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code IN ('fleet.read', 'fleet.write')
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
