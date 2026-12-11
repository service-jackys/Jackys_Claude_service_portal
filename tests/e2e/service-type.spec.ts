import { expect, test } from '@playwright/test';
test('model service types: bell, review page, job card type and automatic charge', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const p = url.pathname;
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (p === '/api/notifications')
      return json({
        count: 2,
        items: [
          {
            id: '1',
            kind: 'new',
            title: 'New model: SGC1020AIF',
            detail: 'MDA Standard · entered by Asha · JBC-2026-00126',
            at: '2026-12-11T08:00:00Z',
            link: 'service-types',
            level: 'attention',
          },
          {
            id: '2',
            kind: 'change',
            title: 'Type change: WM-7',
            detail: 'SDA → MDA Standard',
            at: '2026-12-11T07:00:00Z',
            link: 'service-types',
            level: 'attention',
          },
        ],
      });
    if (p === '/api/service-types/model') {
      const m = url.searchParams.get('modelNo');
      return json({
        model:
          m === 'KNOWN1'
            ? {
                serviceType: 'MDA Standard',
                status: 'verified',
                verifiedByName: 'Vysakh',
                verifiedAt: null,
              }
            : null,
      });
    }
    if (p === '/api/rate-card')
      return json({
        sections: [
          {
            key: 'warranty',
            label: 'Warranty Repairs',
            activities: [
              { name: 'SDA', rate: 50 },
              { name: 'MDA – Standard', rate: 100 },
            ],
          },
          {
            key: 'nonwarranty',
            label: 'Non-Warranty Repairs (Customer Paying)',
            activities: [
              { name: 'SDA', rate: 60 },
              { name: 'MDA – Standard', rate: 125 },
            ],
          },
        ],
        dandi: {},
      });
    if (p === '/api/service-type-reviews') {
      const v = url.searchParams.get('view');
      if (v === 'verified')
        return json({
          requests: [],
          models: [
            {
              modelNo: 'KNOWN1',
              brand: 'LG',
              mainGroup: 'MDA',
              groupName: 'Washers',
              subGroup: '',
              serviceType: 'MDA Standard',
              verifiedByName: 'Vysakh',
              verifiedAt: '2026-12-10T10:00:00Z',
            },
          ],
          openCount: 2,
          serviceTypes: [],
        });
      return json({
        requests: [
          {
            id: 'a',
            modelNo: 'SGC1020AIF',
            brand: 'SuperGeneral',
            groupName: 'Freezers',
            requestedType: 'MDA Standard',
            masterType: null,
            masterStatus: null,
            kind: 'new',
            requestedByName: 'Asha',
            jobReference: 'JBC-2026-00126',
            createdAt: '2026-12-11T08:00:00Z',
            reason: null,
          },
          {
            id: 'b',
            modelNo: 'WM-7',
            brand: 'LG',
            groupName: 'Washers',
            requestedType: 'MDA Standard',
            masterType: 'SDA',
            masterStatus: 'verified',
            kind: 'change',
            requestedByName: 'Raju',
            jobReference: 'JBC-2026-00130',
            createdAt: '2026-12-11T07:00:00Z',
            reason: 'Front load, not small',
          },
        ],
        models: [],
        openCount: 2,
        serviceTypes: ['SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'],
      });
    }
    if (p.includes('complaint')) return json({ complaints: [], total: 0, items: [] });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await expect(page.locator('#notifyBadge')).toHaveText('2');
  await page.locator('#notifyButton').click();
  await page.locator('.nb-item').first().click();
  await expect(page.locator('#serviceTypesWorkspace')).toBeVisible();
  await expect(page.locator('.st-table')).toBeVisible();
  await page.waitForTimeout(900);
  await page.locator('[data-st-view=verified]').click();
  await expect(page.getByText('KNOWN1')).toBeVisible();
  // job card create
  await page.evaluate(() => {
    const el = document.getElementById('jobCardCreatePanel')!;
    el.hidden = false;
    document.body.prepend(el);
    let n: HTMLElement | null = el;
    while (n) {
      n.hidden = false;
      n = n.parentElement;
    }
  });
  await page.locator('#jccModelNo').fill('KNOWN1');
  await page.locator('#jccModelNo').dispatchEvent('change');
  await expect(page.locator('#jccServiceType')).toHaveValue('MDA Standard');
  await expect(page.locator('#jccServiceTypeNote')).toContainText('verified by Vysakh');
  await page.locator('#jccWarrantyStatus').fill('Out Warranty');
  await page.locator('#jccWarrantyStatus').dispatchEvent('input');
  await expect(page.locator('#jccServiceCharge')).toHaveValue('125');
  await page.locator('#jccServiceType').selectOption('SDA');
  await expect(page.locator('.st-modal')).toBeVisible();
  await page.locator('#stModalReason').fill('Small unit');
  await page.locator('#stModalOk').click();
  await expect(page.locator('#jccServiceCharge')).toHaveValue('60');
  await page.locator('#jccServiceType').scrollIntoViewIfNeeded();
  await page.locator('#jccModelNo').fill('NEW9');
  await page.locator('#jccModelNo').dispatchEvent('change');
  await expect(page.locator('#jccServiceTypeNote')).toContainText('New model');
  expect(errors).toEqual([]);
});
