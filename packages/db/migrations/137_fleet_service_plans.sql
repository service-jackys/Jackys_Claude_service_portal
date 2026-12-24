-- Fleet: service intervals by vehicle type and fuel (modification #436). Additive only.
ALTER TABLE fleet_vehicles
  ADD COLUMN vehicle_type text CHECK (vehicle_type IN ('pickup', 'truck', 'van', 'car')),
  ADD COLUMN fuel_type text CHECK (fuel_type IN ('diesel', 'petrol')),
  ADD COLUMN interval_overrides jsonb NOT NULL DEFAULT '{}';

-- Only plans an admin has saved are stored; the starting values live in the code.
CREATE TABLE fleet_service_plans (
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('pickup', 'truck', 'van', 'car')),
  fuel_type text NOT NULL CHECK (fuel_type IN ('diesel', 'petrol')),
  items jsonb NOT NULL,
  updated_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_type, fuel_type)
);

INSERT INTO permissions (code, description)
VALUES ('fleet.admin', 'Fleet: change service plans and the intervals of a vehicle')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code = 'fleet.admin'
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
