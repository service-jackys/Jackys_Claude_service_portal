import { expect, test } from '@playwright/test';

// Modification #369: the installation-only discount note shows only where it is needed:
// the full note on Overview, a one-line chip with a tooltip on Explorer and Reports, nothing elsewhere.
test('the installation-only discount note is a pill on Overview and Reports, and nowhere else', async ({
  page,
}) => {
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
          role: 'admin',
          permissions: [
            'revenue_dashboard.read',
            'revenue_dashboard.tab_overview',
            'revenue_dashboard.tab_explorer',
            'revenue_dashboard.tab_reports',
            'revenue_dashboard.tab_logic',
            'revenue_dashboard.tab_rate_card',
            'revenue_dashboard.tab_scenario',
            'notes.read',
          ],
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

  // Overview: a small pill, with the full note on hover.
  const overviewChip = page.locator('.rd-tier-chip');
  await expect(overviewChip).toBeVisible();
  await expect(overviewChip).toContainText('each line on its own');
  await expect(overviewChip.locator('.rd-tier-pop')).toBeHidden();
  await overviewChip.hover();
  await expect(overviewChip.locator('.rd-tier-pop')).toContainText('tops out at 25%');
  await expect(overviewChip.locator('.rd-tier-pop')).toContainText('up to 35%');
  await expect(page.locator('.rd-tier-note')).toHaveCount(0);
  await page.mouse.move(0, 0);

  // Reports: only a chip, with the full text on hover.
  await page.locator('.rd-subtab-btn', { hasText: 'Reports' }).click();
  const chip = page.locator('.rd-tier-chip');
  await expect(chip).toBeVisible();
  await expect(page.locator('.rd-tier-note')).toHaveCount(0);
  await expect(chip.locator('.rd-tier-pop')).toBeHidden();
  await chip.hover();
  await expect(chip.locator('.rd-tier-pop')).toBeVisible();
  await expect(chip.locator('.rd-tier-pop')).toContainText('extra leverage for the sales team');

  // Logic applied: neither (move the pointer off the chip first so its tooltip is not in the way).
  await page.mouse.move(0, 0);
  await page.locator('.rd-subtab-btn', { hasText: 'Logic applied' }).click();
  await expect(page.locator('.rd-subtab-btn', { hasText: 'Logic applied' })).toBeVisible();
  await expect(page.locator('.rd-tier-note')).toHaveCount(0);
  await expect(page.locator('.rd-tier-chip')).toHaveCount(0);
});
