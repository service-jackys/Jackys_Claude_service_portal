import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

type Json = Record<string, unknown>;

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const today = isoDate(0);
const tomorrow = isoDate(1);

function appt(id: string, ref: string, date: string, status: string, name: string): Json {
  return {
    id,
    appointmentReference: ref,
    customerName: name,
    contactNumber: '0501234567',
    customerEmail: 'c@example.test',
    appointmentDate: date,
    status,
    technicianId: '7',
    technicianName: 'Siva',
    region: 'Dubai',
    faultDescription: 'Not cooling',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

const all = [
  appt('1', 'APT-2026-00001', today, 'Scheduled', 'Today Open'),
  appt('2', 'APT-2026-00002', today, 'Completed', 'Today Done'),
  appt('3', 'APT-2026-00003', tomorrow, 'Scheduled', 'Tomorrow Open'),
];

const OOW_NOTE =
  'Note: As this product is out of warranty, we will share a quotation with you for approval before any repair work begins. An inspection fee of AED 60 (inclusive of VAT) applies only if you choose not to proceed with the repair.';

const draft = (template: string, label: string, type: string) => ({
  template,
  label,
  recipientType: type,
  recipientName: 'Someone',
  phone: '0501234567',
  whatsappNumber: '971501234567',
  email: type === 'customer' ? 'c@example.test' : null,
  subject: 'Subject',
  body: 'Hello there',
  emailBody: 'Dear there (email)',
  note: null,
  whatsappUnavailableReason: null,
  emailUnavailableReason: type === 'customer' ? null : 'The technician has no email address.',
});

async function setup(page: Page) {
  const listUrls: URL[] = [];
  const posted: Json[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 't' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: { name: 'Tester', email: 't@jackys.com', role: 'admin', permissions: ['*'] },
      });
    if (url.pathname === '/api/appointments' && request.method() === 'GET') {
      listUrls.push(url);
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const rows = all.filter(
        (a) =>
          (!from || (a.appointmentDate as string) >= from) &&
          (!to || (a.appointmentDate as string) <= to),
      );
      return json({
        appointments: rows,
        pagination: { page: 1, pageSize: 100, total: rows.length, totalPages: 1 },
      });
    }
    const detail = /^\/api\/appointments\/(\d+)$/.exec(url.pathname);
    if (detail) {
      const found = all.find((a) => a.id === detail[1]);
      return json({ appointment: found, history: [] });
    }
    const messages = /^\/api\/appointments\/(\d+)\/messages$/.exec(url.pathname);
    if (messages && request.method() === 'GET') {
      const found = all.find((a) => a.id === messages[1])!;
      const open = found.status === 'Scheduled' || found.status === 'In Progress';
      return json({
        canSend: open,
        drafts: open
          ? [
              found.id === '3'
                ? {
                    ...draft('customer_booked', 'Customer: appointment booked', 'customer'),
                    body: `Hello there\n\n_${OOW_NOTE}_\n\nKind regards`,
                    emailBody: `Dear there (email)\n\n${OOW_NOTE}\n\nKind regards`,
                    note: OOW_NOTE,
                  }
                : draft('customer_booked', 'Customer: appointment booked', 'customer'),
              draft('technician_assigned', 'Technician: new job assigned', 'technician'),
            ]
          : [],
        history: [],
      });
    }
    if (messages && request.method() === 'POST') {
      posted.push(request.postDataJSON() as Json);
      return json({ message: { id: '9' }, url: 'about:blank#sent' }, 201);
    }
    if (url.pathname === '/api/technicians') return json({ technicians: [] });
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('t@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.locator('#appointmentsNav').dispatchEvent('click');
  await expect(page.locator('#appointmentsBody tr')).toHaveCount(3);
  return { listUrls, posted };
}

test.describe('appointment calendar day select and messages', () => {
  test('clicking a day filters the list and Show all dates clears it', async ({ page }) => {
    const api = await setup(page);
    await expect(page.locator('#appointmentDayBar')).toBeHidden();

    await page.locator(`[data-cal-day="${tomorrow}"]`).click();
    await expect(page.locator('#appointmentsBody tr')).toHaveCount(1);
    await expect(page.locator('#appointmentsBody')).toContainText('APT-2026-00003');
    await expect(page.locator('#appointmentDayBar')).toBeVisible();
    await expect(page.locator('#appointmentFrom')).toHaveValue(tomorrow);
    await expect(page.locator('#appointmentTo')).toHaveValue(tomorrow);
    await expect(page.locator(`[data-calendar-date="${tomorrow}"]`)).toHaveClass(/is-selected/);
    expect(
      api.listUrls.some(
        (u) => u.searchParams.get('from') === tomorrow && u.searchParams.get('to') === tomorrow,
      ),
    ).toBe(true);

    await page.locator('#appointmentDayClearButton').click();
    await expect(page.locator('#appointmentsBody tr')).toHaveCount(3);
    await expect(page.locator('#appointmentDayBar')).toBeHidden();
    await expect(page.locator('#appointmentFrom')).toHaveValue('');
  });

  test('clicking the selected day again clears the selection', async ({ page }) => {
    await setup(page);
    await page.locator(`[data-cal-day="${today}"]`).click();
    await expect(page.locator('#appointmentsBody tr')).toHaveCount(2);
    await page.locator(`[data-cal-day="${today}"]`).click();
    await expect(page.locator('#appointmentsBody tr')).toHaveCount(3);
  });

  test('Message action shows only on open appointments and sends through the API', async ({
    page,
  }) => {
    const api = await setup(page);
    await expect(page.locator('[data-appointment-message]')).toHaveCount(2);
    await expect(
      page.locator('tr', { hasText: 'APT-2026-00002' }).locator('[data-appointment-message]'),
    ).toHaveCount(0);

    await page
      .locator('tr', { hasText: 'APT-2026-00001' })
      .locator('[data-appointment-message]')
      .click();
    await expect(page.locator('#appointmentMessagePanel')).toBeVisible();
    await expect(page.locator('#appointmentMessageDrafts .msg-draft')).toHaveCount(2);
    // Technician has no email, so that button is disabled and says why.
    await expect(
      page.locator('[data-message-template="technician_assigned"][data-message-channel="email"]'),
    ).toBeDisabled();

    // Customers open in email wording; the switch moves to WhatsApp; copy gives the wording shown.
    const booked = page.locator('[data-msg-draft="customer_booked"]');
    await expect(
      booked.locator('[data-message-template="customer_booked"][data-message-channel="email"]'),
    ).toBeVisible();
    await expect(booked.locator('.msg-subject')).toContainText('Subject');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await booked.locator('[data-msg-copy]').click();
    await expect(booked.locator('[data-msg-copied]')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Dear there (email)');
    await booked.locator('[data-msg-mode="whatsapp"]').click();
    await expect(booked.locator('.msg-subject')).toHaveCount(0);
    await booked.locator('[data-msg-copy]').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Hello there');
    await booked
      .locator('[data-message-template="customer_booked"][data-message-channel="whatsapp"]')
      .click();
    await expect.poll(() => api.posted.length).toBe(1);
    expect(api.posted[0]).toEqual({ template: 'customer_booked', channel: 'whatsapp' });
  });

  test('Out Warranty note shows italic in the preview and is copied with the message', async ({
    page,
  }) => {
    await setup(page);
    await page
      .locator('tr', { hasText: 'APT-2026-00003' })
      .locator('[data-appointment-message]')
      .click();
    const booked = page.locator('[data-msg-draft="customer_booked"]');
    await booked.locator('summary').click();
    const note = booked.locator('.msg-preview em.msg-oow-note');
    await expect(note).toContainText('Note: As this product is out of warranty');
    await expect(note).toContainText('AED 60 (inclusive of VAT)');
    await expect(note).toHaveCSS('font-style', 'italic');
    expect(await note.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(
      parseFloat(
        await booked.locator('.msg-preview').evaluate((el) => getComputedStyle(el).fontSize),
      ),
    );
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await booked.locator('[data-msg-copy]').click();
    await expect(booked.locator('[data-msg-copied]')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(OOW_NOTE);
    // The clipboard also holds rich text, so Outlook keeps the note italic and smaller.
    const html = await page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const item = items.find((i) => i.types.includes('text/html'));
      return item ? await (await item.getType('text/html')).text() : '';
    });
    expect(html).toMatch(/<i style="font-size:10pt">Note: As this product is out of warranty/);
    expect(html).toContain('Dear there (email)');
    // Blank lines between paragraphs survive a paste into Outlook.
    expect(html).toContain('</p><p style="margin:0">&nbsp;</p><p');
    // WhatsApp: italic note too (underscores are WhatsApp's own italic marker).
    await booked.locator('[data-msg-mode="whatsapp"]').click();
    await booked.locator('summary').click();
    await expect(booked.locator('.msg-preview em.msg-oow-note')).toContainText('Note: As this');
    await booked.locator('[data-msg-copy]').click();
    await expect(booked.locator('[data-msg-copied]')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`_${OOW_NOTE}_`);
  });

  test('closed appointments show no message panel', async ({ page }) => {
    await setup(page);
    await page.getByRole('button', { name: 'APT-2026-00002' }).click();
    await expect(page.locator('#appointmentDetail')).toBeVisible();
    await expect(page.locator('#appointmentMessagePanel')).toBeHidden();
  });
});
