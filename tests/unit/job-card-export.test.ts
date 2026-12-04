import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { buildJobCardsWorkbook, jobCardTat } from '../../apps/api/src/job-cards/export.js';

const source = readFileSync(new URL('../../apps/web/src/job-card-tat.js', import.meta.url), 'utf8');
const mod: { exports: Record<string, any> } = { exports: {} };
new Function('module', source)(mod);
const web = mod.exports;

const HOUR = 3600000;
const now = new Date('2026-12-04T05:00:00Z');
const card = (hoursAgo: number, extra: Record<string, unknown> = {}) =>
  ({
    jobCardReference: 'WJC-2026-00011',
    appointmentReference: null,
    customerName: 'JUMEIRAH COLLEGE',
    customerContact: '0501234567',
    customerType: 'B2B',
    status: 'Open',
    jobFinalStatus: 'WIP',
    finalStatus: null,
    finalStatusReason: null,
    technicianName: 'Dinesh P',
    totalCost: '100.00',
    serviceCharge: '20.00',
    grandTotal: '120.00',
    createdAt: new Date(now.getTime() - hoursAgo * HOUR),
    updatedAt: new Date(now.getTime() - hoursAgo * HOUR + 3 * HOUR),
    finalizedAt: null,
    finalStatusAt: null,
    ...extra,
  }) as never;

test('the Excel TAT follows the same rules as the list on screen', () => {
  const samples = [
    card(0.3),
    card(7),
    card(72),
    card(73),
    card(121),
    card(169),
    card(500),
    card(100, { status: 'Completed', finalizedAt: new Date(now.getTime() - 30 * HOUR) }),
    card(100, { jobFinalStatus: 'BER' }),
    card(100, { finalStatus: 'Delivered', finalStatusAt: new Date(now.getTime() - 10 * HOUR) }),
  ];
  for (const sample of samples) {
    const mine = jobCardTat(sample, now.getTime());
    const theirs = web.compute(sample, now.getTime());
    assert.equal(mine.text, theirs.text);
    assert.equal(mine.finished, theirs.finished);
    assert.equal(mine.band.label, theirs.band.label);
    assert.equal(mine.wholeHours, theirs.wholeHours);
  }
});

test('the workbook has the portal look: banner, coloured TAT, filter, frozen header and a total', async () => {
  const cards = [
    card(219, { jobCardReference: 'JBC-2026-00262', appointmentReference: 'APT-2026-00301' }),
    card(7),
    card(77, { status: 'Completed', finalizedAt: new Date(now.getTime() - 2 * HOUR) }),
  ];
  const buffer = await buildJobCardsWorkbook(cards, { filter: 'Status WIP', total: 3, now });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const sheet = workbook.getWorksheet('Service job cards')!;
  assert.equal(sheet.getCell('A1').value, 'Service job cards');
  assert.match(String(sheet.getCell('A3').value), /Filter: Status WIP.*3 job cards/);
  assert.equal(sheet.getCell('A5').value, 'REFERENCE');
  assert.equal(sheet.getCell('L5').value, 'TAT (DAYS + HOURS)');
  assert.equal(sheet.getCell('A6').value, 'JBC-2026-00262');
  assert.equal(sheet.getCell('L6').value, '● 9d 3h');
  assert.equal(sheet.getCell('M6').value, 219);
  assert.equal(sheet.getCell('N6').value, 'Red');
  assert.equal((sheet.getCell('L6').fill as any).fgColor.argb, 'FFFDE0E0');
  assert.equal(sheet.getCell('L7').value, '● 7h');
  assert.equal((sheet.getCell('L7').fill as any).fgColor.argb, 'FFE4F5EA');
  assert.equal(sheet.getCell('L8').value, '✓ 3d 3h (final)');
  assert.equal((sheet.getCell('L8').fill as any).fgColor.argb, 'FFEEF1F5');
  assert.equal(sheet.getCell('N8').value, 'Yellow (finished)');
  assert.equal(sheet.getCell('Q6').value, 120);
  assert.equal(sheet.getCell('A9').value, 'Total');
  assert.match(String((sheet.getCell('Q9').value as any).formula), /SUBTOTAL\(109,Q6:Q8\)/);
  assert.equal(sheet.views[0].state, 'frozen');
  assert.ok(sheet.autoFilter);
});
