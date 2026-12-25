import { expect, test, type Page } from '@playwright/test';

// Modification #372: the long explanatory notes are for Admin and roles with notes.read; the Rate card and
// Scenario test tabs have permissions of their own.
async function open(page: Page, permissions: string[]) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 't' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          name: 'U',
          email: 'u@jackys.com',
          role: 'staff',
          permissions,
        },
      });
    if (url.pathname === '/api/revenue-dashboard/transport-rules')
      return json({
        rules: { dailyCap: true, deliveryOnlyCap: true, mixedInvoiceTransport: true, maxTrips: 2 },
        preset: 'new_master',
        label: 'Transport rules: new master logic',
        matchesWorkbook: true,
        appliedToActive: true,
        notRecalculated: false,
        batch: { id: '1', fileName: 'master.xlsm', uploadedAt: '2026-12-04T08:00:00Z' },
        installTier: {
          basis: 'line',
          differs: true,
          workbookTop: 25,
          portalTop: 35,
          savedAt: '2026-12-04T10:00:00Z',
        },
      });
    if (url.pathname === '/api/revenue-dashboard/summary')
      return json({
        batch: { fileName: 'master.xlsm', uploadedAt: '2026-12-04T08:00:00Z' },
        summary: {
          totals: { jobs: 5, qty: 7, revenue: 4321, workbookRevenue: 4500 },
          options: {
            years: [2026],
            months: [],
            weeks: [],
            jobTypes: [],
            channels: [],
            costStatuses: [],
          },
          monthly: [],
          rates: [],
        },
      });
    if (url.pathname.startsWith('/api/revenue-dashboard/'))
      return json({ data: { rows: [], cells: [], columns: [] } });
    return json({}, 404);
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('u@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.evaluate(() => document.getElementById('revenueDashNav')?.click());
}

const base = [
  'revenue_dashboard.read',
  'revenue_dashboard.tab_overview',
  'revenue_dashboard.tab_explorer',
  'revenue_dashboard.tab_reports',
  'revenue_dashboard.tab_logic',
];

test('without notes.read the installation-only note and chip are gone, and Rate card and Scenario test are not offered', async ({
  page,
}) => {
  await open(page, base);
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Overview' })).toBeVisible();
  await expect(page.locator('.rd-tier-note')).toHaveCount(0);
  await expect(page.locator('.rd-tier-chip')).toHaveCount(0);
  await expect(page.locator('.rd-tier-chip')).toHaveCount(0);
  await page.locator('.rd-subtab-btn', { hasText: 'Reports' }).click();
  await expect(page.locator('.rd-tier-chip')).toHaveCount(0);
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Rate card' })).toHaveCount(0);
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Scenario test' })).toHaveCount(0);
  await expect(page.locator('body')).toHaveClass(/no-notes/);
});

test('with notes.read, tab_rate_card and tab_scenario the note and both tabs show', async ({
  page,
}) => {
  await open(page, [
    ...base,
    'notes.read',
    'revenue_dashboard.tab_rate_card',
    'revenue_dashboard.tab_scenario',
  ]);
  await expect(page.locator('.rd-tier-chip')).toBeVisible();
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Rate card' })).toBeVisible();
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Scenario test' })).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/no-notes/);
});
