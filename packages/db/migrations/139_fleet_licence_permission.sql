-- Fleet: driving licence copies need their own permission (modification #443). Additive only.
INSERT INTO permissions (code, description)
VALUES ('fleet.licence', 'Fleet: see and manage driving licence copies')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
JOIN permissions ON permissions.code = 'fleet.licence'
WHERE roles.code = 'admin'
ON CONFLICT DO NOTHING;
