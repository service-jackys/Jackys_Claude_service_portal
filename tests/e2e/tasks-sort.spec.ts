import { expect, test, type Page } from '@playwright/test';

// Tasks: click-to-sort column headings in the List (modification #403). Same behaviour as every other tab:
// click a heading to sort, click again to reverse, arrow shows the direction. Sorting is inside each
// status group, blank dates go last, Priority sorts urgent first, and the choice is remembered.
const base = {
  ownerProfileId: '7',
  ownerName: 'Vysakh Raju',
  createdByProfileId: '7',
  assignedByProfileId: null,
  assignedByName: null,
  notes: null,
  kind: 'task',
  status: 'in_progress',
  completedAt: null,
  archivedAt: null,
  recordType: null,
  recordId: null,
  recordLabel: null,
  links: [],
};
const tasks = [
  {
    ...base,
    id: '1',
    title: 'AMC approach',
    priority: 'high',
    startDate: '2026-10-23',
    dueDate: '2027-01-31',
    percentComplete: 60,
    remarks: 'Follow ups',
    sortOrder: 10,
  },
  {
    ...base,
    id: '2',
    title: 'INS contact points',
    priority: 'low',
    startDate: '2026-09-30',
    dueDate: '2026-12-31',
    percentComplete: 95,
    remarks: 'Check with VP',
    sortOrder: 20,
  },
  {
    ...base,
    id: '3',
    title: 'Orion S/N issue',
    priority: 'urgent',
    startDate: '2026-10-30',
    dueDate: null,
    percentComplete: 100,
    remarks: 'CRM',
    sortOrder: 30,
  },
  {
    ...base,
    id: '4',
    title: 'WH prospectus',
    priority: 'medium',
    startDate: '2026-10-15',
    dueDate: '2026-12-31',
    percentComplete: 70,
    remarks: 'Dec 16th',
    sortOrder: 40,
  },
  {
    ...base,
    id: '5',
    status: 'not_started',
    title: 'Other group task',
    priority: 'low',
    startDate: null,
    dueDate: '2026-11-01',
    percentComplete: 0,
    remarks: '',
    sortOrder: 50,
  },
];

async function openTasks(page: Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 'test-token' });
    if (url.pathname === '/api/auth/me')
      return json({
        user: {
          id: '7',
          name: 'Vysakh Raju',
          email: 'finance@jackys.com',
          role: 'staff',
          permissions: ['tasks.use'],
        },
      });
    if (url.pathname === '/api/roi/tasks') return json({ tasks, owners: [] });
    return json({});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('finance@jackys.com');
  await page.locator('#loginPassword').fill('a-long-test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#tasksNav').dispatchEvent('click');
  await expect(page.locator('.tk-row').first()).toBeVisible();
}
const inProgressTitles = (page: Page) =>
  page.locator('.tk-g-in_progress .tk-row .tk-title').allTextContents();

test('clicking a heading sorts inside each group, again reverses, blanks stay last, choice is remembered', async ({
  page,
}) => {
  await openTasks(page);
  const due = page.locator('.tk-g-in_progress [data-tk-sort="due"]');
  await expect(due.locator('..')).toHaveAttribute('aria-sort', 'none');
  await page.screenshot({ path: 'test-results/sort-off.png' });

  await due.click();
  expect(await inProgressTitles(page)).toEqual([
    'INS contact points',
    'WH prospectus',
    'AMC approach',
    'Orion S/N issue',
  ]);
  await expect(
    page.locator('.tk-g-in_progress [data-tk-sort="due"]').locator('..'),
  ).toHaveAttribute('aria-sort', 'ascending');
  await page.screenshot({ path: 'test-results/sort-due.png' });

  await page.locator('.tk-g-in_progress [data-tk-sort="due"]').click();
  expect(await inProgressTitles(page)).toEqual([
    'AMC approach',
    'INS contact points',
    'WH prospectus',
    'Orion S/N issue',
  ]);

  await page.locator('.tk-g-in_progress [data-tk-sort="priority"]').click();
  expect(await inProgressTitles(page)).toEqual([
    'Orion S/N issue',
    'AMC approach',
    'WH prospectus',
    'INS contact points',
  ]);
  await expect(
    page.locator('.tk-g-in_progress [data-tk-sort="due"]').locator('..'),
  ).toHaveAttribute('aria-sort', 'none');

  await page.locator('.tk-g-in_progress [data-tk-sort="progress"]').click();
  expect(await inProgressTitles(page)).toEqual([
    'AMC approach',
    'WH prospectus',
    'INS contact points',
    'Orion S/N issue',
  ]);

  // The other status group sorts on its own, with the same heading state
  await expect(page.locator('.tk-g-not_started .tk-row')).toHaveCount(1);

  // Remembered after the Tasks tab is opened again
  await page.reload();
  await page.locator('#tasksNav').dispatchEvent('click');
  await expect(
    page.locator('.tk-g-in_progress [data-tk-sort="progress"]').locator('..'),
  ).toHaveAttribute('aria-sort', 'ascending');
});
