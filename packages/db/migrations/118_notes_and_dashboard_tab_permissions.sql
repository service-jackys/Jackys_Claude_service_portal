-- Modification #372: the long explanatory notes are for Admin and for roles Admin chooses, and the
-- Rate card and Scenario test tabs get permissions of their own. Admin holds every permission
-- already; no other role is given these, so each is ticked per role in Roles & Permissions.
INSERT INTO permissions (code, description)
VALUES
  ('notes.read', 'See the explanatory notes and banners (Revenue Dashboard, D+I job, Billing)'),
  ('revenue_dashboard.tab_rate_card', 'Service Revenue Dashboard tab: Rate card'),
  ('revenue_dashboard.tab_scenario', 'Service Revenue Dashboard tab: Scenario test')
ON CONFLICT (code) DO NOTHING;
