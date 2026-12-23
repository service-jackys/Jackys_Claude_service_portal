import { expect, test } from '@playwright/test';
const jc = {
  id: '701',
  jobCardReference: 'JBC-2026-00401',
  appointmentReference: 'APT-2026-00001',
  customerName: 'GEMS WESTMINSTER',
  contactNumber: '0500000000',
  customerType: 'B2B',
  modelNo: 'VG352CS',
  itemDescription: 'Chiller',
  brand: 'VENUS',
  faultDescription: 'Not cooling',
  status: 'Open',
  jobFinalStatus: 'Customer approval pending',
  warrantyStatus: 'Out Warranty',
  linkedQuotationId: '9',
  linkedQuotationReference: 'QO-2026-00099',
  linkedQuotationStatus: 'Pending',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-22T08:00:00.000Z',
};
test('a job card with a quotation shows the view-only 8th page with Open quotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Vysakh Raju', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (p === '/api/job-cards')
      return json({
        jobCards: [jc],
        pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
      });
    if (p === '/api/job-cards/701') return json({ jobCard: jc, history: [] });
    if (p === '/api/quotations/9')
      return json({
        quotation: {
          id: '9',
          quotationReference: 'QO-2026-00099',
          quotationStatus: 'Pending',
          erpStatus: 'Pending invoice',
          grandTotal: '299.25',
          customerName: 'GEMS WESTMINSTER',
          products: [{ unitKey: 'j701', partNo: 'VG352CS', description: 'Chiller' }],
          parts: [],
        },
      });
    if (p === '/api/quotation-links/state')
      return json({
        state: {
          '9': {
            jobs: [
              {
                jobCardId: '701',
                jobCardReference: 'JBC-2026-00401',
                jobFinalStatus: 'Customer approval pending',
                linkKind: 'new',
                linkedBy: 'Siva',
                linkedAt: '2026-12-23T08:00:00Z',
              },
            ],
            noJob: false,
          },
        },
      });
    if (p === '/api/job-cards/701/attachments') return json({ attachments: [] });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#jobCardsNav').click();
  await page.getByRole('button', { name: 'JBC-2026-00401' }).first().click();
  await page.waitForTimeout(1500);
  const view = page.locator('#jceQuotationView');
  await expect(view).toContainText('QO-2026-00099');
  await expect(view).toContainText('No prices have been entered for this job yet');
  await expect(view.getByRole('button', { name: 'Open quotation' })).toBeVisible();
  // The page is styled (not plain text): the quotation chips use the portal look.
  await expect(view.locator('.ql-kvs')).toHaveCSS('display', 'grid');
});
test('page 8 shows only this job own prices, its total, and the whole quotation total, with the jobs highlighted', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/auth/login') return json({ token: 't' });
    if (p === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Vysakh Raju', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (p === '/api/job-cards')
      return json({
        jobCards: [jc],
        pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
      });
    if (p === '/api/job-cards/701') return json({ jobCard: jc, history: [] });
    if (p === '/api/quotations/9')
      return json({
        quotation: {
          id: '9',
          quotationReference: 'QO-2026-00099',
          quotationStatus: 'Pending',
          erpStatus: 'Pending invoice',
          grandTotal: '1522.50',
          customerName: 'GEMS WESTMINSTER',
          products: [
            { unitKey: 'j701', partNo: 'VG352CS', description: 'Chiller' },
            { unitKey: 'j702', partNo: 'WM100', description: 'Washer' },
          ],
          vatRate: 0.05,
          parts: [
            { unitKey: 'j701', type: 'Part', description: 'Compressor assembly', qty: 1, unitPrice: 850 },
            { unitKey: 'j701', type: 'Labour', description: 'Replacement and gas refill', qty: 1, unitPrice: 150 },
            { unitKey: 'j701', type: 'Transport', description: 'Visit charge', qty: 1, unitPrice: 50 },
            { unitKey: 'j702', type: 'Part', description: 'Drain pump OTHERJOB', qty: 1, unitPrice: 400 },
          ],
        },
      });
    if (p === '/api/quotation-links/state')
      return json({
        state: {
          '9': {
            jobs: [
              {
                jobCardId: '701',
                jobCardReference: 'JBC-2026-00401',
                jobFinalStatus: 'Customer approval pending',
                linkKind: 'new',
                linkedBy: 'Siva',
                linkedAt: '2026-12-23T08:00:00Z',
              },
              {
                jobCardId: '702',
                jobCardReference: 'JBC-2026-00402',
                jobFinalStatus: 'Customer approval pending',
                linkKind: 'new',
              },
            ],
            noJob: false,
          },
        },
      });
    if (p === '/api/job-cards/701/attachments') return json({ attachments: [] });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#jobCardsNav').click();
  await page.getByRole('button', { name: 'JBC-2026-00401' }).first().click();
  await page.waitForTimeout(1500);
  const view = page.locator('#jceQuotationView');
  await expect(view).toContainText('Compressor assembly');
  await expect(view).toContainText('Visit charge');
  await expect(view).not.toContainText('OTHERJOB');
  await expect(view.locator('[data-job-total]')).toContainText('AED 1,102.50');
  await expect(view).toContainText('Whole quotation, all 2 jobs, incl. VAT: AED 1,522.50');
  await expect(view.locator('.ql-jobchip.ql-me')).toContainText('JBC-2026-00401');
  await expect(view.locator('.ql-jobchip')).toHaveCount(2);
  await expect(view.locator('.ql-jp-grand')).toHaveCSS('background-color', 'rgb(230, 240, 251)');
});
