import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// A small, fixed price list so the expected totals can be worked out by hand.
const pricing = {
  techCount: 2,
  hoursDay: 8,
  techRate: 40,
  costPerKm: 1.5,
  regions: [{ name: 'Dubai', km: 20, roundTripCost: 60, active: true }],
  appliances: [
    {
      name: 'Built-in Hob (30 cm)',
      rates: { Base: 100, '50+': 90, '150+': 80, '300+': 70, '500+': 60 },
      avgMin: 30,
      active: true,
    },
  ],
  smallJob: { callOutFee: 50, minimumCharge: 250 },
  addons: {
    'Project Management Fee': { rate: 0.05, hours: 0, note: '' },
    'Site Survey': { rate: 150, hours: 2, note: '' },
    'Testing & Commissioning': { rate: 25, hours: 0.25, note: '' },
    'Training (End User)': { rate: 750, hours: 3, note: '' },
  },
};

// Ask-AI chat: switched on per test, and every chat request is recorded.
let aiAvailable = false;
const chatCalls: { messages: { role: string; content: string }[]; quote: any }[] = [];

async function openCalculator(page: Page, saved: unknown[]) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me') {
      return json({
        user: {
          id: '1',
          name: 'Admin',
          email: 'admin@jackys.com',
          role: 'admin',
          permissions: ['*'],
        },
      });
    }
    if (url.pathname === '/api/pricing-config/thomson_pricing') return json({ payload: pricing });
    if (url.pathname === '/api/ai-settings/status') return json({ available: aiAvailable });
    if (url.pathname === '/api/thomson-chat') {
      chatCalls.push(request.postDataJSON());
      return json({ text: 'Your margin is 240.00.\n- Equipment: 300.00\n- Services: 240.00' });
    }
    if (url.pathname === '/api/thomson-sales' && request.method() === 'POST') {
      saved.push(request.postDataJSON());
      return json(
        { thomsonSale: { id: '9', thomsonSaleReference: 'TH-2026-00009', lineItems: [] } },
        201,
      );
    }
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('admin@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Quote Calculators', exact: true }).click();
  await page.locator('#thomsonCalcNav').click();
  await expect(page.locator('[data-tcc-add]')).toBeVisible();
}

