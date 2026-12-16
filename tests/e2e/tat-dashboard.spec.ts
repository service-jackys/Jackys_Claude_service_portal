import { expect, test } from '@playwright/test';

// Dashboard Overview with TAT and On hold (mod #400), built to the Option 2 board.
test('Dashboard: six tiles, Turnaround by stage and the On hold follow-up list', async ({
  page,
}) => {
  const items = [
    'Washing machine, front load',
    'Cooking range, gas',
    'Refrigerator, double door',
    'Washer-dryer',
    'Cooker hood',
    'Oven',
    'Hob',
    'Dishwasher',
  ];
  const hold = (n: number, over: boolean) => ({
    id: String(100 + n),
    reference: `JBC-2026-00${300 + n}`,
    customerName: 'Customer',
    customerType: n % 2 ? 'B2B school' : 'B2C customer',
    item: items[n],
    waitingFor: n % 3 === 1 ? 'Spare pending' : 'Customer approval pending',
    since: '2026-12-08',
    holdDays: over ? 7 : 2,
    over,
    lastRemark: 'Quotation sent, waiting for PO',
  });
  const holdList = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => hold(n, n < 3));
  const board = {
    columns: [],
    technicians: [],
    thresholds: { target: 3, late: 5 },
    stats: { open: 18, late: 6, atRisk: 4, avgTatDays: 4.9, onTimePercent: 68, completed30: 87 },
    tat: {
      targets: { appointmentGreen: 3, jobGreen: 3, jobAmber: 5, holdGreen: 5 },
      late: 6,
      onHold: { count: 8, over: 3 },
      average: { days: 4.9, onTimePercent: 68, done: 87, migratedLeftOut: 34 },
      stages: {
        appointments: { total: 9, within: 7, over: 2 },
        jobs: { total: 24, green: 14, amber: 4, red: 6 },
        hold: { total: 8, green: 5, red: 3 },
      },
      holdList,
    },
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
    if (url.pathname === '/api/dashboard/summary') {
      const group = (extra = {}) => ({
        total: 0,
        thisMonth: 0,
        byStatus: {},
        byFinalStatus: {},
        ...extra,
      });
      return json({
        summary: {
          complaints: group(),
          appointments: group({ today: 4, total: 9 }),
          jobCards: group({ awaitingCreation: 3, total: 24 }),
          warrantyApprovals: group(),
          quotations: group(),
          inspections: group(),
          amcContracts: group(),
          vasSales: group(),
          rateCardSales: group(),
          thomsonSales: group(),
        },
      });
    }
    if (url.pathname === '/api/dashboard/board') return json({ board });
    if (url.pathname === '/api/job-cards/tat/settings')
      return json({
        daysOff: [0],
        holidays: [],
        backdateFlagDays: 3,
        appointmentGreen: 3,
        jobGreen: 3,
        jobAmber: 5,
        holdGreen: 5,
      });
    if (url.pathname.startsWith('/api/stock'))
      return json({ items: [], brands: [], facets: { brands: [] } });
    return json({});
  });
  await page.setViewportSize({ width: Number(process.env.TAT_W ?? 1280), height: 1100 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.locator('#dashboardNav').dispatchEvent('click');

  const tiles = page.locator('#dashHero .dash-kpi');
  await expect(tiles).toHaveCount(6);
  await expect(tiles.nth(3)).toContainText('Over 5 working days in WIP');
  await expect(tiles.nth(4)).toContainText('On hold');
  await expect(tiles.nth(4)).toContainText('NEW');
  await expect(tiles.nth(4)).toContainText('Clock paused. 3 over 5 days');
  await expect(tiles.nth(5)).toContainText(
    '68% on time, last 30 days (87 done). 34 migrated left out',
  );

  const rows = page.locator('#dashPipeline .dt-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('7 within 3 d · 2 over 3 d');
  await expect(rows.nth(1)).toContainText('14 up to 3 d · 4 at 4–5 d · 6 over 5 d');
  await expect(rows.nth(2)).toContainText('5 up to 5 d · 3 over 5 d');

  await expect(page.locator('#dashHold .dt-table tbody tr')).toHaveCount(5);
  await expect(page.locator('#dashHold .dt-foot')).toContainText('Showing 5 of 8');
  await expect(page.locator('#dashHold .dt-filter')).toHaveCount(3);
  await page.screenshot({
    path: process.env.TAT_SHOT ?? 'test-results/tat-dashboard.png',
    fullPage: true,
  });

  await page.locator('#dashHold [data-hold-filter="Spare pending"]').click();
  await expect(page.locator('#dashHold .dt-table tbody tr')).toHaveCount(3);
  await page.locator('#dashHold [data-hold-filter=""]').click();
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.locator('#dashHold .dt-table tbody tr')).toHaveCount(8);
});
