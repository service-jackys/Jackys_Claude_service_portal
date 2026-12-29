-- Booking dates are today or later unless the user may back-date (modification #449). Additive only.
INSERT INTO permissions (code, description)
VALUES ('appointments.backdate', 'Schedules: book or move a visit to a past date')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code = 'appointments.backdate'
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
