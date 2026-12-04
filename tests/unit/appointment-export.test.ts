import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  appointmentTat,
  buildAppointmentsWorkbook,
} from '../../apps/api/src/appointments/export.js';

const source = readFileSync(new URL('../../apps/web/src/job-card-tat.js', import.meta.url), 'utf8');
const mod: { exports: Record<string, any> } = { exports: {} };
new Function('module', source)(mod);
const web = mod.exports;

const HOUR = 3600000;
const now = new Date('2026-12-04T05:00:00Z');
const appointment = (hoursAgo: number, extra: Record<string, unknown> = {}) =>
  ({
    id: '1',
    appointmentReference: 'APT-2026-00315',
    customerName: 'Davis Kallan',
    contactNumber: '0501497205',
    customerType: 'B2C',
    appointmentDate: '2026-12-04',
    technicianName: 'Siva',
    status: 'Scheduled',
    region: 'Sharjah',
    b2bBranchSchool: null,
    brand: 'VENUS',
    model: 'VW708SD',
    faultDescription: 'not working',
    jobWarranty: 'In Warranty',
    createdAt: new Date(now.getTime() - hoursAgo * HOUR),
    updatedAt: new Date(now.getTime() - hoursAgo * HOUR + 2 * HOUR),
    closedAt: null,
    ...extra,
  }) as never;

test('the appointment TAT in the Excel follows the rules of the list on screen', () => {
  const samples = [
    appointment(0.3),
    appointment(7),
    appointment(73),
    appointment(121),
    appointment(169),
    appointment(500),
    appointment(100, { status: 'Completed', closedAt: new Date(now.getTime() - 30 * HOUR) }),
    appointment(100, { status: 'Cancelled' }),
    appointment(100, { status: 'In Progress' }),
  ];
  for (const sample of samples) {
    const mine = appointmentTat(sample, now.getTime());
    const theirs = web.compute(
      { ...(sample as object), finalizedAt: (sample as any).closedAt },
      now.getTime(),
    );
    assert.equal(mine.text, theirs.text);
    assert.equal(mine.finished, theirs.finished);
    assert.equal(mine.band.label, theirs.band.label);
    assert.equal(mine.wholeHours, theirs.wholeHours);
  }
});

test('a finished appointment stops counting at its closed time', () => {
  const done = appointmentTat(
    appointment(100, { status: 'Completed', closedAt: new Date(now.getTime() - 52 * HOUR) }),
    now.getTime(),
  );
  assert.equal(done.finished, true);
  assert.equal(done.wholeHours, 48);
  assert.equal(done.text, '2d 0h');
  const open = appointmentTat(appointment(100), now.getTime());
  assert.equal(open.finished, false);
  assert.equal(open.band.label, 'Yellow');
});

test('the workbook has the TAT columns, bands and a legend', async () => {
  const rows = [
    appointment(7),
    appointment(200),
    appointment(100, { status: 'Completed', closedAt: new Date(now.getTime() - 30 * HOUR) }),
  ];
  const buffer = await buildAppointmentsWorkbook(rows, { filter: 'all dates', total: 3, now });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const sheet = workbook.getWorksheet('Appointments')!;
  assert.equal(String(sheet.getCell(1, 1).value), 'Schedules: appointments');
  const header = sheet.getRow(5).values as string[];
  assert.ok(header.includes('TAT (DAYS + HOURS)'));
  assert.ok(header.includes('TAT BAND'));
  assert.equal(String(sheet.getCell(6, 1).value), 'APT-2026-00315');
  assert.match(String(sheet.getCell(6, 14).value), /7h/);
  assert.equal(String(sheet.getCell(7, 16).value), 'Red');
  assert.match(String(sheet.getCell(8, 16).value), /finished/);
  const fillOf = (row: number, col: number) =>
    (sheet.getCell(row, col).fill as ExcelJS.FillPattern).fgColor?.argb;
  assert.equal(fillOf(6, 14), 'FFE4F5EA');
  assert.equal(fillOf(7, 14), 'FFFDE0E0');
  assert.equal(fillOf(8, 14), 'FFEEF1F5');
});
