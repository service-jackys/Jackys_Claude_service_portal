import { expect, test } from '@playwright/test';

// Modification #425: petty cash, leave planner tasks and fleet (#427) live in the Operations group.
test('Petty cash, Leave planner, Tasks and Fleet are under Operations, not Records', async ({ page }) => {
  await page.goto('/portal/');
  const operations = page.locator('[data-nav-group="operations"]');
  await expect(operations.locator('.nav-group-title')).toHaveText('Operations');
  for (const id of ['pettyCashNav', 'leaveNav', 'tasksNav', 'fleetNav']) {
    await expect(operations.locator(`#${id}`)).toHaveCount(1);
    await expect(page.locator(`[data-nav-group="records"] #${id}`)).toHaveCount(0);
  }
  await expect(page.locator('[data-nav-group="records"] #quotationsNav')).toHaveCount(1);
});

// Modification #428: each Operations item has its own icon.
test('Operations menu items do not share an icon', async ({ page }) => {
  await page.goto('/portal/');
  const icons = await page
    .locator('[data-nav-group="operations"] .nav-icon use')
    .evaluateAll((uses) => uses.map((use) => use.getAttribute('href')));
  expect(new Set(icons).size).toBe(icons.length);
});
