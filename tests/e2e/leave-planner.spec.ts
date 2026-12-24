import { expect, test, type Page } from '@playwright/test';

// Leave planner (modification #404): yearly planner under Operations, the Add leave dialog with the
// over-the-limit warning, and the Service staff list with the role limits (Admin > Masters).
const leave = (
  id: string,
  staffId: string,
  startsOn: string,
  endsOn: string,
  status: string,
  extra = {},
) => ({
  id,
  staffId,
  startsOn,
  endsOn,
  status,
  note: null,
  overLimit: false,
  overrideReason: null,
  enteredByName: 'Vysakh Raju',
  approvedByName: status === 'approved' ? 'Vysakh Raju' : null,
  approvedAt: null,
  days: Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000) + 1,
  taken: false,
  ...extra,
});
let ownOnly = false;
const plannerFor = (year: number) => ({
  year,
  canWrite: !ownOnly,
  ownStaffId: ownOnly ? '3' : null,
  canApprove: true,
  limits: { supervisor: 1, technician: 1, helper: 1, carpenter_helper: 1, customer_care: 1 },
  staff: [
    {
      id: '1',
      name: 'Siva',
      teamRole: 'supervisor',
      roleLabel: 'Technical Supervisor',
      managementOnly: false,
      entitled: 30,
      planned: 30,
      left: 0,
      leaves: [
        leave('11', '1', `${year}-07-04`, `${year}-07-18`, 'approved'),
        leave('12', '1', `${year}-12-01`, `${year}-12-15`, 'planned'),
      ],
    },
    {
      id: '2',
      name: 'Technician 1',
      teamRole: 'technician',
      roleLabel: 'Technician',
      managementOnly: false,
      entitled: 30,
      planned: 30,
      left: 0,
      leaves: [leave('13', '2', `${year}-07-15`, `${year}-08-13`, 'approved')],
    },
    {
      id: '3',
      name: 'Helper 1',
      teamRole: 'helper',
      roleLabel: 'Helper',
      managementOnly: false,
      entitled: 30,
      planned: 30,
      left: 0,
      leaves: [
        leave('14', '3', `${year}-06-01`, `${year}-06-15`, 'approved'),
        leave('15', '3', `${year}-12-16`, `${year}-12-30`, 'planned'),
      ],
    },
    {
      id: '4',
      name: 'Helper 2',
      teamRole: 'helper',
      roleLabel: 'Helper',
      managementOnly: false,
      entitled: 30,
      planned: 30,
      left: 0,
      leaves: [
        leave('16', '4', `${year}-08-01`, `${year}-08-15`, 'planned'),
        leave('17', '4', `${year}-11-01`, `${year}-11-15`, 'planned'),
      ],
    },
    {
      id: '5',
      name: 'Vysakh Raju',
      teamRole: 'management',
      roleLabel: 'Management',
      managementOnly: true,
      entitled: 30,
      planned: 10,
      left: 20,
      leaves: [
        leave('18', '5', `${year}-02-01`, `${year}-02-10`, 'approved', {
          overLimit: true,
          overrideReason: 'Test',
        }),
      ],
    },
  ],
});
const staffMaster = {
  staff: [
    {
      id: '1',
      name: 'Siva',
      teamRole: 'supervisor',
      roleLabel: 'Technical Supervisor',
      profileId: '9',
      profileEmail: 's@x.test',
      technicianId: null,
      technicianName: null,
      joinedOn: null,
      annualLeaveDays: 30,
      managementOnly: false,
      active: true,
    },
    {
      id: '3',
      name: 'Helper 1',
      teamRole: 'helper',
      roleLabel: 'Helper',
      profileId: null,
      profileEmail: null,
      technicianId: null,
      technicianName: null,
      joinedOn: null,
      annualLeaveDays: 30,
      managementOnly: false,
      active: true,
    },
  ],
  limits: { supervisor: 1, technician: 1, helper: 1, carpenter_helper: 1, customer_care: 1 },
  logins: [{ id: '9', name: 'Siva', email: 's@x.test' }],
  technicians: [{ id: '4', name: 'Technician 1' }],
};

