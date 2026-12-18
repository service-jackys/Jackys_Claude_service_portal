-- Modification #404: Annual leave planner for the service center staff.
-- A new Service staff list (people with or without a portal login), a changeable limit per team
-- role for how many may be on leave at the same time, and the leave itself (calendar days).
-- Additive only: technicians and profiles are untouched; a staff row may optionally point at both.
CREATE TABLE service_staff (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  team_role text NOT NULL,
  profile_id bigint UNIQUE REFERENCES profiles (id) ON DELETE SET NULL,
  technician_id bigint UNIQUE REFERENCES technicians (id) ON DELETE SET NULL,
  joined_on date,
  annual_leave_days smallint NOT NULL DEFAULT 30,
  -- Hidden from everyone except Administrators and the person himself.
  management_only boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_staff_name_check CHECK (length(trim(name)) BETWEEN 1 AND 120),
  CONSTRAINT service_staff_role_check CHECK (
    team_role IN ('supervisor', 'technician', 'helper', 'carpenter_helper', 'customer_care', 'management')
  ),
  CONSTRAINT service_staff_days_check CHECK (annual_leave_days BETWEEN 0 AND 366)
);

CREATE TABLE leave_role_limits (
  team_role text PRIMARY KEY,
  max_off smallint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_role_limits_role_check CHECK (
    team_role IN ('supervisor', 'technician', 'helper', 'carpenter_helper', 'customer_care')
  ),
  CONSTRAINT leave_role_limits_max_check CHECK (max_off BETWEEN 1 AND 20)
);

INSERT INTO leave_role_limits (team_role, max_off)
VALUES ('supervisor', 1), ('technician', 1), ('helper', 1), ('carpenter_helper', 1), ('customer_care', 1)
ON CONFLICT DO NOTHING;

CREATE TABLE staff_leaves (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id bigint NOT NULL REFERENCES service_staff (id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'planned',
  note text,
  -- True when it was approved past the role limit or past the days left; the reason is kept.
  over_limit boolean NOT NULL DEFAULT false,
  override_reason text,
  entered_by_profile_id bigint REFERENCES profiles (id),
  approved_by_profile_id bigint REFERENCES profiles (id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_leaves_status_check CHECK (status IN ('planned', 'approved', 'cancelled')),
  CONSTRAINT staff_leaves_dates_check CHECK (ends_on >= starts_on AND ends_on - starts_on < 366),
  CONSTRAINT staff_leaves_note_check CHECK (note IS NULL OR length(note) <= 500)
);

CREATE INDEX staff_leaves_staff_idx ON staff_leaves (staff_id, starts_on);
CREATE INDEX staff_leaves_dates_idx ON staff_leaves (starts_on, ends_on) WHERE status <> 'cancelled';

INSERT INTO permissions (code, description)
VALUES
  ('leave_planner.read', 'Leave planner: see the yearly planner (Administrator and Service Head rows stay hidden)'),
  ('leave_planner.self', 'Leave planner: see only your own leave'),
  ('leave_planner.write', 'Leave planner: add, change and cancel planned leave on behalf of staff'),
  ('leave_planner.approve', 'Leave planner: approve leave, and approve past the role limit with a reason'),
  ('leave_planner.manage', 'Leave planner: manage the Service staff list and the limit per team role')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code LIKE 'leave_planner.%'
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
