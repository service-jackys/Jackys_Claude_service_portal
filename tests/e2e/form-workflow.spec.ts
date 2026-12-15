import { expect, test, type Page } from '@playwright/test';

type Layout = 'classic' | 'step-bar' | 'side-rail' | 'focus';

const deliveredCard = {
  id: '9',
  jobCardReference: 'JBC-2026-00009',
  jobCardDate: '2026-11-25',
  customerName: 'Jumeirah College',
  customerType: 'B2B',
  modelNo: 'VWD5FS',
  itemDescription: 'Washing machine',
  jobFinalStatus: 'Repair Completed',
  finalStatus: 'Delivered',
  status: 'Completed',
  parts: [],
};

async function openPortal(
  page: Page,
  layouts: Record<string, Layout>,
  put?: (b: unknown) => void,
  user: { role: string; permissions: string[] } = { role: 'admin', permissions: ['*'] },
) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (b: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const p = url.pathname;
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@j.com', ...user },
      });
    if (p.startsWith('/api/form-layouts/') && route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      put?.({ page: p.split('/').pop(), ...body });
      layouts[p.split('/').pop() as string] = body.layout;
    }
    if (p.startsWith('/api/form-layouts'))
      return json({
        layouts: Object.entries(layouts).map(([pageKey, layout]) => ({
          pageKey,
          layout,
          updatedAt: null,
          updatedByName: null,
        })),
      });
    if (p === '/api/di-jobs/options')
      return json({
        regions: ['Dubai'],
        salesmen: [{ name: 'Raneesh Jose', salesChannel: 'JDI' }],
        technicians: [],
        erpInvMandatory: false,
      });
    if (p === '/api/di-jobs/customers')
      return json({
        customers: [{ custCode: 'C100', branchName: 'Test School', salesman: 'RANEESH JOSE' }],
      });
    if (p === '/api/di-jobs/items')
      return json({
        items: [
          {
            itemCode: 'FR-100',
            itemDesc: 'Fridge 400L',
            brand: 'VENUS',
            mainGroup: 'MDA',
            groupName: 'FRIDGE',
            subGroup: null,
            installable: true,
            pricingCategory: 'Freestanding Refrigerator',
          },
        ],
      });
    if (p === '/api/di-jobs/price')
      return json({
        region: 'Dubai',
        ok: true,
        lines: [],
        totals: { CSIDI: 0, CSIDO: 0, CSIII: 0, total: 0 },
        issues: [],
      });
    if (p === '/api/job-cards')
      return json({
        jobCards: [deliveredCard],
        pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
      });
    if (p === '/api/job-cards/9') return json({ jobCard: deliveredCard });
    if (p === '/api/notifications') return json({ count: 0, items: [] });
    if (p === '/api/service-types/model') return json({ model: null });
    if (p === '/api/rate-card') return json({ sections: [], dandi: {} });
    if (p.includes('complaint')) return json({ complaints: [], total: 0, items: [] });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
}

async function showJobCardCreate(page: Page) {
  await page.evaluate(() => {
    const el = document.getElementById('jobCardCreatePanel')!;
    document.body.prepend(el);
    let n: HTMLElement | null = el;
    while (n) {
      n.hidden = false;
      n = n.parentElement;
    }
  });
}

