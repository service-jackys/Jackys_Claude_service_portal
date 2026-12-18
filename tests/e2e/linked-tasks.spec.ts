import { expect, test, type Page } from '@playwright/test';

// Tasks: linked tasks (modification #402). Two related tasks stay separate; the List groups them under
// one violet header, Board and Timeline show a small Linked dot, and the Link dialog and the similar-task
// hint work for the creator and Administrator.
// Dates are relative to today so the Timeline always has the bars in view.
const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toISOString().slice(0, 10);
};
const orionIssues = {
  id: '1',
  ownerProfileId: '7',
  ownerName: 'Vysakh Raju',
  createdByProfileId: '7',
  assignedByProfileId: null,
  assignedByName: null,
  title: 'Orion issues Related to S/N and invoice validation',
  notes: null,
  kind: 'task',
  status: 'in_progress',
  priority: 'high',
  startDate: day(-10),
  dueDate: day(20),
  percentComplete: 100,
  remarks: 'Ongoing issue → solution to be implemented in CRM',
  completedAt: null,
  archivedAt: null,
  recordType: null,
  recordId: null,
  recordLabel: null,
  sortOrder: 10,
};
const orionMandatory = {
  ...orionIssues,
  id: '2',
  title: 'ORION to have mandatory changes from CSOIN → DN',
  priority: 'urgent',
  startDate: day(-20),
  dueDate: day(5),
  percentComplete: 75,
  remarks: '1. CSOIN → custom fields added. 2. Mandatory setup for all appliances.',
  sortOrder: 20,
};
const wh = {
  ...orionIssues,
  id: '3',
  title: 'WH prospectus for service centre → In progress',
  startDate: day(-15),
  dueDate: day(25),
  percentComplete: 70,
  remarks: 'New Warehouse prospected started on Dec 16th.',
  sortOrder: 30,
};
const linkInfo = (other: typeof orionIssues) => ({
  taskId: other.id,
  title: other.title,
  ownerName: other.ownerName,
  status: other.status,
  priority: other.priority,
  dueDate: other.dueDate,
  percentComplete: other.percentComplete,
  linkedById: '7',
  linkedByName: 'Vysakh Raju',
  linkedAt: '2026-12-18T09:00:00Z',
});

async function openTasks(page: Page, admin: boolean, linked: boolean) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const tasks = linked
    ? [
        { ...orionIssues, links: [linkInfo(orionMandatory)] },
        { ...orionMandatory, links: [linkInfo(orionIssues)] },
        { ...wh, links: [] },
      ]
    : [
        { ...orionIssues, links: [] },
        { ...orionMandatory, links: [] },
        { ...wh, links: [] },
      ];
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
          role: admin ? 'admin' : 'staff',
          permissions: admin ? ['*'] : ['tasks.use'],
        },
      });
    if (url.pathname.startsWith('/api/roi/tasks')) {
      calls.push({
        method,
        path: url.pathname + url.search,
        body: method === 'GET' ? null : route.request().postDataJSON(),
      });
    }
    if (url.pathname === '/api/roi/tasks/similar')
      return json({
        tasks: [
          {
            id: '2',
            title: orionMandatory.title,
            ownerName: 'Vysakh Raju',
            status: 'in_progress',
            matched: ['ORION', 'CSOIN', 'DN', 'Mandatory'],
            sameRecord: false,
            linkable: true,
          },
        ],
      });
    if (url.pathname === '/api/roi/tasks/1/linkable')
      return json({
        tasks: [
          { ...orionMandatory, links: [] },
          { ...wh, links: [] },
        ],
      });
    if (/^\/api\/roi\/tasks\/\d+\/links/.test(url.pathname))
      return method === 'DELETE' ? route.fulfill({ status: 204 }) : json({}, 201);
    if (url.pathname === '/api/roi/tasks' && method === 'POST')
      return json({ task: { ...orionIssues, id: '9', title: 'New one', links: [] } }, 201);
    if (url.pathname === '/api/roi/tasks')
      return json({
        tasks,
        owners: admin
          ? [
              { id: '7', name: 'Vysakh Raju', email: 'v@x.test', tasks: 3 },
              { id: '8', name: 'Prasad', email: 'p@x.test', tasks: 0 },
            ]
          : [],
      });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('finance@jackys.com');
  await page.locator('#loginPassword').fill('a-long-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#tasksNav').dispatchEvent('click');
  await expect(page.locator('.tk-row').first()).toBeVisible();
  return calls;
}