async function openPlanner(page: Page, permissions = ['*']) {
  ownOnly = !permissions.includes('*');
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          id: '7',
          name: 'Vysakh Raju',
          email: 'finance@jackys.com',
          role: 'admin',
          permissions,
        },
      });
    if (url.pathname.startsWith('/api/leave')) {
      calls.push({
        method,
        path: url.pathname + url.search,
        body: method === 'GET' ? null : route.request().postDataJSON(),
      });
    }
    if (url.pathname === '/api/leave/planner')
      return json(plannerFor(Number(url.searchParams.get('year'))));
    if (url.pathname === '/api/leave/check') {
      const clash =
        url.searchParams.get('staffId') === '4' &&
        url.searchParams.get('startsOn')!.endsWith('-06-01');
      return json({
        days: 12,
        entitled: 30,
        leftAfter: 18,
        exceeds: false,
        limit: 1,
        teamRole: 'helper',
        roleLabel: 'Helper',
        clashes: clash
          ? [
              {
                staffId: '3',
                name: 'Helper 1',
                startsOn: url.searchParams.get('startsOn'),
                endsOn: url.searchParams.get('endsOn'),
                status: 'approved',
                overlapFrom: url.searchParams.get('startsOn'),
                overlapTo: url.searchParams.get('endsOn'),
              },
            ]
          : [],
        overLimit: clash,
        needsApproval: clash,
      });
    }
    if (url.pathname === '/api/leave/leaves') return json({ leave: {} }, 201);
    if (url.pathname === '/api/leave/staff' && method === 'GET') return json(staffMaster);
    if (url.pathname === '/api/leave/limits')
      return json({ limits: { ...staffMaster.limits, helper: 2 } });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('finance@jackys.com');
  await page.locator('#loginPassword').fill('a-long-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#leaveNav').dispatchEvent('click');
  await expect(page.locator('.lv-row').first()).toBeVisible();
  return calls;
}

test('Yearly planner shows staff by team role, bars, balances and hides nothing for Admin', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.locator('.lv-group')).toHaveCount(4);
  await expect(page.locator('.lv-row')).toHaveCount(5);
  await expect(page.locator('.lv-bar')).toHaveCount(8);
  await expect(page.locator('.lv-chip-purple')).toContainText('Hidden from other users');
  await expect(page.locator('.lv-group').first()).toContainText('Limit: 1 off at the same time');
  await page.locator('[data-lv-role]').selectOption('helper');
  await expect(page.locator('.lv-row')).toHaveCount(2);
  await page.locator('[data-lv-role]').selectOption('');
  await page.screenshot({ path: 'test-results/leave-planner.png' });
});

test('Add leave over the limit shows the warning, needs a reason, and posts it', async ({
  page,
}) => {
  const calls = await openPlanner(page);
  const year = new Date().getFullYear();
  await page.locator('[data-lv-add]').click();
  await page.locator('[data-lv-staff]').selectOption('4');
  await page.locator('[data-lv-from]').fill(`${year}-06-01`);
  await page.locator('[data-lv-from]').dispatchEvent('change');
  await page.locator('[data-lv-to]').fill(`${year}-06-12`);
  await page.locator('[data-lv-to]').dispatchEvent('change');
  await expect(page.locator('.lv-warn-t')).toHaveText('Over the limit for Helpers');
  await expect(page.locator('.lv-warn-b')).toContainText('Helper 1 is already off');
  await expect(page.locator('[data-lv-save="override"]')).toBeVisible();
  await page.screenshot({ path: 'test-results/leave-dialog.png' });
  await page.locator('[data-lv-reason]').fill('Family emergency, approved by HR');
  await page.locator('[data-lv-save="override"]').click();
  await expect(page.locator('.lv-modal')).toHaveCount(0);
  const post = calls.find((c) => c.method === 'POST' && c.path === '/api/leave/leaves');
  expect(post?.body).toMatchObject({
    staffId: '4',
    overrideReason: 'Family emergency, approved by HR',
  });
});

test('Service staff list and role limits are in Admin > Masters', async ({ page }) => {
  const calls = await openPlanner(page);
  await page.locator('#mastersNav').dispatchEvent('click');
  await page.getByRole('tab', { name: 'Service staff' }).click();
  await expect(page.locator('.lv-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.lv-limit')).toHaveCount(5);
  await page.locator('[data-lv-limit="helper"][data-lv-by="1"]').click();
  await expect(page.locator('[data-lv-limit-val="helper"]')).toHaveText('2');
  expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/leave/limits')).toBe(true);
  await page.screenshot({ path: 'test-results/leave-staff.png' });
});

test('A user with only own-leave permission adds leave for himself only', async ({ page }) => {
  const calls = await openPlanner(page, ['leave_planner.self']);
  await expect(page.locator('[data-lv-add]')).toHaveText('+ Add my leave');
  await expect(page.locator('.lv-foot')).toContainText('your row');
  await page.locator('[data-lv-add]').click();
  await expect(page.locator('[data-lv-staff] option')).toHaveCount(2);
  await expect(page.locator('[data-lv-staff]')).toHaveValue('3');
  await page.locator('[data-lv-from]').fill('2031-09-01');
  await page.locator('[data-lv-from]').dispatchEvent('change');
  await page.locator('[data-lv-to]').fill('2031-09-05');
  await page.locator('[data-lv-to]').dispatchEvent('change');
  await page.screenshot({ path: 'test-results/leave-own.png' });
  void calls;
});
