import { expect, test, type Page } from '@playwright/test';

// Modification #420: the old-quotation clean-up screens, built from the approved mockup:
// the Admin bar and filter chips on the Quotations list, the Link existing job card dialog,
// the Linked job cards panel with Unlink, and Admin > Masters > Quotation linking.
const quote = (id: string, ref: string, extra = {}) => ({
  id,
  quotationReference: ref,
  customerName: 'GEMS WESTMINSTER SCHOOL SHARJAH LLC',
  contactNumber: '0500000000',
  customerType: 'B2B',
  quotationStatus: 'Pending',
  erpStatus: 'Pending invoice',
  erpInvoiceNo: '',
  grandTotal: '183.75',
  quotationDate: '2026-12-01',
  updatedAt: '2026-12-02T08:00:00Z',
  products: [{ unitKey: 'u1', partNo: 'VG352CS', description: 'Chiller', brand: 'VENUS' }],
  parts: [],
  unitCount: 1,
  jobCardCount: 0,
  ...extra,
});

async function open(page: Page) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let enabled = true;
  const list = [quote('1', 'QO-2026-00017'), quote('2', 'QO-2026-00020', { unitCount: 3 })];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, code = 200) =>
      route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    const raw = route.request().postData();
    if (url.pathname.startsWith('/api/quotation')) {
      calls.push({ method, path: url.pathname + url.search, body: raw ? JSON.parse(raw) : null });
    }
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          id: '7',
          name: 'Vysakh Raju',
          email: 'admin@jackys.com',
          role: 'admin',
          permissions: ['*'],
        },
      });
    if (url.pathname === '/api/quotation-links/overview')
      return json({
        linkingEnabled: enabled,
        counts: { notLinked: 6, linked: 8, noJob: 1 },
        can: { link: true, unlink: true, manage: true },
        switchLog: [
          {
            id: '1',
            occurredAt: '2026-12-23T07:40:00Z',
            actorName: 'Vysakh Raju',
            action: 'switch_on',
            note: 'Linking turned on',
          },
        ],
      });
    if (url.pathname === '/api/quotation-links/switch') {
      enabled = (JSON.parse(raw || '{}') as { enabled: boolean }).enabled;
      return json({});
    }
    if (url.pathname === '/api/quotation-links/state')
      return json({
        state: {
          '2': {
            jobs: [
              {
                jobCardId: '391',
                jobCardReference: 'JBC-2026-00391',
                jobFinalStatus: 'WIP',
                linkKind: 'old',
                linkedBy: 'Gelloyd',
                linkedAt: '2026-12-23T08:00:00Z',
              },
            ],
            noJob: false,
          },
        },
      });
    if (url.pathname === '/api/quotations' && method === 'GET')
      return json({
        quotations: list,
        totals: { amount: 0, subtotal: 0 },
        pagination: { total: 2 },
      });
    if (url.pathname === '/api/quotations/1/link-suggestions')
      return json({
        suggested: [
          {
            id: '398',
            jobCardReference: 'JBC-2026-00398',
            modelNo: 'VG352CS',
            itemDescription: 'Chiller',
            jobFinalStatus: 'Repair Completed',
            warrantyStatus: 'In Warranty',
            why: 'same customer · same model',
            closed: true,
            alreadyLinked: false,
          },
        ],
        found: [],
      });
    if (url.pathname === '/api/quotations/1/link-job') return json({ state: {} });
    if (url.pathname === '/api/quotations/2/unlink-job') return json({ state: {} });
    if (url.pathname === '/api/quotations/2') return json({ quotation: list[1] });
    if (url.pathname === '/api/quotations/1') return json({ quotation: list[0] });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('admin@jackys.com');
  await page.locator('#loginPassword').fill('a-long-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#quotationsNav').dispatchEvent('click');
  return calls;
}

test('Quotations list: Admin bar, filter chips, linked job chips and the Link button', async ({
  page,
}) => {
  await open(page);
  const bar = page.locator('#quotationLinkBar');
  await expect(bar).toContainText('Admin only');
  await expect(bar).toContainText('6 not linked');
  await expect(bar.getByRole('button', { name: /Not linked to a job \(6\)/ })).toBeVisible();
  await expect(bar.getByRole('button', { name: /No job, old record \(1\)/ })).toBeVisible();
  const linked = page.locator('#quotationsBody tr', { hasText: 'QO-2026-00020' });
  await expect(linked.locator('[data-qlink-cell]')).toContainText('JBC-2026-00391');
  const open1 = page.locator('#quotationsBody tr', { hasText: 'QO-2026-00017' });
  await expect(open1.locator('[data-qlink-cell]')).toContainText('Not linked');
  await expect(open1.getByRole('button', { name: 'Link existing job card' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create job card' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/qlink-list.png', fullPage: true });
});

test('Link existing job card dialog posts the pick and the note', async ({ page }) => {
  const calls = await open(page);
  await page
    .locator('#quotationsBody tr', { hasText: 'QO-2026-00017' })
    .getByRole('button', { name: 'Link existing job card' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Link QO-2026-00017 to its job card');
  await expect(dialog).toContainText('In Warranty job: link for the record only');
  await expect(dialog.getByRole('button', { name: 'Link job card' })).toBeDisabled();
  await dialog.getByLabel('Pick JBC-2026-00398').check();
  await dialog.locator('[data-ql-note]').fill('Raised separately by Siva');
  await page.screenshot({ path: 'test-results/qlink-dialog.png' });
  await dialog.getByRole('button', { name: 'Link job card' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === '/api/quotations/1/link-job')?.body)
    .toEqual({ jobCardId: '398', note: 'Raised separately by Siva' });
});

test('Linked job cards panel: Unlink needs a reason', async ({ page }) => {
  const calls = await open(page);
  await page.getByRole('button', { name: 'QO-2026-00020' }).click();
  const panel = page.locator('#quotationLinkedJobs');
  await expect(panel).toContainText('Linked job cards');
  await expect(panel).toContainText('1 of 3 linked');
  await expect(panel).toContainText('Linked by Gelloyd');
  await panel.getByRole('button', { name: 'Unlink' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(dialog).toContainText('Write the reason for unlinking.');
  await dialog.locator('[data-ql-reason]').fill('Wrong unit');
  await page.screenshot({ path: 'test-results/qlink-unlink.png' });
  await dialog.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect
    .poll(() => calls.find((c) => c.path === '/api/quotations/2/unlink-job')?.body)
    .toEqual({ jobCardId: '391', reason: 'Wrong unit' });
});

test('Admin > Masters > Quotation linking: switch, counts and change log', async ({ page }) => {
  const calls = await open(page);
  await page.locator('#mastersNav').dispatchEvent('click');
  await page.getByRole('tab', { name: 'Quotation linking' }).click();
  await expect(page.getByRole('switch', { name: 'Old quotation linking' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.locator('.ql-set')).toContainText('Not linked (old quotations)');
  await expect(page.locator('.ql-set')).toContainText('Linking turned on');
  await page.screenshot({ path: 'test-results/qlink-masters.png', fullPage: true });
  await page.getByRole('button', { name: 'Turn linking off' }).click();
  await expect
    .poll(() => calls.find((c) => c.path === '/api/quotation-links/switch')?.body)
    .toEqual({ enabled: false });
  await expect(page.getByRole('switch', { name: 'Old quotation linking' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});