test('List groups the two linked tasks under one header and Board and Timeline show a Linked dot', async ({
  page,
}) => {
  await openTasks(page, false, true);
  // Off by default: rows look as before, with a small chip under the title and no group header
  await expect(page.locator('.tk-lgroup')).toHaveCount(0);
  await expect(page.locator('.tk-row .tk-lchip')).toHaveCount(0);
  await expect(page.locator('.tk-linkcount')).toHaveText('2 of 3 tasks are linked');
  await page.screenshot({ path: 'test-results/linked-list-off.png' });

  await page.locator('[data-tk-grouped]').check({ force: true });
  await expect(page.locator('.tk-lgroup')).toHaveCount(1);
  await expect(page.locator('.tk-lgroup')).toContainText('Linked tasks · 2');
  await expect(page.locator('.tk-lgroup')).toContainText('Linked by Vysakh Raju');
  await expect(page.locator('.tk-lrow')).toHaveCount(2);
  await expect(page.locator('.tk-row[data-id="3"]')).not.toHaveClass(/tk-lrow/);
  await page.screenshot({ path: 'test-results/linked-list-on.png' });

  await page.locator('[data-tk-linkedonly]').check({ force: true });
  await expect(page.locator('.tk-row')).toHaveCount(2);
  await page.locator('[data-tk-linkedonly]').uncheck({ force: true });

  await page.locator('[data-tk-view="board"]').click();
  await expect(page.locator('.tk-card .tk-lchip')).toHaveCount(2);
  await expect(page.locator('.tk-card[data-id="3"] .tk-lchip')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/linked-board.png' });

  await page.locator('[data-tk-view="timeline"]').click();
  await page.locator('[data-tk-tl="today"]').click();
  await expect(page.locator('.tk-bar-linked')).toHaveCount(2);
  await expect(page.locator('.tk-tl-row[data-id="1"] .tk-lchip')).toBeVisible();
  await page.screenshot({ path: 'test-results/linked-timeline.png' });
});

test('Administrator links two tasks and can assign the linked one', async ({ page }) => {
  const calls = await openTasks(page, true, false);
  await page.locator('.tk-row[data-id="1"] [data-tk-link]').click({ force: true });
  await expect(page.locator('.tk-modal')).toContainText('Link task');
  await expect(page.locator('.tk-modal')).toContainText('Both stay separate');
  await expect(page.locator('.tk-lk-item')).toHaveCount(2);
  await page.locator('[data-l-search]').fill('orion');
  await expect(page.locator('.tk-lk-item')).toHaveCount(1);
  await page.locator('.tk-lk-item input').check();
  await page.locator('[data-l-assign]').selectOption('8');
  await page.screenshot({ path: 'test-results/linked-dialog.png' });
  await page.locator('[data-l-ok]').click();
  await expect
    .poll(() => calls.find((c) => c.method === 'POST' && c.path.endsWith('/links'))?.body)
    .toEqual({ targetId: '2', assignToProfileId: '8' });
});

test('A normal user sees no assign field and can unlink his own link', async ({ page }) => {
  const calls = await openTasks(page, false, true);
  await page.locator('.tk-row[data-id="1"] [data-tk-link]').click({ force: true });
  await expect(page.locator('[data-l-assign]')).toHaveCount(0);
  await expect(page.locator('.tk-modal')).toContainText('You see only tasks you created and own');
  await page.locator('[data-l-unlink="2"]').click();
  await expect
    .poll(() => calls.some((c) => c.method === 'DELETE' && c.path === '/api/roi/tasks/1/links/2'))
    .toBe(true);
});

test('Typing a new title shows similar tasks and Link joins the new task to one', async ({
  page,
}) => {
  const calls = await openTasks(page, false, false);
  await page.locator('[data-tk-new]').click();
  await page.locator('#tkTitle').fill('Mandatory setup in ORION for sales team CSOIN to DN');
  await expect(page.locator('.tk-similar')).toContainText('Similar tasks already exist');
  await expect(page.locator('.tk-similar')).toContainText(
    'Matched on: ORION, CSOIN, DN, Mandatory',
  );
  await page.screenshot({ path: 'test-results/linked-hint.png' });
  await page.locator('[data-tk-sim-link="2"]').click();
  await expect(page.locator('[data-tk-sim-link="2"]')).toHaveText('Will be linked');
  await page.locator('.tk-panel [type=submit]').click();
  await expect
    .poll(() => calls.find((c) => c.method === 'POST' && c.path === '/api/roi/tasks/9/links')?.body)
    .toEqual({ targetId: '2' });
});

test('Ignore and keep adding hides the hint and links nothing', async ({ page }) => {
  const calls = await openTasks(page, false, false);
  await page.locator('[data-tk-new]').click();
  await page.locator('#tkTitle').fill('Mandatory setup in ORION for sales team CSOIN to DN');
  await expect(page.locator('.tk-similar')).toBeVisible();
  await page.locator('[data-tk-sim-ignore]').click();
  await expect(page.locator('.tk-similar')).toHaveCount(0);
  await page.locator('.tk-panel [type=submit]').click();
  await expect
    .poll(() => calls.some((c) => c.method === 'POST' && c.path === '/api/roi/tasks'))
    .toBe(true);
  expect(calls.some((c) => c.path.endsWith('/links'))).toBe(false);
});
