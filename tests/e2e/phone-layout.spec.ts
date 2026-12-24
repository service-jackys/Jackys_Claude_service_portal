import { expect, test, type Page } from '@playwright/test';

// Modification #426: the phone layout. Desktop must stay as it was.
const job = {
  id: 'j1',
  jobCardReference: 'JBC-2026-00410',
  appointmentReference: 'APT-2026-00012',
  appointmentId: 'a',
  customerName: 'Al Noor Hotels LLC',
  contactNumber: '+971 50 000 0000',
  customerType: 'B2B',
  jobFinalStatus: 'WIP',
  status: 'open',
  brand: 'Samsung',
  itemDescription: 'Refrigerator RT38 double door',
  technicianName: 'Technician 1',
  appointmentDate: '2026-12-24',
  createdAt: '2026-12-24T05:00:00Z',
  quotations: [],
};

async function openPortal(page: Page, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/auth/login') return json({ token: 't' });
    if (path === '/api/auth/me')
      return json({
        user: { id: '1', name: 'Admin', email: 'a@j.com', role: 'admin', permissions: ['*'] },
      });
    if (path === '/api/job-cards') return json({ jobCards: [job], total: 1 });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('a@j.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#userMenuButton')).toBeVisible();
}

test('phone: the menu slides out, closes after a choice, and lists show as cards', async ({
  page,
}) => {
  await openPortal(page, 390);
  const menu = page.getByRole('button', { name: 'Open menu' });
  await expect(page.locator('#jobCardsNav')).toBeHidden();
  await expect(page.locator('#themeToggleButton')).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Theme and colours' }).click();
  await expect(page.locator('#themeToggleButton')).toBeVisible();
  await page.locator('#jobCardsNav').click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  const card = page.locator('#jobCardsBody tr').first();
  await expect(card).toContainText('Samsung Refrigerator RT38 double door');
  await expect(card).toContainText('Technician 1');
  await expect(page.locator('.job-card-table thead')).toBeHidden();
  const box = await card.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('phone: one floating button opens chat, Ask AI and notes', async ({ page }) => {
  await openPortal(page, 390);
  await expect(page.locator('#mnTab')).toBeHidden();
  await page.getByRole('button', { name: 'Chat, Ask AI and notes' }).click();
  await page.getByRole('button', { name: /My notes/ }).click();
  await expect(page.locator('#mnPanel')).not.toHaveClass(/is-closed/);
});

test('desktop is unchanged: header buttons, sidebar and table headings stay', async ({ page }) => {
  await openPortal(page, 1440);
  await expect(page.locator('.phone-menu-button')).toBeHidden();
  await expect(page.locator('.phone-fab')).toBeHidden();
  await expect(page.locator('.nav-controls #themeToggleButton')).toBeVisible();
  await page.locator('#jobCardsNav').click();
  await expect(page.locator('.job-card-table thead')).toBeVisible();
  await expect(page.locator('.job-card-table .phone-only').first()).toBeHidden();
});

test('the home screen details are served', async ({ request }) => {
  const manifest = await (await request.get('/portal/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) {
    const response = await request.get('/portal/' + icon.src);
    expect(response.headers()['content-type']).toContain('png');
  }
});
