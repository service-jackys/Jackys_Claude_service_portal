import { expect, test } from '@playwright/test';

// The green "auto-filled" badge sits after a field's label. In a narrow column the label "Model no.
// (item code)", its (i) tooltip and the full badge do not fit on one line; the badge used to wrap and
// push that box lower than its neighbours. The badge now turns into a small tick in a narrow column.
test('auto-filled badge never makes a label row taller, so the boxes line up', async ({ page }) => {
  await page.goto('/portal/');
  for (const width of [200, 224, 248, 300, 400]) {
    const tops = await page.evaluate((w) => {
      document.getElementById('badge-fixture')?.remove();
      const tip =
        '<span class="tooltip" tabindex="0"><span class="tooltip-icon" aria-hidden="true">i</span></span>';
      const box = document.createElement('div');
      box.id = 'badge-fixture';
      box.style.cssText = 'position:absolute;left:0;top:0;background:#fff;padding:14px';
      box.innerHTML =
        `<div class="field-grid" style="grid-template-columns:repeat(3,${w}px)">` +
        `<div class="field sm-autofilled"><label>Item description</label><input></div>` +
        `<div class="field sm-autofilled"><label>Model no. (item code) ${tip}</label><input></div>` +
        `<div class="field sm-autofilled"><label>Brand</label><input></div></div>`;
      document.body.appendChild(box);
      return [...box.querySelectorAll('input')].map((i) =>
        Math.round(i.getBoundingClientRect().top),
      );
    }, width);
    expect(new Set(tops).size, `boxes line up at a column width of ${width}px`).toBe(1);
  }
});

// The "NNN warranty days left" pill used to sit inside the Purchase date label; once a date was entered it
// wrapped to a second line and pushed the date box lower than Serial number. It now sits under the box.
test('warranty days pill never pushes the Purchase date box lower than Serial number', async ({
  page,
}) => {
  await page.goto('/portal/');
  for (const width of [200, 248, 300, 400]) {
    const tops = await page.evaluate((w) => {
      document.getElementById('pill-fixture')?.remove();
      const field = (id: string) =>
        (document.getElementById(id) as HTMLElement)
          .closest('.field')!
          .cloneNode(true) as HTMLElement;
      const serial = field('jccSerialNo');
      const purchase = field('jccPurchaseDate');
      purchase.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      serial.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      const pill = purchase.querySelector('.warranty-pill') as HTMLElement;
      pill.hidden = false;
      pill.textContent = '364 warranty days left';
      const box = document.createElement('div');
      box.id = 'pill-fixture';
      box.style.cssText = 'position:absolute;left:0;top:0;background:#fff;padding:14px';
      const grid = document.createElement('div');
      grid.className = 'field-grid';
      grid.style.gridTemplateColumns = `repeat(2,${w}px)`;
      grid.append(serial, purchase);
      box.append(grid);
      document.body.appendChild(box);
      return [...grid.querySelectorAll('input:not(.dbox-native)')].map((i) =>
        Math.round(i.getBoundingClientRect().top),
      );
    }, width);
    expect(tops).toHaveLength(2);
    expect(new Set(tops).size, `boxes line up at a column width of ${width}px`).toBe(1);
  }
});
