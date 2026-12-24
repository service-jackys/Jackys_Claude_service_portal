import { expect, test } from '@playwright/test';

// The portal's own dd/mm/yyyy box (date-box.js), on a bare form so no data is needed.
test.use({ locale: 'en-US' });

test('a date is typed day first, and a wrong one warns and blocks saving until corrected', async ({
  page,
}) => {
  await page.goto('/portal/');
  await page.waitForFunction(() => 'PortalDate' in window);
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'fixture';
    box.style.cssText = 'position:fixed;inset:0;z-index:5000;background:#fff;padding:20px';
    box.innerHTML =
      '<form novalidate><label>Expires<input type="date" name="d"></label><button type="submit">Save</button><p data-saved></p></form><p data-raw>Due 2026-12-24</p>';
    document.body.append(box);
    box.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault();
      box.querySelector('[data-saved]')!.textContent = 'saved';
    });
  });
  const fixture = page.locator('#fixture');
  const text = fixture.locator('.dbox-text');
  const stored = fixture.locator('input[name="d"]');
  const note = fixture.locator('.dbox-note');
  const save = fixture.getByRole('button', { name: 'Save' });

  await expect(fixture.locator('[data-raw]')).toHaveText('Due 24/12/2026');

  await text.pressSequentially('30022027');
  await expect(note).toHaveText('February 2027 has only 28 days');
  await expect(stored).toHaveValue('');
  await save.click();
  await expect(fixture.locator('[data-saved]')).toBeEmpty();

  await text.fill('');
  await text.pressSequentially('05062027');
  await expect(text).toHaveValue('05/06/2027');
  await expect(stored).toHaveValue('2027-06-05');
  await expect(note).toHaveText('Saturday, 5 June 2027');
  await expect(fixture.locator('.dbox')).not.toHaveClass(/is-bad/);
  await save.click();
  await expect(fixture.locator('[data-saved]')).toHaveText('saved');

  await fixture.getByRole('button', { name: 'Open calendar' }).click();
  await fixture.locator('[data-pick="2027-06-15"]').click();
  await expect(text).toHaveValue('15/06/2027');
});
