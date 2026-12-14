import { expect, test } from '@playwright/test';

test('the Service job cards list sorts by clicking a column heading', async ({ page }) => {
  const names = ['Charlie', 'Alice', 'Bob'];
  const jobs = names.map((n, i) => ({
    id: 'j' + i,
    jobCardReference: 'JBC-2026-0000' + i,
    appointmentReference: 'APT-1',
    appointmentId: 'a',
    customerName: n,
    customerType: 'B2B',
    jobFinalStatus: 'WIP',
    status: 'open',
    sourceType: 'Scheduler',
  }));
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (p === '/api/job-cards') return json({ jobCards: jobs, total: 3 });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#jobCardsNav').click();
  const heading = page.locator('.job-card-table th.sort-th', { hasText: 'Customer' }).first();
  await expect(heading).toBeVisible();
  await heading.click();
  const first = page.locator('.job-card-table tbody tr').first().locator('td').nth(3);
  await expect(first).toContainText('Alice');
  await heading.click();
  await expect(first).toContainText('Charlie');
});
