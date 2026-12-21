import { expect, test, type Page } from '@playwright/test';

// Petty cash (modification #405): Records > Petty cash cards and table view, the 3-step add
// expense (receipt required), month close, voucher print and the Admin > Masters settings.
const file = (id: string, name: string) => ({
  id,
  fileName: name,
  contentType: 'image/jpeg',
  url: `/api/petty-cash/files/${id}/download?token=x&expires=9999999999`,
});
const expense = (id: string, day: string, supplier: string, total: number, extra = {}) => ({
  id,
  spentOn: `2026-12-${day}`,
  categoryId: '1',
  categoryName: 'Spare parts',
  description: 'Part',
  supplier,
  supplierTrn: '100234567800003',
  invoiceNo: 'INV-1',
  jobCardRef: null,
  totalAmount: total,
  vatAmount: Math.round((total / 21) * 100) / 100,
  paidFrom: 'float',
  paidByName: null,
  largeNote: null,
  enteredByName: 'Siva',
  files: [file('f' + id, 'bill-' + id + '.jpg')],
  ...extra,
});
const overview = (status: string | null = null) => ({
  month: '2026-12',
  today: '2026-12',
  settings: {
    floatAmount: 3000,
    lowCashAlert: 500,
    largeExpenseLimit: 500,
    custodianProfileId: '9',
    custodianName: 'Siva',
  },
  categories: [
    { id: '1', name: 'Spare parts', acHead: null, active: true },
    { id: '2', name: 'Other', acHead: null, active: true },
  ],
  expenses: [
    expense('3', '12', 'Gulf Auto Spares', 120),
    expense('2', '09', 'Al Quoz Hardware', 84, { paidFrom: 'own', paidByName: 'Siva' }),
    expense('1', '03', 'Corner Stationery', 215, {
      supplierTrn: null,
      vatAmount: 0,
      files: [],
    }),
  ],
  voucher: status
    ? {
        id: '5',
        voucherNo: 'PCV-2026-12',
        status,
        floatAmount: 3000,
        countedCash: 2665,
        cashNote: null,
        reopenReason: null,
        submittedByName: 'Siva',
        submittedAt: '2026-12-31T08:00:00Z',
        checkedByName: null,
        checkedAt: null,
        approvedByName: null,
        approvedAt: null,
        releasedByName: null,
        releasedAt: null,
        scanFileName: null,
        scanUrl: null,
      }
    : null,
  vouchers: [],
  totals: {
    month: 419,
    fromFloat: 335,
    ownMoney: 84,
    inputVat: 9.71,
    floatCount: 2,
    ownCount: 1,
    noTrn: 1,
    missingReceipt: 1,
  },
  balances: { cashInHand: 2665, owedToStaff: 84, low: false },
  locked: Boolean(status && status !== 'draft'),
  can: { write: true, check: true, approve: true, release: true, manage: true },
});

async function openPetty(page: Page, status: string | null = null) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, code = 200) =>
      route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          id: '7',
          name: 'Vysakh Raju',
          email: 'finance@jackys.com',
          role: 'admin',
          permissions: ['*'],
        },
      });
    if (url.pathname.startsWith('/api/petty-cash')) {
      const raw = route.request().postData();
      calls.push({
        method,
        path: url.pathname + url.search,
        body: method === 'GET' || !raw || raw.startsWith('--') ? raw : JSON.parse(raw),
      });
      if (url.pathname === '/api/petty-cash') return json(overview(status));
      if (url.pathname === '/api/petty-cash/expenses') return json(overview(status), 201);
      if (url.pathname === '/api/petty-cash/settings' && method === 'GET')
        return json({
          settings: overview().settings,
          categories: overview().categories,
          logins: [{ id: '9', name: 'Siva' }],
        });
      if (url.pathname.startsWith('/api/petty-cash/vouchers/')) return json(overview('submitted'));
      return json({});
    }
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('finance@jackys.com');
  await page.locator('#loginPassword').fill('a-long-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#pettyCashNav').dispatchEvent('click');
  await expect(page.locator('.pc')).toBeVisible();
  return calls;
}

test('Cards home shows cash in hand, chips per entry, filters and the voucher stepper', async ({
  page,
}) => {
  await openPetty(page);
  await expect(page.locator('.pc-big')).toHaveText('2,665.00');
  await expect(page.locator('.pc-card')).toHaveCount(3);
  await expect(page.locator('.pc-todo')).toContainText('no receipt');
  await page.locator('.pc-pill[data-pcc-filter="missing"]').click();
  await expect(page.locator('.pc-card')).toHaveCount(1);
  await expect(page.locator('.pc-card')).toContainText('Corner Stationery');
  await expect(page.locator('.pc-card')).toContainText('No TRN, no VAT claim');
  await page.locator('[data-pcc-filter="all"]').click();
  await expect(page.locator('.pc-stepper')).toBeVisible();
  await page.screenshot({ path: 'test-results/petty-cards.png' });
  await page.locator('[data-pcc-view="table"]').click();
  await expect(page.locator('.pc-table tbody tr')).toHaveCount(4);
  await expect(page.locator('.pc-tile')).toHaveCount(5);
  await page.screenshot({ path: 'test-results/petty-table.png' });
});

