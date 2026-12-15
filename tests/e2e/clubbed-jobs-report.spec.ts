import { expect, test } from '@playwright/test';

// Modification #396: Service Revenue Dashboard > Reports > Clubbed jobs lists every clubbed invoice;
// rows start collapsed and a click opens the salesmen with their split.
test('Clubbed jobs lists clubbed invoices collapsed and opens the split on click', async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me') {
      return json({
        user: {
          name: 'Finance',
          email: 'finance@jackys.com',
          role: 'staff',
          permissions: [
            'revenue_dashboard.read',
            'revenue_dashboard.tab_reports',
            'revenue_dashboard.export',
            'quotation.read',
          ],
        },
      });
    }
    if (url.pathname === '/api/revenue-dashboard/summary') {
      return json({
        batch: { fileName: 'master.xlsm', uploadedAt: '2026-11-01T08:00:00Z' },
        summary: {
          totals: { jobs: 5, qty: 7, revenue: 1000 },
          options: {
            years: [2026],
            months: [11],
            weeks: [],
            jobTypes: [],
            channels: [],
            costStatuses: [],
          },
          monthly: [],
        },
      });
    }
    if (url.pathname === '/api/revenue-dashboard/lpo-pending')
      return json({
        count: 0,
        total: 0,
        raisedCount: 0,
        raisedTotal: 0,
        carriedCount: 0,
        carriedTotal: 0,
        oldestDays: 0,
        byStatus: {},
      });
    if (url.pathname === '/api/revenue-dashboard/clubbed-jobs') {
      asked.push(url.search);
      return json({
        batch: { id: '1' },
        data: {
          invoices: [
            {
              invoice: '16101571',
              date: '2026-11-12',
              customer: 'Sample Customer',
              jobTypes: ['CSIDO'],
              revenue: 100,
              shared: 100,
              eachShare: 33.33,
              mixed: false,
              salesmen: [
                {
                  salesPerson: 'SANU',
                  lines: 1,
                  qty: 1,
                  ownLines: 0,
                  share: 33.33,
                  credited: 33.33,
                },
                {
                  salesPerson: 'ABDUL',
                  lines: 1,
                  qty: 1,
                  ownLines: 0,
                  share: 33.33,
                  credited: 33.33,
                },
                {
                  salesPerson: 'PRASANTH',
                  lines: 1,
                  qty: 1,
                  ownLines: 0,
                  share: 33.34,
                  credited: 33.34,
                },
              ],
            },
          ],
          totals: { invoices: 1, salesmen: 3, shared: 100, revenue: 100 },
        },
      });
    }
    if (url.pathname.startsWith('/api/revenue-dashboard/')) return json({ data: { rows: [] } });
    return json({}, 404);
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('finance@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  const management = page.getByRole('button', { name: 'Management', exact: true });
  if ((await management.getAttribute('aria-expanded')) !== 'true') await management.click();
  await page.locator('#financeNav').click();
  await page.getByRole('button', { name: 'Service Revenue Dashboard' }).first().click();
  await page.getByRole('tab', { name: 'Reports' }).click();
  await page.getByRole('button', { name: 'Clubbed jobs' }).click();
  const invoice = page.locator('tr.cj-inv', { hasText: '16101571' });
  await expect(invoice).toBeVisible();
  await expect(invoice).toContainText('33.33');
  // collapsed by default
  await expect(page.locator('tr.cj-sub').first()).toBeHidden();
  await invoice.click();
  await expect(page.locator('tr.cj-sub')).toHaveCount(3);
  await expect(page.locator('tr.cj-sub').first()).toBeVisible();
  await expect(page.locator('tr.cj-sub', { hasText: 'PRASANTH' })).toContainText('33.34');
  await invoice.click();
  await expect(page.locator('tr.cj-sub').first()).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download this view (.xlsx)' })).toBeVisible();
  expect(asked.length).toBeGreaterThan(0);
});
