import { expect, test } from '@playwright/test';

const job = (over: Record<string, unknown>) => ({
  id: 'j1',
  jobCardReference: 'JBC-2026-00300',
  sourceType: 'Scheduler',
  customerName: 'School A',
  jobFinalStatus: 'Customer approval pending',
  finalStatus: null,
  warrantyStatus: 'Out Warranty',
  status: 'open',
  linkedQuotationId: 'q1',
  linkedQuotationReference: 'QO-2026-00099',
  linkedQuotationStatus: 'Approved',
  ...over,
});

test('job list shows the quotation chips and the walk-in collection chip', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const jobs = [
    job({}),
    job({ id: 'j2', jobCardReference: 'JBC-2026-00301', linkedQuotationStatus: 'Pending' }),
    job({
      id: 'j3',
      jobCardReference: 'WJC-2026-00010',
      sourceType: 'Walk-in',
      jobFinalStatus: 'Repair Completed',
      linkedQuotationId: null,
      linkedQuotationReference: null,
      linkedQuotationStatus: null,
      collectionDays: 3,
    }),
  ];
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (p === '/api/job-cards') return json({ jobCards: jobs, total: jobs.length });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.locator('#jobCardsNav').click();
  await expect(page.locator('.jq-chip.glow')).toHaveText('Quotation approved');
  await expect(page.getByText('Waiting for PO approval')).toBeVisible();
  await expect(page.locator('#jobCardsBody').getByText('Waiting for collection')).toBeVisible();
  expect(errors).toEqual([]);
});