test('Add expense needs the receipt, then posts the data and file', async ({ page }) => {
  const calls = await openPetty(page);
  await page.locator('[data-pcc-add]').click();
  await expect(page.locator('[data-pcc-save]')).toBeDisabled();
  await page.locator('[data-x="supplier"]').fill('Test Supplier');
  await page.locator('[data-x="description"]').fill('Capacitor');
  await page.locator('[data-x="totalAmount"]').fill('105');
  await page.locator('[data-x="supplierTrn"]').fill('100234567800003');
  await expect(page.locator('[data-vat-hint]')).toContainText('Includes VAT 5.00');
  await expect(page.locator('[data-pcc-save]')).toBeDisabled();
  await page.locator('[data-x-file]').setInputFiles({
    name: 'bill.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake'),
  });
  await expect(page.locator('[data-pcc-save]')).toBeEnabled();
  await page.screenshot({ path: 'test-results/petty-add.png' });
  await page.locator('[data-pcc-save]').click();
  await expect(page.locator('.pc-modal')).toHaveCount(0);
  const post = calls.find((c) => c.method === 'POST' && c.path === '/api/petty-cash/expenses');
  expect(String(post?.body)).toContain('Test Supplier');
  expect(String(post?.body)).toContain('bill.jpg');
});

test('Own-money expense asks who paid, and a large amount asks for a note', async ({ page }) => {
  await openPetty(page);
  await page.locator('[data-pcc-add]').click();
  await page.locator('[data-x="supplier"]').fill('S');
  await page.locator('[data-x="description"]').fill('D');
  await page.locator('[data-x="totalAmount"]').fill('800');
  await page.locator('[data-x-file]').setInputFiles({
    name: 'b.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('x'),
  });
  await expect(page.locator('[data-large-box]')).toBeVisible();
  await expect(page.locator('[data-pcc-save]')).toBeDisabled();
  await page.locator('[data-x="largeNote"]').fill('Compressor for job');
  await expect(page.locator('[data-pcc-save]')).toBeEnabled();
  await page.locator('[data-opt="own"]').click();
  await expect(page.locator('[data-own-box]')).toBeVisible();
  await expect(page.locator('[data-pcc-save]')).toBeDisabled();
  await page.locator('[data-x="paidByName"]').fill('Helper 1');
  await expect(page.locator('[data-pcc-save]')).toBeEnabled();
});

test('Month close shows the checklist, the sign-offs and prints the voucher', async ({ page }) => {
  const calls = await openPetty(page, 'submitted');
  await page.locator('[data-pcc-view="close"]').first().click();
  await expect(page.locator('.pc-row')).toHaveCount(8);
  await expect(page.locator('.pc-info')).toContainText('335.00');
  await page.screenshot({ path: 'test-results/petty-close.png' });
  await page.locator('[data-pcc-step="check"]').click();
  await expect
    .poll(
      () =>
        calls.find((c) => c.path.startsWith('/api/petty-cash/vouchers/2026-12') && c.body)?.body,
    )
    .toMatchObject({ action: 'check' });
  const popup = page.waitForEvent('popup');
  await page.locator('[data-pcc-print]').click();
  const printed = await popup;
  await expect(printed.locator('body')).toContainText('PETTY CASH VOUCHER');
  await expect(printed.locator('body')).toContainText('PCV-2026-12');
  await expect(printed.locator('body')).toContainText('Four Hundred and Nineteen Dirhams Only');
  await expect(printed.locator('body')).toContainText('For accounts use only');
  await printed.screenshot({ path: 'test-results/petty-voucher.png', fullPage: true });
});

test('Petty cash settings are in Admin > Masters', async ({ page }) => {
  const calls = await openPetty(page);
  await page.locator('#mastersNav').dispatchEvent('click');
  await page.getByRole('tab', { name: 'Petty cash' }).click();
  await expect(page.locator('[data-set="floatAmount"]')).toHaveValue('3,000.00');
  await page.locator('[data-set="floatAmount"]').fill('2000');
  await page.locator('[data-set-save]').click();
  const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/petty-cash/settings');
  expect(put?.body).toMatchObject({ floatAmount: 2000, custodianProfileId: '9' });
});
