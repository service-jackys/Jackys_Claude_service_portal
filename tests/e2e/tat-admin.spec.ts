import { expect, test } from '@playwright/test';

test('Admin > Masters > TAT: targets, days not counted and Mark migrated jobs (Choose, Preview, Apply)', async ({
  page,
}) => {
  const applied: unknown[] = [];
  const saved: unknown[] = [];
  const settings = {
    appointmentGreen: 3,
    jobGreen: 3,
    jobAmber: 5,
    holdGreen: 5,
    backdateFlagDays: 3,
    daysOff: [0],
    holidays: [
      { name: 'UAE National Day', from: '2026-12-02', to: '2026-12-03' },
      { name: "New Year's Day", from: '2027-01-01', to: '2027-01-01' },
    ],
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@jackys.com', role: 'admin', permissions: ['*'] },
      });
    if (url.pathname === '/api/job-cards/tat/settings') {
      if (request.method() === 'PUT') {
        saved.push(request.postDataJSON());
        return json(request.postDataJSON());
      }
      return json(settings);
    }
    if (url.pathname === '/api/job-cards/tat/migrated/groups')
      return json({
        groups: [
          {
            finalisedOn: '2026-11-19',
            total: 34,
            unmarked: 34,
            oldCount: 34,
            oldUnmarked: 34,
            avgDays: 34.6,
            suggestion: 'all',
          },
          {
            finalisedOn: '2026-12-14',
            total: 16,
            unmarked: 16,
            oldCount: 8,
            oldUnmarked: 8,
            avgDays: 44.2,
            suggestion: 'older-than-30',
          },
        ],
      });
    if (url.pathname === '/api/job-cards/tat/migrated/preview')
      return json({
        count: 34,
        alreadyMarked: 0,
        sample: [
          {
            reference: 'JBC-2026-00012',
            customerType: 'B2C',
            finalisedOn: '2026-11-19',
            days: 41,
            migrated: false,
          },
          {
            reference: 'JBC-2026-00015',
            customerType: 'B2B',
            finalisedOn: '2026-11-19',
            days: 38,
            migrated: false,
          },
        ],
        before: { jobs: 124, avgDays: 25, onTimePercent: 28 },
        after: { jobs: 90, avgDays: 22.2, onTimePercent: 36 },
      });
    if (url.pathname === '/api/job-cards/tat/migrated/apply') {
      applied.push(request.postDataJSON());
      return json({ changed: 34 });
    }
    if (url.pathname === '/api/job-cards/tat/audit') return json({ flagDays: 3, entries: [] });
    if (url.pathname.startsWith('/api/stock'))
      return json({ items: [], brands: [], facets: { brands: [] } });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.locator('#mastersNav').dispatchEvent('click');
  await page.getByRole('tab', { name: 'TAT', exact: true }).click();

  await expect(page.locator('#tatJobAmber')).toHaveValue('5');
  await expect(page.locator('.tm-wd[aria-pressed="true"]')).toHaveText('Sun');
  await expect(page.locator('.tm-hc')).toHaveCount(2);
  await expect(page.locator('.tm-hc').first()).toContainText('02/12/2026 and 03/12/2026');
  await expect(page.getByText('NEW TOOL')).toBeVisible();

  await page.locator('#tatHoldGreen').fill('6');
  await page.locator('#tatSave').click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ holdGreen: 6, jobGreen: 3, jobAmber: 5, daysOff: [0] });

  // Choose: the clean-up day is ticked, the "Your decision" day is not.
  const groups = page.locator('.tm-grp input');
  await expect(groups.nth(0)).toBeChecked();
  await expect(groups.nth(1)).not.toBeChecked();
  await groups.nth(1).check();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('Preview: 34 jobs will be marked Migrated')).toBeVisible();
  await expect(page.locator('.tm-eff')).toContainText('25.0 d');
  await expect(page.locator('.tm-eff')).toContainText('22.2 d');
  await page
    .locator('.tm-right')
    .screenshot({ path: process.env.TAT_SHOT ?? 'test-results/tat-admin.png' });
  await page.getByRole('button', { name: 'Mark 34 as migrated' }).click();
  await expect.poll(() => applied.length).toBe(1);
  expect(applied[0]).toEqual({
    selections: [{ finalisedOn: '2026-11-19' }, { finalisedOn: '2026-12-14', olderThanDays: 30 }],
  });
  await expect(page.locator('#tatMigMsg')).toHaveText('34 jobs marked as migrated.');
});
