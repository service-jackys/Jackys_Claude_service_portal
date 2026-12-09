import { expect, test } from '@playwright/test';

test('Stock master shows fridge capacity: review default 400, type litres, work out again', async ({
  page,
}) => {
  const puts: unknown[] = [];
  let recalcs = 0;
  const downloads: string[] = [];
  let rows = [
    {
      itemCode: 'LGF1',
      itemDesc: 'LG FRIDGE / 2 DOOR, SILVER',
      groupName: 'FRIDGE',
      subGroup: 'FRIDGE DOUBLE DOOR',
      brand: 'LG',
      capacityLitres: 400,
      capacitySource: 'default',
    },
  ];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/auth/login') return json({ token: 't' });
    if (url.pathname === '/api/auth/me') {
      return json({
        user: {
          name: 'Master Tester',
          email: 'md@jackys.com',
          role: 'admin',
          permissions: ['stock.read', 'stock.write'],
        },
      });
    }
    if (url.pathname === '/api/stock/status') {
      return json({
        lastUpload: null,
        totalItems: 10,
        searchableItems: 10,
        notInFileCount: 0,
        recentUploads: [],
        capacityCounts: { description: 1366, default: 790, cft: 12 },
      });
    }
    if (url.pathname === '/api/stock/capacity/recalculate') {
      recalcs += 1;
      return json({ checked: 2185, changed: 3, counts: { default: 790 } });
    }
    if (url.pathname === '/api/stock/capacity/LGF1' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { litres: number | null };
      puts.push(body);
      rows = [
        {
          ...rows[0],
          capacityLitres: body.litres ?? 400,
          capacitySource: body.litres === null ? 'default' : 'manual',
        },
      ];
      return json({ item: rows[0] });
    }
    if (url.pathname === '/api/stock/capacity/download') {
      downloads.push(url.search);
      return route.fulfill({
        status: 200,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        headers: {
          'content-disposition': 'attachment; filename="Fridge_capacity_2026-12-09.xlsx"',
        },
        body: 'xlsx',
      });
    }
    if (url.pathname === '/api/stock/capacity') {
      const filter = url.searchParams.get('filter');
      const shown = rows.filter((r) =>
        filter === 'default'
          ? r.capacitySource === 'default'
          : filter === 'manual'
            ? r.capacitySource === 'manual'
            : true,
      );
      return json({
        items: shown,
        counts: { description: 1366, default: 790, cft: 12 },
        pagination: { page: 1, pageSize: 25, total: shown.length, totalPages: 1 },
      });
    }
    return json({});
  });
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill('md@jackys.com');
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  await page.locator('#mastersNav').dispatchEvent('click');

  const card = page.locator('[data-sm-cap]');
  await expect(card).toContainText('Fridge capacity (litres)');
  await expect(card.locator('[data-smc-tile="all"] b')).toHaveText('2,168');
  await expect(card).toContainText('All fridges and freezers');
  // Save shows only once a litres box is changed; the size column follows the cut-off.
  await expect(card.locator('[data-smc-save]')).toBeHidden();
  await expect(card.locator('thead')).toContainText('Size at 500 L');
  await expect(card.locator('tbody tr')).toHaveCount(1);
  await expect(card.locator('tbody')).toContainText('Default 400');

  await card.locator('[data-smc-input]').fill('650');
  await card.locator('[data-smc-save]').click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toEqual({ litres: 650 });
  await expect(card.locator('[data-smc-msg]')).toContainText('Saved.');

  await card.locator('[data-smc-filter]').selectOption('manual');
  await expect(card.locator('tbody')).toContainText('Typed by you');
  await card.locator('[data-smc-clear]').click();
  await expect.poll(() => puts.length).toBe(2);
  expect(puts[1]).toEqual({ litres: null });

  await card.locator('[data-smc-recalc]').click();
  await expect(card.locator('[data-smc-msg]')).toContainText('2,185 items checked, 3 updated.');
  expect(recalcs).toBe(1);

  // Download list: the file is what the screen shows (filter and search), with the size group (#376).
  await card.locator('[data-smc-tiles] [data-smc-tile="manual"]').click();
  await card.locator('[data-smc-size]').selectOption('large');
  await card.locator('[data-smc-q]').fill('LGF');
  await page.waitForTimeout(600); // the search waits 300 ms after typing
  const download = page.waitForEvent('download');
  await card.locator('[data-smc-dl]').click();
  expect((await download).suggestedFilename()).toBe('Fridge_capacity_2026-12-09.xlsx');
  expect(downloads.length).toBe(1);
  expect(downloads[0]).toContain('filter=manual');
  expect(downloads[0]).toContain('size=large');
  expect(downloads[0]).toContain('q=LGF');
  await expect(card.locator('[data-smc-msg]')).toContainText(
    'Downloaded Fridge_capacity_2026-12-09.xlsx',
  );
});