test('side rail: steps turn green, Create is held until the required fields are filled', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { 'job-card': 'side-rail' });
  await showJobCardCreate(page);
  const wf = page.locator('#jobCardCreateFields .wf-side-rail');
  await expect(wf).toBeVisible();
  // only the first step shows
  await expect(page.locator('#jccCustomerName')).toBeVisible();
  await expect(page.locator('#jccComplaint')).toBeHidden();
  await expect(page.locator('#submitJobCardCreateButton')).toBeDisabled();
  await expect(wf.locator('.wf-miss')).toContainText('Still missing before you can save');
  await page.locator('#jccCustomerName').fill('Al Noor School');
  await page.locator('#jccCustomerType').selectOption('B2B');
  await expect(wf.locator('.wf-item').first().locator('.wf-item-state')).toHaveText('done');
  // jump from the missing list to the product step
  await wf.locator('.wf-jump', { hasText: 'Service type' }).click();
  await expect(page.locator('#jccServiceType')).toBeVisible();
  await page.locator('#jccItemDescription').fill('Washing machine');
  await page.locator('#jccServiceType').selectOption('SDA');
  await page.locator('#jobCardCreateFields').getByRole('button', { name: 'Next' }).click();
  await page.locator('#jobCardCreateFields').getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#jccComplaint')).toBeVisible();
  await page.locator('#jccComplaint').fill('Does not spin');
  await expect(wf.locator('.wf-miss')).toContainText('Everything required is filled');
  await expect(page.locator('#submitJobCardCreateButton')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('step bar: Save draft keeps the values and Restore brings them back', async ({ page }) => {
  await openPortal(page, { 'job-card': 'step-bar' });
  await showJobCardCreate(page);
  await expect(page.locator('#jobCardCreateFields .wf-bar')).toBeVisible();
  await page.locator('#jccCustomerName').fill('Draft Customer');
  await page.locator('#jobCardCreateFields').getByRole('button', { name: 'Save draft' }).click();
  await expect(page.locator('.wf-toast')).toContainText('Draft saved');
  await page.locator('#jccCustomerName').fill('');
  await page.locator('#jobCardCreateFields').getByRole('button', { name: 'Restore draft' }).click();
  await expect(page.locator('#jccCustomerName')).toHaveValue('Draft Customer');
});

test('focus: progress, live summary and a read-only review step', async ({ page }) => {
  await openPortal(page, { 'job-card': 'focus' });
  await showJobCardCreate(page);
  const wf = page.locator('#jobCardCreateFields .wf-focus');
  await expect(wf.locator('.wf-summary')).toContainText('JOB SUMMARY');
  await page.locator('#jccCustomerName').fill('Rima');
  await page.locator('#jccCustomerName').press('Enter');
  await expect(page.locator('#jccItemDescription')).toBeVisible();
  await wf.locator('.wf-dotbtn[data-go]').last().click();
  await expect(wf.locator('.wf-review')).toContainText('Rima');
  await expect(wf.locator('.wf-review')).toContainText('Missing');
});

test('quotation and inspection: steps gate the save button', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { quotation: 'step-bar', inspection: 'side-rail' });
  const show = (id: string) =>
    page.evaluate((i) => {
      const el = document.getElementById(i)!;
      document.body.prepend(el);
      let n: HTMLElement | null = el;
      while (n) {
        n.hidden = false;
        n = n.parentElement;
      }
    }, id);
  await show('quotationCreatePanel');
  const q = page.locator('#quotationCreateFields .wf-bar');
  await expect(q).toBeVisible();
  await expect(q.locator('.wf-stp')).toHaveCount(4);
  await expect(page.locator('#submitQuotationCreateButton')).toBeDisabled();
  await page.locator('#qtcErpStatus').selectOption('Pending invoice');
  await page.locator('#qtcCustomerType').selectOption('B2C');
  await expect(page.locator('#submitQuotationCreateButton')).toBeEnabled();
  await show('inspectionCreatePanel');
  await expect(page.locator('#inspectionCreateFields .wf-side-rail')).toBeVisible();
  await expect(page.locator('#submitInspectionCreateButton')).toBeDisabled();
  await page.locator('#iqcCustomerType').selectOption('B2C');
  await expect(page.locator('#submitInspectionCreateButton')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('walk-in focus and new request step bar: gated Save', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { 'walk-in': 'focus', 'new-request': 'step-bar' });
  await page.evaluate(() => {
    const el = document.getElementById('newComplaintForm')!;
    document.body.prepend(el);
    let n: HTMLElement | null = el;
    while (n) {
      n.hidden = false;
      n = n.parentElement;
    }
  });
  await expect(page.locator('#newComplaintForm .wf-bar')).toBeVisible();
  await expect(page.locator('#submitNewComplaintButton')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Delivery + Installation New job: Complete is held until the steps are green', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { 'di-job': 'step-bar' });
  await page.locator('#deliveryInstallNav').click();
  await expect(page.locator('#diForm .wf-bar')).toBeVisible();
  await expect(page.locator('#diForm .wf-stp')).toHaveCount(4);
  const complete = page.locator('[data-di-complete]');
  await expect(complete).toBeDisabled();
  // Save draft of the page itself stays usable
  await expect(page.locator('[data-di-save]')).toBeEnabled();
  await page.locator('#diDeliveryNote').fill('DN-1');
  await page.locator('#diDeliveryNote').dispatchEvent('change');
  await page.locator('#diForm .wf-stp').nth(1).click();
  await page.locator('#diCustLookup').fill('Test');
  await page.locator('#diCustResults button').first().click();
  await page.locator('#diForm .wf-stp').nth(2).click();
  await page.locator('#diItemSearch').fill('fri');
  await page.locator('#diItemResults button').first().click();
  await expect(complete).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Delivered job opens as the same steps, read-only, for someone who cannot edit', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { 'job-card': 'step-bar' }, undefined, {
    role: 'staff',
    permissions: ['service_job_card.read'],
  });
  await page.locator('#jobCardsNav').dispatchEvent('click');
  await page.locator('#jobCardsBody [data-job-card-id="9"]').click();
  // The Job card tab itself opens as steps; there is no Edit tab for this user.
  await expect(page.locator('#jobCardViewTabs [data-jc-view="edit"]')).toBeHidden();
  await expect(page.locator('#jobCardContentFields .wf-bar')).toBeVisible();
  await expect(page.locator('#jobCardContentFields .wf-stp')).toHaveCount(7);
  await expect(page.locator('#jcmCustomerName, #jceCustomerName').first()).toBeDisabled();
  await expect(page.locator('#saveJobCardContentButton')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Job card tab can use a step layout, chosen by Admin', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openPortal(page, { 'job-card': 'side-rail', 'job-card-view': 'step-bar' } as never);
  await page.locator('#jobCardsNav').dispatchEvent('click');
  await page.locator('#jobCardsBody [data-job-card-id="9"]').click();
  await expect(page.locator('#jobCardContentFields .wf-bar')).toBeVisible();
  await expect(page.locator('#jobCardDetailGrid')).toBeHidden();
  await expect(page.locator('#jceCustomerName')).toBeDisabled();
  // the Edit tab keeps the job card layout and is editable
  await page.locator('#jobCardViewTabs [data-jc-view="edit"]').click();
  await expect(page.locator('#jobCardContentFields .wf-side-rail')).toBeVisible();
  await expect(page.locator('#jceCustomerName')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('tooltips are never clipped inside a step', async ({ page }) => {
  await openPortal(page, { 'job-card': 'side-rail', 'new-request': 'focus', 'walk-in': 'focus' });
  await page.locator('#walkInNav').click();
  await page.locator('#walkInForm .wf').waitFor();
  const clipped = await page.evaluate(() => {
    const bad: string[] = [];
    document
      .querySelectorAll('#walkInForm .wf .tooltip, #newComplaintForm .wf .tooltip')
      .forEach((t) => {
        let n = t.parentElement;
        while (n && !n.classList.contains('wf-root')) {
          const cs = getComputedStyle(n);
          if (n.classList.contains('wf') || n.id === 'walkInForm') break;
          if (cs.overflow !== 'visible') bad.push(n.className);
          n = n.parentElement;
        }
      });
    return bad;
  });
  expect(clipped).toEqual([]);
});

test('classic leaves the long page alone', async ({ page }) => {
  await openPortal(page, { 'job-card': 'classic' });
  await showJobCardCreate(page);
  await expect(page.locator('#jobCardCreateFields .wf')).toHaveCount(0);
  await expect(page.locator('#jccComplaint')).toBeVisible();
  await expect(page.locator('#submitJobCardCreateButton')).toBeEnabled();
});

test('Admin Form layouts: preview next to each option and the switch is confirmed', async ({
  page,
}) => {
  const sent: unknown[] = [];
  await openPortal(
    page,
    {
      'job-card': 'classic',
      'walk-in': 'classic',
      'new-request': 'classic',
      quotation: 'classic',
      inspection: 'classic',
      'di-job': 'classic',
    },
    (b) => sent.push(b),
  );
  if ((await page.locator('#navGroup-admin').getAttribute('aria-expanded')) !== 'true')
    await page.locator('#navGroup-admin').click();
  await page.locator('#formLayoutsNav').click();
  await expect(page.locator('#formLayoutsWorkspace')).toBeVisible();
  const row = page.locator('.fl-row[data-page="job-card"]');
  await expect(row.locator('.fl-opt')).toHaveCount(4);
  await expect(row.locator('.fl-opt .fl-th')).toHaveCount(4);
  await row.locator('.fl-opt[data-kind="side-rail"]').click();
  await expect(page.locator('#flModalTitle')).toContainText('Service job card to B');
  await page.locator('#flModalCancel').click();
  expect(sent).toEqual([]);
  await row.locator('.fl-opt[data-kind="side-rail"]').click();
  await page.locator('#flModalOk').click();
  await expect(row.locator('.fl-opt.is-on')).toContainText('B');
  expect(sent).toEqual([{ page: 'job-card', layout: 'side-rail' }]);
});

test('a wide item table in a step never widens the page (narrow window)', async ({ page }) => {
  await openPortal(page, { 'di-job': 'side-rail' });
  await page.route('**/api/di-jobs/items*', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            itemCode: 'VCF550',
            itemDesc:
              'VENUS 550L CHEST FREEZER, HEAVY-DUTY COMPRESSOR, GLOSSY SILVER FINISH, R600A REFRIGERANT, LOCKABLE',
            brand: 'VENUS',
            mainGroup: 'MDA',
            groupName: 'FREEZER',
            subGroup: null,
            capacityLitres: 550,
            installable: true,
            pricingCategory: 'Freestanding Refrigerator',
          },
        ],
      }),
    }),
  );
  await page.locator('#deliveryInstallNav').click();
  await page.setViewportSize({ width: 1150, height: 800 });
  await page.locator('#diForm .wf').waitFor();
  await page.locator('#diDeliveryNote').fill('DN-1');
  await page.locator('#diDeliveryNote').dispatchEvent('change');
  await page.locator('#diForm .wf-item').nth(1).click();
  await page.locator('#diCustLookup').fill('Test');
  await page.locator('#diCustResults button').first().click();
  await page.locator('#diForm .wf-item').nth(2).click();
  await page.locator('#diItemSearch').fill('vcf');
  await page.locator('#diItemResults button').first().click();
  await expect(page.locator('#diForm .di-lines')).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(1);
});
