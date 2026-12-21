-- Petty cash: a separate permission to release the funds (Accounts), so a person who
-- approves a voucher (Management) is not automatically the person who releases it.
INSERT INTO permissions (code, description)
VALUES ('petty_cash.release', 'Petty cash: release the funds after Management approval (Accounts)')
ON CONFLICT (code) DO NOTHING;

UPDATE permissions
SET description = 'Petty cash: approve the voucher (Management)'
WHERE code = 'petty_cash.approve';

-- Nothing changes for existing roles: every role that could approve can still release
-- until the Administrator unticks it (for example on the Accounts role).
INSERT INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, rel.id
FROM role_permissions rp
JOIN permissions app ON app.id = rp.permission_id AND app.code = 'petty_cash.approve'
JOIN permissions rel ON rel.code = 'petty_cash.release'
ON CONFLICT DO NOTHING;
