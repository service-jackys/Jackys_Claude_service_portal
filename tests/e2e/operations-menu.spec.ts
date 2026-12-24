import { expect, test } from '@playwright/test';

// Modification #425: petty cash, leave planner and tasks live in the Operations group.
test('Petty cash, Leave planner and Tasks are under Operations, not Records', async ({ page }) => {
  await page.goto('/portal/');
  const operations = page.locator('[data-nav-group="operations"]');
  await expect(operations.locator('.nav-group-title')).toHaveText('Operations');
  for (const id of ['pettyCashNav', 'leaveNav', 'tasksNav']) {
    await expect(operations.locator(`#${id}`)).toHaveCount(1);
    await expect(page.locator(`[data-nav-group="records"] #${id}`)).toHaveCount(0);
  }
  await expect(page.locator('[data-nav-group="records"] #quotationsNav')).toHaveCount(1);
});
