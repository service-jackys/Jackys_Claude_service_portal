import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const logicFixture = JSON.parse(
  readFileSync(new URL('./fixtures/revenue-logic.json', import.meta.url), 'utf8'),
);

// Modification #376: the small / large fridge cut-off is an admin setting on the Rate card.
const catsFor = (market: number) => ({
  categories: [
    { category: 'Freestanding Refrigerator', batchRate: 60, standardRate: market, minimumRate: 35 },
    { category: 'Default', batchRate: 60, standardRate: 60, minimumRate: 35 },
  ],
  discounts: [0, 0.05],
});
const cats = catsFor(100);
const rates = {
  jobRates: { CSIJW: 100, CSIJO: 119, CSIDO: 80, RWR: 60 },
  transport: { Dubai: 60, Sharjah: 90 },
  deliveryInstall: cats,
  install: cats,
};
const card = (enabled: boolean, portal: number) => ({
  batch: { id: '1', fileName: 'master.xlsm', uploadedAt: '2026-11-24T08:00:00.000Z' },
  workbook: rates,
  masters: rates,
  custom: null,
  active: false,
  mastersDiffer: false,
  workbookDiffersFromMasters: false,
  impact: null,
  discountLabels: { deliveryInstall: ['1 unit', '2-5 units'], install: ['1 unit', '2-5 units'] },
  fridgeLogic: {
    enabled,
    smallBase: 30,
    smallOver10: 20,
    smallMinimum: 20,
    optionB: true,
    plugAmount: 15,
    largeLitres: 500,
    installTierBasis: 'invoice',
    repriceOlder: false,
  },
  repriceEffect: {
    lines: 29,
    units: 52,
    change: -983,
    rows: [
      {
        month: 202607,
        category: 'Freestanding Cooker',
        lines: 5,
        units: 9,
        asBooked: 720,
        current: 571,
        change: -149,
      },
    ],
    detail: [
      {
        date: '2026-07-08',
        invoice: '16100012',
        customer: 'Emaar Properties',
        jobType: 'CSIDI',
        category: 'Freestanding Cooker',
        qty: 2,
        asBooked: 160,
        current: 120,
        change: -40,
        why: 'Cooker: AED 80 per unit as booked, AED 60 at current rates',
      },
    ],
    detailTruncated: false,
  },
  fridgeEffect: {
    lines: 3,
    units: 7,
    change: -120,
    detail: [
      {
        date: '2026-11-25',
        invoice: '16101900',
        customer: 'Test Customer',
        jobType: 'CSIDI',
        category: 'Freestanding Refrigerator',
        qty: 3,
        before: 300,
        after: 180,
        change: -120,
        why: 'Refrigerator: AED 100 per unit without the fridge rule, AED 60 with it',
      },
    ],
    detailTruncated: false,
  },
  tierEffect: { lines: 40, differing: 20, workbook: 8995, invoice: 8060.75, line: 8561.75 },
  figures: { workbook: 93617, portal },
});

async function openRateCard(
  page: import('@playwright/test').Page,
  largeLitres: number,
  saves: Record<string, unknown>[],
) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const withCut = (enabled: boolean) => {
      const c = card(enabled, 92335.75);
      return { ...c, fridgeLogic: { ...c.fridgeLogic, largeLitres } };
    };
    if (url.pathname === '/api/auth/login') return json({ token: 't' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          name: 'U',
          email: 'u@jackys.com',
          role: 'admin',
          permissions: [
            'revenue_dashboard.read',
            'revenue_dashboard.tab_logic',
            'revenue_dashboard.tab_rate_card',
            'revenue_dashboard.tab_scenario',
            'notes.read',
            'revenue_dashboard.rate_card_edit',
          ],
        },
      });
    if (url.pathname === '/api/revenue-dashboard/fridge-logic') {
      saves.push(route.request().postDataJSON());
      return json(withCut(true));
    }
    if (url.pathname === '/api/revenue-dashboard/logic') return json(logicFixture);
    if (url.pathname === '/api/revenue-dashboard/rate-card') return json(withCut(true));
    if (url.pathname === '/api/revenue-dashboard/rate-card/status') return json({ active: false });
    if (url.pathname === '/api/revenue-dashboard/summary')
      return json({
        batch: { fileName: 'master.xlsm', uploadedAt: '2026-11-24T08:00:00Z' },
        summary: {
          totals: { jobs: 5, qty: 7, revenue: 4321 },
          options: {
            years: [2026],
            months: [10],
            weeks: [],
            jobTypes: [],
            channels: [],
            costStatuses: [],
          },
          monthly: [],
        },
      });
    return json({}, 404);
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('u@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.evaluate(() => document.getElementById('revenueDashNav')?.click());
  await page.locator('.rd-subtab-btn', { hasText: 'Rate card' }).click();
  await page.getByRole('tab', { name: 'Fridge pricing' }).click();
}

test('Rate card shows the large fridge cut-off (500) and every label follows it', async ({
  page,
}) => {
  await openRateCard(page, 500, []);
  await expect(page.getByLabel('Large fridge cut-off (litres)')).toHaveValue('500');
  await expect(page.getByText('500 L and under, the only unit on the invoice')).toBeVisible();
  await expect(page.getByText('Over 500 L: only unit on the invoice market')).toBeVisible();
  await expect(page.getByText('400 L and under')).toHaveCount(0);
});

test('an admin changes the cut-off to 200: the warning shows and the save sends it', async ({
  page,
}) => {
  const saves: Record<string, unknown>[] = [];
  await openRateCard(page, 500, saves);
  const field = page.getByLabel('Large fridge cut-off (litres)');
  await expect(page.locator('[data-fl-warn]')).toBeHidden();
  await field.fill('200');
  await expect(page.locator('[data-fl-warn]')).toBeVisible();
  await expect(page.locator('[data-fl-warn]')).toContainText('Below 400 L');
  await page.getByRole('button', { name: 'Save & recalculate' }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ largeLitres: 200, smallBase: 30, plugAmount: 15 });
});

test('the cut-off is limited to 50 to 1500 litres before it is sent', async ({ page }) => {
  const saves: Record<string, unknown>[] = [];
  await openRateCard(page, 500, saves);
  await page.getByLabel('Large fridge cut-off (litres)').fill('9999');
  await page.getByRole('button', { name: 'Save & recalculate' }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ largeLitres: 1500 });
});
