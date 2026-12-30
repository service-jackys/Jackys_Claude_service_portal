-- Modification #463: who sees master workbook information on the revenue and budget pages, and a
-- permission of its own for the Transport rules tab. Additive only; nothing changes until the
-- Admin changes the setting or unticks the permission.
CREATE TABLE IF NOT EXISTS revenue_display_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  workbook_info text NOT NULL DEFAULT 'all' CHECK (workbook_info IN ('all', 'admin', 'none')),
  updated_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO revenue_display_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

INSERT INTO permissions (code, description)
VALUES ('revenue_dashboard.tab_transport', 'Service Revenue Dashboard tab: Transport rules')
ON CONFLICT (code) DO NOTHING;

-- Every role that can open the dashboard today keeps the tab.
INSERT INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, np.id
  FROM role_permissions rp
  JOIN permissions p ON p.id = rp.permission_id AND p.code = 'revenue_dashboard.read'
  JOIN permissions np ON np.code = 'revenue_dashboard.tab_transport'
ON CONFLICT DO NOTHING;