test.describe('Thomson Quote Calculator', () => {
  test('a project quote keeps the workbook maths and shows a tier hint', async ({ page }) => {
    const saved: unknown[] = [];
    await openCalculator(page, saved);
    await expect(page.getByRole('tab', { name: 'New quote' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Issued quotes' })).toBeVisible();

    await page.locator('[data-tcc-qty]').fill('3');
    await expect(page.locator('[data-tq-tier-hint]')).toContainText('Add 47 more units');
    await page.locator('[data-tcc-add]').click();
    // 3 x 100 = 300 equipment. Services: PM 5% = 15, 1 visit = 150, testing 3 x 25 = 75 -> 240.
    await expect(page.locator('[data-tq-total]')).toContainText('540.00');
    await expect(page.locator('[data-tcc-table] tfoot')).toContainText('540.00');

    // Cost and margin are tucked away until asked for.
    await expect(page.locator('[data-tq-internal-body]')).toBeHidden();
    await page.locator('[data-tq-internal] summary').click();
    await expect(page.locator('[data-tq-internal-body]')).toBeVisible();
    // Tooltips explain transport charged to the customer versus our transport cost.
    await expect(page.locator('[data-tq-internal-body] .tooltip-bubble').first()).toContainText(
      'not a charge to the customer',
    );
    await expect(page.locator('.calc-quote-table .tooltip-bubble').first()).toContainText(
      'Transport charged to the customer',
    );

    // Leaving a service out lowers the price: no Site Survey -> 540 - 150 = 390.
    await page.locator('[data-tcc-addon-on="1"]').uncheck();
    await expect(page.locator('[data-tq-total]')).toContainText('390.00');
  });

  test('a line quantity can be changed and its unit rate overridden from a pop-up', async ({
    page,
  }) => {
    const saved: unknown[] = [];
    await openCalculator(page, saved);
    await page.locator('[data-tcc-qty]').fill('3');
    await page.locator('[data-tcc-add]').click();
    await expect(page.locator('[data-tq-total]')).toContainText('540.00');

    // 10 units: 1000 equipment + PM 5% 50 + visit 150 + testing 10 x 25 = 250 -> 1450.
    const qty = page.locator('[data-tcc-qty-edit="0"]');
    await qty.fill('10');
    await qty.press('Tab');
    await expect(page.locator('[data-tq-total]')).toContainText('1450.00');

    // The unit rate opens a pop-up; 20% off the 100.00 tier rate gives 80.00 per unit.
    await page.locator('[data-tcc-rate="0"]').click();
    const dialog = page.locator('dialog.tq-rate-dialog');
    await expect(dialog).toBeVisible();
    await dialog.locator('[data-rd-disc]').fill('20');
    await expect(dialog.locator('[data-rd-rate]')).toHaveValue('80.00');
    await dialog.locator('[data-rd-apply]').click();
    // 800 + PM 40 + 150 + 250 = 1240.
    await expect(page.locator('[data-tq-total]')).toContainText('1240.00');
    await expect(page.locator('[data-tq-lines]')).toContainText('Custom rate');

    await page.locator('[data-tcc-rate="0"]').click();
    await dialog.locator('[data-rd-reset]').click();
    await expect(page.locator('[data-tq-total]')).toContainText('1450.00');
  });

  test('a single-unit quote uses the base rate, a call-out charge and the minimum', async ({
    page,
  }) => {
    const saved: unknown[] = [];
    await openCalculator(page, saved);
    await page.getByRole('radio', { name: /Single unit/ }).click();
    // Project-only inputs and the services step are gone; the call-out step shows.
    await expect(page.locator('[data-tcc-visits]')).toBeHidden();
    await expect(page.locator('[data-tcc-addons]')).toBeHidden();
    await expect(page.locator('[data-tq-callout]')).toBeVisible();

    await page.locator('[data-ths-client]').fill('Test Customer');
    await page.locator('[data-tcc-add]').click();
    // 1 x 100 + 60 region transport + 50 call-out = 210, below the 250 minimum -> raised to 250.
    await expect(page.locator('[data-tq-total]')).toContainText('250.00');
    await expect(page.locator('[data-tq-note]')).toContainText('minimum charge');

    // Without the call-out the minimum still applies.
    await page.locator('[data-tq-callout]').uncheck();
    await expect(page.locator('[data-tq-total]')).toContainText('250.00');

    // 4 units: 400 + 60 transport + 50 call-out = 510, above the minimum.
    await page.locator('[data-tq-callout]').check();
    await page.locator('[data-tcc-clear]').click();
    await page.locator('[data-tcc-qty]').fill('4');
    await page.locator('[data-tcc-add]').click();
    await expect(page.locator('[data-tq-total]')).toContainText('510.00');

    await page.getByRole('button', { name: 'Save quotation' }).click();
    await expect(page.locator('[data-ths-message]')).toContainText('TH-2026-00009');
    const body = saved[0] as {
      clientName: string;
      transportSharePercent: number;
      totalPrice: number;
      lineItems: { quoteMode: string; unitRate: number }[];
    };
    expect(body.clientName).toBe('Test Customer');
    expect(body.totalPrice).toBe(510);
    expect(body.transportSharePercent).toBe(100);
    expect(body.lineItems[0]).toMatchObject({ quoteMode: 'single', unitRate: 100 });
  });

  test('switching type asks before clearing the items', async ({ page }) => {
    await openCalculator(page, []);
    await page.locator('[data-tcc-add]').click();
    let asked = false;
    page.once('dialog', (dialog) => {
      asked = true;
      void dialog.dismiss();
    });
    await page.getByRole('radio', { name: /Single unit/ }).click();
    expect(asked).toBe(true);
    await expect(page.locator('[data-tq-facts]')).toContainText('Project');
  });

  test('the total updates live with the item being chosen and a reminder appears after 10 seconds', async ({
    page,
  }) => {
    await page.clock.install();
    await openCalculator(page, []);
    // Nothing added yet: the summary already previews the current selection.
    // 1 x 100 + services (5 + 150 + 25) = 280; transport is not charged by default.
    await expect(page.locator('[data-tq-total]')).toContainText('280.00');
    await expect(page.locator('[data-tq-preview]')).toBeVisible();
    await page.locator('[data-tcc-qty]').fill('3');
    await expect(page.locator('[data-tq-total]')).toContainText('540.00');
    // Transport is its own line (not charged in project mode by default).
    await expect(page.locator('[data-tq-transport]')).toContainText('Not charged');
    await page.locator('[data-tcc-transport-share]').fill('100');
    await expect(page.locator('[data-tq-transport]')).toContainText('120.00'); // 2 trips x 60

    // No reminder yet, then one after 10 seconds without adding.
    await expect(page.locator('.tq-toast')).toHaveCount(0);
    await page.clock.fastForward(10500);
    await expect(page.locator('.tq-toast')).toContainText('Not added to your quote yet');

    // Add from the toast: it closes and the preview badge goes away.
    await page.locator('[data-tq-toast-add]').click();
    await expect(page.locator('[data-tq-preview]')).toBeHidden();
    await expect(page.locator('[data-tq-facts]')).toContainText('Lines added');
    await page.clock.fastForward(11000);
    await expect(page.locator('.tq-toast')).toHaveCount(0);
  });

  test('the Project timeline tab projects working days, phases and Smart advice', async ({
    page,
  }) => {
    await openCalculator(page, []);
    // 100 ovens x 30 min = 50 h; 2 technicians x 8 h = 16 h a day -> 4 days.
    await page.locator('[data-tcc-qty]').fill('100');
    await page.locator('[data-tcc-visits]').fill('0');
    await page.locator('[data-tcc-add]').click();
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('4');
    await expect(page.locator('[data-tl-badge]')).toContainText('4 days');
    await expect(page.locator('.tl-advice.is-ok')).toContainText('On track');

    // Phase to phase: three phases (34 / 33 / 33 ovens) round up separately: 2 + 2 + 2.
    await page.locator('[data-tl-mode="phased"]').click();
    await page.locator('[data-tl-add]').click();
    await page.locator('[data-tl-add]').click();
    await page.locator('[data-tl-even]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('6');
    // Two waits of the 3-day default between three phases -> 12 days start to finish.
    await expect(page.locator('.tl-live-sub')).toContainText('waiting between phases 6');
    await expect(page.locator('.tl-live-sub')).toContainText('12');
    // Entering readiness for phase 2 overrides the default.
    await page.locator('[data-tl-gap="1"]').fill('0');
    await page.locator('[data-tl-gap="1"]').press('Tab');
    await expect(page.locator('.tl-live-sub')).toContainText('waiting between phases 3');
    await page.locator('[data-tl-mode="continuous"]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('4');

    // 400 ovens = 200 h -> 13 days, above the 10-day guide: advice offers more technicians.
    await page.locator('[data-tq-s3tab="services"]').click();
    await page.locator('[data-tcc-clear]').click();
    await page.locator('[data-tcc-qty]').fill('400');
    await page.locator('[data-tcc-visits]').fill('0');
    await page.locator('[data-tcc-add]').click();
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('13');
    await expect(page.locator('.tl-advice')).toContainText('Deploy 3 technicians');
    await page.locator('[data-tl-apply="techs:3"]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('9');
    await expect(page.locator('[data-tl-techs]')).toHaveValue('3');
  });

  test('a saved project quote carries its phase schedule', async ({ page }) => {
    const saved: unknown[] = [];
    await openCalculator(page, saved);
    await page.locator('[data-tcc-qty]').fill('100');
    await page.locator('[data-tcc-visits]').fill('0');
    await page.locator('[data-tcc-add]').click();
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await page.locator('[data-tl-mode="phased"]').click();
    await page.locator('[data-tl-add]').click();
    await page.locator('[data-tl-add]').click();
    await page.locator('[data-tl-even]').click();
    await page.locator('[data-tl-gap="1"]').fill('2');
    await page.locator('[data-tl-gap="1"]').press('Tab');
    await page.locator('[data-tl-start]').fill('2026-12-01');
    await page.locator('[data-tl-start]').press('Tab');
    await page.getByRole('button', { name: 'Save quotation' }).click();
    await expect(page.locator('[data-ths-message]')).toContainText('TH-2026-00009');
    const body = saved[0] as { schedule: Record<string, unknown> & { phases: unknown[] } };
    expect(body.schedule).toMatchObject({
      workMode: 'phased',
      technicians: 2,
      workingDays: 6,
      waitingDays: 5,
      totalDays: 11,
    });
    expect(body.schedule.phases).toHaveLength(3);
    expect(body.schedule.phases[1]).toMatchObject({ waitBeforeDays: 2, readiness: 'confirmed' });
    expect(body.schedule.phases[2]).toMatchObject({ waitBeforeDays: 3, readiness: 'assumed' });
    // The quote resets for the next customer, including the timeline.
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await expect(page.locator('[data-tq-timeline]')).toContainText('Add items in step 2');
  });

  test('transport follows the project days, not each line rounded up separately', async ({
    page,
  }) => {
    await openCalculator(page, []);
    await page.locator('[data-tcc-visits]').fill('0');
    await page.locator('[data-tcc-qty]').fill('40');
    await page.locator('[data-tcc-add]').click();
    await page.locator('[data-tcc-add]').click();
    await page.locator('[data-tcc-transport-share]').fill('100');
    // 2 x 40 ovens x 30 min = 40 h; 16 h a day -> 3 project days (2 + 2 = 4 if each line rounded up alone).
    // Equipment 8000 + PM 5% 400 + testing 80 x 25 = 2000 + transport 3 x 60 = 180.
    await expect(page.locator('[data-tq-total]')).toContainText('10580.00');
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await expect(page.locator('.tl-live-num strong')).toHaveText('3');
  });
  test('the Quote total panel never overlaps the steps and stays below the header while scrolling', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1383, height: 800 });
    await openCalculator(page, []);
    for (const qty of ['1079', '319', '40']) {
      await page.locator('[data-tcc-qty]').fill(qty);
      await page.locator('[data-tcc-add]').click();
    }
    await page.locator('[data-tq-s3tab="timeline"]').click();
    await page.locator('[data-tl-mode="phased"]').click();
    await page.locator('[data-tl-add]').click();
    await page.locator('[data-tl-add]').click();
    const steps = (await page.locator('.tq-steps').boundingBox())!;
    const summary = page.locator('.tq-summary');
    expect((await summary.boundingBox())!.x).toBeGreaterThanOrEqual(steps.x + steps.width);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(300);
    const nav = (await page.locator('.nav').first().boundingBox())!;
    const after = (await summary.boundingBox())!;
    expect(after.y).toBeGreaterThanOrEqual(nav.y + nav.height);
    await expect(page.locator('[data-tq-total]')).toBeInViewport();
  });

  test('the printed quotation folds transport into Services, adds VAT, services and terms', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as any).__printed = '';
      window.open = () =>
        ({
          document: {
            open() {},
            write(html: string) {
              (window as any).__printed += html;
            },
            close() {},
          },
          focus() {},
          print() {},
          addEventListener() {},
        }) as any;
    });
    await openCalculator(page, []);
    const saved = {
      id: '1',
      thomsonSaleReference: 'TH-2026-00004',
      saleDate: '2026-11-23',
      createdAt: '2026-11-23T08:00:00Z',
      clientName: 'Thomson Gulf',
      siteLocation: 'Dubai',
      status: 'Quote',
      transportSharePercent: '50',
      totalPrice: 63607,
      totalCost: 50000,
      margin: 13607,
      lineItems: [
        {
          region: 'Dubai',
          applianceName: 'Built-in Cooker Hood 90cm',
          qty: 319,
          unitRate: 50,
          applianceSubtotal: 15950,
          addonRevenue: 150,
          transportCost: 440,
          totalPrice: 16320,
        },
        {
          region: 'Dubai',
          applianceName: 'Built-in Cooker Hood 60cm',
          qty: 1079,
          unitRate: 43,
          applianceSubtotal: 46397,
          addonRevenue: 150,
          transportCost: 1480,
          totalPrice: 47287,
        },
      ],
      schedule: {
        workMode: 'phased',
        technicians: 2,
        workingDays: 32,
        waitingDays: 20,
        totalDays: 52,
        extraVisitAmount: 30,
        phases: [
          { name: 'Phase 1', items: '1 x A', days: 10, waitBeforeDays: 0, readiness: 'assumed' },
        ],
      },
      editorState: {
        mode: 'project',
        workMode: 'phased',
        technicians: 2,
        overtimeHours: 0,
        lines: [
          { region: 'Dubai', applianceName: 'A', qty: 319, siteVisits: 1, trainingSessions: 0 },
          { region: 'Dubai', applianceName: 'B', qty: 1079, siteVisits: 1, trainingSessions: 0 },
        ],
        phases: [],
        addons: [
          { name: 'Project Management Fee', rate: 0.05, hours: 0, on: false },
          { name: 'Site Survey', rate: 150, hours: 1, on: true },
          { name: 'Testing & Commissioning', rate: 25, hours: 0.25, on: false },
          { name: 'Training (End User)', rate: 750, hours: 2, on: false },
        ],
      },
    };
    await page.route('**/api/thomson-sales**', async (route) => {
      const url = new URL(route.request().url());
      const body = url.pathname.endsWith('/1')
        ? { thomsonSale: saved }
        : {
            thomsonSales: [saved],
            pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    });
    await page.getByRole('tab', { name: 'Issued quotes' }).click();
    // Portal users see how many site visits the quote includes; it is never printed.
    await expect(page.locator('.ac-visits').first()).toHaveText('2 site visits');
    await page.locator('[data-tcc-reprint]').first().click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__printed.length))
      .toBeGreaterThan(100);
    const html = await page.evaluate(() => (window as any).__printed as string);
    expect(html).not.toMatch(/Transport charged|Customer transport share|Add-on revenue/);
    expect(html).not.toMatch(/\b2 visits\b|site visits<\/small>/);
    expect(html).toMatch(/Site Survey<\/strong><\/td><td><strong>Included<\/strong><\/td>/);
    expect(html).toContain('<th class="num">Services</th>');
    expect(html).toContain('Total project price, excluding VAT');
    expect(html).toContain('3,180.35');
    expect(html).toContain('66,787.35');
    expect(html).toContain('Services in this quotation');
    expect(html).toContain('Phase by phase');
    expect(html).toContain('AED 30.00 per visit');
    expect(html).toContain('Terms and conditions');
    expect(html).toContain('at least 14 days');
    expect(html).not.toMatch(/waiting time on site/i);
  });

  test('Issued quotes show status, schedule and outcome actions', async ({ page }) => {
    await openCalculator(page, []);
    const changes: { url: string; body: unknown }[] = [];
    const sale = (over: Record<string, unknown>) => ({
      id: '1',
      thomsonSaleReference: 'TH-2026-00001',
      createdAt: '2026-11-02T08:00:00Z',
      clientName: 'Acme Towers',
      siteLocation: 'Business Bay',
      status: 'Quote',
      soldDate: null,
      lostReason: null,
      totalPrice: '12000',
      totalCost: '9000',
      margin: '3000',
      lineItems: [
        {
          region: 'Dubai',
          applianceName: 'Built-in Oven',
          qty: 100,
          unitRate: 100,
          totalPrice: 12000,
        },
      ],
      schedule: {
        workMode: 'phased',
        technicians: 2,
        workingDays: 6,
        waitingDays: 6,
        totalDays: 12,
        phases: [
          {
            name: 'Block A',
            items: '50 × Built-in Oven',
            days: 3,
            waitBeforeDays: 0,
            readiness: 'confirmed',
          },
          {
            name: 'Block B',
            items: '50 × Built-in Oven',
            days: 3,
            waitBeforeDays: 3,
            readiness: 'assumed',
          },
        ],
      },
      ...over,
    });
    await page.route('**/api/thomson-sales**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'PATCH') {
        changes.push({ url: url.pathname, body: request.postDataJSON() });
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ thomsonSale: sale({ status: 'Sold' }) }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          thomsonSales: [
            sale({}),
            sale({
              id: '2',
              thomsonSaleReference: 'TH-2026-00002',
              status: 'Lost',
              lostReason: 'Price',
              schedule: null,
            }),
          ],
          pagination: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
        }),
      });
    });
    await page.getByRole('tab', { name: 'Issued quotes' }).click();
    const row = page.locator('.amc-issued-table tbody tr').first();
    await expect(row).toContainText('TH-2026-00001');
    await expect(row).toContainText('Acme Towers');
    await expect(row).toContainText('6 working days');
    await expect(row).toContainText('25.0%');
    await expect(page.locator('.amc-issued-table')).toContainText('Price');
    // Lines and schedule open on demand and list the phases.
    await page.locator('.tq-issued-details summary').first().click();
    await expect(page.locator('.tq-issued-details').first()).toContainText('Block B');
    await expect(page.locator('.tq-issued-details').first()).toContainText('(assumed)');
    // Marking a quote Sold sends the date.
    await page.locator('[data-tcc-status="Sold"]').first().click();
    await expect.poll(() => changes.length).toBe(1);
    expect(changes[0].url).toBe('/api/thomson-sales/1/status');
    expect(changes[0].body).toMatchObject({ status: 'Sold' });
    expect((changes[0].body as { soldDate: string }).soldDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('an issued quote can be edited and saved as a new revision, with its history', async ({
    page,
  }) => {
    await openCalculator(page, []);
    const puts: { url: string; body: Record<string, unknown> }[] = [];
    const sale = {
      id: '1',
      thomsonSaleReference: 'TH-2026-00001',
      createdAt: '2026-11-02T08:00:00Z',
      updatedAt: '2026-11-02T08:00:00Z',
      clientName: 'Acme Towers',
      contactNumber: '0501234567',
      siteLocation: 'Business Bay',
      status: 'Quote',
      revision: 1,
      revisionNote: null,
      transportSharePercent: '0',
      soldDate: null,
      lostReason: null,
      totalPrice: '540',
      totalCost: '300',
      margin: '240',
      schedule: null,
      editorState: {
        mode: 'project',
        workMode: 'continuous',
        technicians: 2,
        overtimeHours: 0,
        lines: [
          {
            region: 'Dubai',
            applianceName: 'Built-in Hob (30 cm)',
            qty: 3,
            siteVisits: 1,
            trainingSessions: 0,
          },
        ],
        phases: [],
        addons: [
          { name: 'Project Management Fee', rate: 0.05, hours: 0, on: true },
          { name: 'Site Survey', rate: 150, hours: 2, on: true },
          { name: 'Testing & Commissioning', rate: 25, hours: 0.25, on: true },
          { name: 'Training (End User)', rate: 750, hours: 3, on: true },
        ],
      },
      lineItems: [
        {
          region: 'Dubai',
          applianceName: 'Built-in Hob (30 cm)',
          qty: 3,
          unitRate: 100,
          totalPrice: 540,
        },
      ],
    };
    await page.route('**/api/thomson-sales**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const json = (body: unknown) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (request.method() === 'PUT') {
        puts.push({ url: url.pathname, body: request.postDataJSON() });
        return json({ thomsonSale: { ...sale, revision: 2, revisionNote: 'Fixed the contact' } });
      }
      if (url.pathname === '/api/thomson-sales/1/revisions') {
        return json({
          revisions: [
            {
              id: '5',
              revision: 1,
              revisionNote: null,
              savedAt: '2026-11-02T08:00:00Z',
              savedByName: 'Admin',
              snapshot: { totalPrice: 400, margin: 100, lineItems: sale.lineItems },
            },
          ],
        });
      }
      if (url.pathname === '/api/thomson-sales/1') return json({ thomsonSale: sale });
      return json({
        thomsonSales: [{ ...sale, revision: 2 }],
        pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      });
    });
    await page.getByRole('tab', { name: 'Issued quotes' }).click();
    await expect(page.locator('.amc-issued-table')).toContainText('Rev 2');

    // History lists the current and the earlier version.
    await page.locator('[data-tcc-history="1"]').click();
    const history = page.locator('[data-tcc-history-panel]');
    await expect(history).toContainText('Rev 1');
    await expect(history).toContainText('Current');
    await expect(history).toContainText('400.00');

    // Edit reloads the quote into the calculator.
    await page.locator('[data-tcc-edit="1"]').click();
    await expect(page.locator('[data-ths-editbar]')).toContainText('Editing TH-2026-00001 (Rev 1)');
    await expect(page.locator('[data-ths-client]')).toHaveValue('Acme Towers');
    await expect(page.locator('[data-tq-total]')).toContainText('540.00');
    await page.locator('[data-ths-location]').fill('Downtown');
    await page.locator('[data-ths-revision-note]').fill('Fixed the contact');
    await page.getByRole('button', { name: 'Save revision' }).click();
    await expect(page.locator('[data-ths-message]')).toContainText('Rev 2');
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toBe('/api/thomson-sales/1');
    expect(puts[0].body).toMatchObject({
      siteLocation: 'Downtown',
      revisionNote: 'Fixed the contact',
      totalPrice: 540,
    });
    expect((puts[0].body.editorState as { lines: unknown[] }).lines).toHaveLength(1);
    // The edit banner is gone and the quote resets.
    await expect(page.locator('[data-ths-editbar]')).toBeHidden();
    await expect(page.locator('[data-tq-total]')).not.toContainText('540.00');
  });

  test('Ask AI answers from the figures of the quote being prepared and of an issued quote', async ({
    page,
  }) => {
    aiAvailable = true;
    chatCalls.length = 0;
    await openCalculator(page, []);
    const launch = page.locator('[data-tq-chat-launch]');
    await expect(launch).toBeVisible();
    await page.locator('[data-tcc-qty]').fill('3');
    await page.locator('[data-tcc-add]').click();
    await launch.click();
    await expect(page.locator('[data-tq-chat]')).toBeVisible();
    await expect(page.locator('[data-tq-chat-subject]')).toContainText(
      'the quote you are preparing',
    );

    // A suggested question is sent with the quote's figures, never the client details.
    await page.getByRole('button', { name: 'Where does my margin come from?' }).click();
    await expect(page.locator('.tq-chat-msg.is-assistant li').first()).toContainText('Equipment');
    expect(chatCalls).toHaveLength(1);
    expect(chatCalls[0].messages).toHaveLength(1);
    expect(chatCalls[0].quote).toMatchObject({
      source: 'calculator',
      mode: 'project',
      totals: { price: 540 },
      lines: [{ appliance: 'Built-in Hob (30 cm)', qty: 3, totalPrice: 540 }],
    });
    expect(JSON.stringify(chatCalls[0].quote)).not.toMatch(/clientName|contactNumber/);

    // A follow-up keeps the conversation; Enter sends.
    await page.locator('[data-tq-chat-input]').fill('And if I drop the site survey?');
    await page.locator('[data-tq-chat-input]').press('Enter');
    await expect.poll(() => chatCalls.length).toBe(2);
    expect(chatCalls[1].messages).toHaveLength(3);
    await page.locator('[data-tq-chat-close]').click();
    await expect(page.locator('[data-tq-chat]')).toBeHidden();

    // From Issued quotes, "Ask AI" talks about that saved quote.
    const sale = {
      id: '1',
      thomsonSaleReference: 'TH-2026-00001',
      createdAt: '2026-11-02T08:00:00Z',
      updatedAt: '2026-11-02T08:00:00Z',
      clientName: 'Acme Towers',
      contactNumber: '0501234567',
      status: 'Sold',
      revision: 1,
      transportSharePercent: '0',
      totalPrice: '12000',
      totalCost: '9000',
      margin: '3000',
      schedule: null,
      lineItems: [
        {
          region: 'Dubai',
          applianceName: 'Built-in Oven',
          qty: 100,
          unitRate: 100,
          applianceSubtotal: 10000,
          addonRevenue: 2000,
          transportCost: 0,
          totalPrice: 12000,
          totalCost: 9000,
          margin: 3000,
        },
      ],
    };
    await page.route('**/api/thomson-sales**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          thomsonSales: [sale],
          pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
        }),
      }),
    );
    await page.getByRole('tab', { name: 'Issued quotes' }).click();
    await page.locator('[data-tcc-ask="1"]').click();
    await expect(page.locator('[data-tq-chat-subject]')).toContainText('TH-2026-00001 (Sold)');
    await page.getByRole('button', { name: 'Which line earns the least margin?' }).click();
    await expect.poll(() => chatCalls.length).toBe(3);
    expect(chatCalls[2].messages).toHaveLength(1);
    expect(chatCalls[2].quote).toMatchObject({
      source: 'issued',
      reference: 'TH-2026-00001',
      status: 'Sold',
      totals: { price: 12000, cost: 9000, margin: 3000, marginPct: 25 },
    });
    expect(JSON.stringify(chatCalls[2].quote)).not.toMatch(/Acme|0501234567/);
    aiAvailable = false;
  });

  test('the Ask AI button is hidden when the AI is not set up', async ({ page }) => {
    aiAvailable = false;
    await openCalculator(page, []);
    await expect(page.locator('[data-tq-chat-launch]')).toBeHidden();
  });
});
