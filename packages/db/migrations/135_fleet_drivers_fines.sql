-- Fleet management, part 2 (modification #430): driver master, temporary driver changes and fines.
-- Nothing is seeded. Driver names already typed on vehicles become driver records.

CREATE TABLE fleet_drivers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  phone text,
  licence_no text,
  licence_expiry date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fleet_drivers_name_idx ON fleet_drivers (lower(btrim(name)));

ALTER TABLE fleet_vehicles
  ADD COLUMN main_driver_id bigint REFERENCES fleet_drivers (id) ON DELETE SET NULL;

INSERT INTO fleet_drivers (name)
SELECT DISTINCT ON (lower(btrim(main_driver))) btrim(main_driver)
FROM fleet_vehicles
WHERE length(btrim(coalesce(main_driver, ''))) BETWEEN 1 AND 80;

UPDATE fleet_vehicles v SET main_driver_id = d.id
FROM fleet_drivers d
WHERE lower(btrim(v.main_driver)) = lower(btrim(d.name));
-- fleet_vehicles.main_driver is no longer read; it is kept so nothing typed is lost.

CREATE TABLE fleet_driver_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id bigint NOT NULL REFERENCES fleet_vehicles (id) ON DELETE CASCADE,
  driver_id bigint NOT NULL REFERENCES fleet_drivers (id),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  reason text,
  recorded_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fleet_driver_changes_vehicle_idx ON fleet_driver_changes (vehicle_id, starts_on);

CREATE TABLE fleet_fines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id bigint NOT NULL REFERENCES fleet_vehicles (id) ON DELETE CASCADE,
  fined_on date NOT NULL,
  fined_time time,
  place text,
  violation text NOT NULL CHECK (length(btrim(violation)) BETWEEN 1 AND 120),
  amount numeric(10, 2) NOT NULL CHECK (amount >= 0),
  black_points integer NOT NULL DEFAULT 0 CHECK (black_points BETWEEN 0 AND 100),
  driver_id bigint REFERENCES fleet_drivers (id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'confirmed', 'paid')),
  file_name text,
  content_type text,
  storage_key text UNIQUE,
  entered_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  paid_at timestamptz
);
CREATE INDEX fleet_fines_vehicle_idx ON fleet_fines (vehicle_id, fined_on DESC);
