import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { dayFirst } from '../../apps/api/src/day-first.js';
import { looseDate } from '../../apps/api/src/revenue-dashboard/parser.js';

test('delivery dates are read from an Excel day number, day-first text or a real date', () => {
  assert.equal(looseDate('46312'), '2026-10-17');
  assert.equal(looseDate('18/12/2026'), '2026-12-18');
  assert.equal(looseDate(new Date('2026-12-18T00:00:00Z')), '2026-12-18');
  assert.equal(looseDate('Pending'), 'Pending');
  assert.equal(looseDate(''), null);
});

test('Excel downloads hold real dates written dd/mm/yyyy', () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('S');
  sheet.addRow(['2026-12-24', '2026-12-24T11:00:00Z', new Date('2026-06-05T00:00:00Z'), 'INV-1']);
  dayFirst(book);
  const row = sheet.getRow(1);
  assert.deepEqual(row.getCell(1).value, new Date('2026-12-24T00:00:00Z'));
  assert.equal(row.getCell(1).numFmt, 'dd/mm/yyyy');
  assert.deepEqual(row.getCell(2).value, new Date('2026-12-24T15:00:00Z'));
  assert.equal(row.getCell(2).numFmt, 'dd/mm/yyyy hh:mm');
  assert.equal(row.getCell(3).numFmt, 'dd/mm/yyyy');
  assert.equal(row.getCell(4).value, 'INV-1');
});
