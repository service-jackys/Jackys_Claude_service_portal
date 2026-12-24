import ExcelJS from 'exceljs';
import type { ServiceJobCardRecord } from '../../../../packages/db/src/job-cards.js';
import { dayFirst } from '../day-first.js';

// Excel export of the Service job cards list, in the portal's look (modification #349).
// The TAT rules are the same as the list on screen (apps/web/src/job-card-tat.js);
// tests/unit/job-card-export.test.ts keeps the two in step.

const HOUR = 3600000;
const FINISHED_JOB_STATUSES = ['Repair Completed', 'BER', 'Rejected', 'Cancelled'];

type BandKey = 'g' | 'y' | 'a' | 'r';
const BANDS: { key: BandKey; label: string; upTo: number }[] = [
  { key: 'g', label: 'Green', upTo: 72 },
  { key: 'y', label: 'Yellow', upTo: 120 },
  { key: 'a', label: 'Amber', upTo: 168 },
  { key: 'r', label: 'Red', upTo: Infinity },
];

/** TAT between a start and a stop (or now while running), with its colour band. */
export function tatBetween(
  createdAt: Date | string,
  stopAt: Date | string | null | undefined,
  finished: boolean,
  now: number,
) {
  const start = new Date(createdAt).getTime();
  const stop = finished ? stopAt : null;
  let end = stop ? new Date(stop).getTime() : now;
  if (Number.isNaN(end) || end < start) end = Math.max(start, now);
  const hours = (end - start) / HOUR;
  const whole = Math.floor(hours);
  const days = Math.floor(whole / 24);
  const text = whole < 1 ? '<1h' : days > 0 ? `${days}d ${whole % 24}h` : `${whole}h`;
  const band = BANDS.find((b) => hours <= b.upTo) ?? BANDS[BANDS.length - 1];
  return { finished, hours, wholeHours: whole, text, band };
}

export function jobCardTat(card: ServiceJobCardRecord, now: number) {
  const finished =
    card.status === 'Completed' ||
    card.status === 'Cancelled' ||
    card.finalStatus === 'Delivered' ||
    FINISHED_JOB_STATUSES.includes(card.jobFinalStatus);
  return tatBetween(
    card.createdAt,
    card.finalizedAt ?? card.finalStatusAt ?? card.updatedAt,
    finished,
    now,
  );
}

export const NAVY = 'FF12233A';
export const BLUE = 'FF1B62A3';
export const PALE = 'FFE8F2FB';
export const LINE = 'FFD9E3EE';
export const PILL: Record<string, { bg: string; fg: string }> = {
  g: { bg: 'FFE4F5EA', fg: 'FF14673A' },
  y: { bg: 'FFFFF5C2', fg: 'FF6E5600' },
  a: { bg: 'FFFFE5C6', fg: 'FF8F3F00' },
  r: { bg: 'FFFDE0E0', fg: 'FF9B1616' },
  c: { bg: 'FFEEF1F5', fg: 'FF4A5568' },
  b2b: { bg: 'FFFDF0D0', fg: 'FF8A5A00' },
  b2c: { bg: 'FFE3EEFB', fg: 'FF1B62A3' },
  wip: { bg: 'FFE9E1CF', fg: 'FF8A5A00' },
  done: { bg: 'FFE4F5EA', fg: 'FF14673A' },
  bad: { bg: 'FFFDE0E0', fg: 'FF9B1616' },
};

const COLUMNS: { label: string; width: number; tat?: boolean; right?: boolean }[] = [
  { label: 'Reference', width: 18 },
  { label: 'Appointment', width: 18 },
  { label: 'Customer', width: 40 },
  { label: 'Contact', width: 16 },
  { label: 'Customer type', width: 17 },
  { label: 'Status', width: 20 },
  { label: 'Final status', width: 16 },
  { label: 'Final status reason', width: 26 },
  { label: 'Technician', width: 18 },
  { label: 'Created', width: 21 },
  { label: 'Updated', width: 21 },
  { label: 'TAT (days + hours)', width: 21, tat: true },
  { label: 'TAT (hours)', width: 13, tat: true },
  { label: 'TAT band', width: 19, tat: true },
  { label: 'Total cost (AED)', width: 16, right: true },
  { label: 'Service charge (AED)', width: 19, right: true },
  { label: 'Grand total (AED)', width: 17, right: true },
];

export const fill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

export async function buildJobCardsWorkbook(
  cards: ServiceJobCardRecord[],
  info: { filter: string; total: number; now: Date },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Jacky's Service Portal";
  const sheet = workbook.addWorksheet('Service job cards', {
    views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
  });
  const width = COLUMNS.length;
  sheet.columns = COLUMNS.map((c) => ({ width: c.width }));

  const banner = (row: number, value: string, font: Partial<ExcelJS.Font>, height?: number) => {
    sheet.mergeCells(row, 1, row, width);
    const cell = sheet.getCell(row, 1);
    cell.value = value;
    cell.font = font;
    cell.alignment = { vertical: 'middle', indent: 1 };
    if (height) sheet.getRow(row).height = height;
    for (let c = 1; c <= width; c++) sheet.getCell(row, c).fill = fill(PALE);
  };
  banner(1, 'Service job cards', { size: 20, bold: true, color: { argb: NAVY } }, 36);
  banner(
    2,
    'Track service work from an open job card through completion or cancellation.   All prices in AED.',
    { size: 11, color: { argb: 'FF4D5B70' } },
  );
  const stamp = info.now.toLocaleString('en-GB', {
    timeZone: 'Asia/Dubai',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const shown =
    info.total > cards.length
      ? `${cards.length} of ${info.total} job cards`
      : `${cards.length} job cards`;
  banner(3, `Exported ${stamp}   |   Filter: ${info.filter}   |   ${shown}`, {
    size: 10,
    italic: true,
    color: { argb: 'FF6B7A90' },
  });
  sheet.getRow(4).height = 6;

  const header = sheet.getRow(5);
  header.height = 26;
  COLUMNS.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.label.toUpperCase();
    cell.font = { bold: true, size: 10, color: { argb: column.tat ? 'FFFFFFFF' : NAVY } };
    cell.fill = fill(column.tat ? BLUE : 'FFDCE9F6');
    cell.alignment = { vertical: 'middle', horizontal: column.right ? 'right' : 'left', indent: 1 };
    cell.border = { bottom: { style: 'medium', color: { argb: BLUE } } };
  });

  const now = info.now.getTime();
  cards.forEach((card, index) => {
    const row = sheet.getRow(6 + index);
    row.height = 24;
    const tat = jobCardTat(card, now);
    const status = card.jobFinalStatus || card.status;
    const values: (string | number | Date)[] = [
      card.jobCardReference,
      card.appointmentReference ?? '—',
      card.customerName ?? '',
      card.customerContact ?? '',
      card.customerType ?? '',
      status,
      card.finalStatus ?? '',
      card.finalStatusReason ?? '',
      card.technicianName ?? '',
      new Date(card.createdAt),
      new Date(card.updatedAt),
      `${tat.finished ? '✓ ' : '● '}${tat.text}${tat.finished ? ' (final)' : ''}`,
      tat.wholeHours,
      tat.finished ? `${tat.band.label} (finished)` : tat.band.label,
      Number(card.totalCost) || 0,
      Number(card.serviceCharge) || 0,
      Number(card.grandTotal) || 0,
    ];
    values.forEach((value, i) => {
      const cell = row.getCell(i + 1);
      cell.value = value;
      cell.font = { size: 11, color: { argb: NAVY } };
      cell.alignment = {
        vertical: 'middle',
        indent: 1,
        horizontal: COLUMNS[i].right ? 'right' : 'left',
      };
      cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
    });
    for (const i of [1, 2]) row.getCell(i).font = { size: 11, bold: true, color: { argb: BLUE } };
    row.getCell(3).font = { size: 11, bold: true, color: { argb: NAVY } };
    row.getCell(10).numFmt = 'dd mmm yyyy hh:mm';
    row.getCell(11).numFmt = 'dd mmm yyyy hh:mm';
    for (const i of [15, 16, 17]) row.getCell(i).numFmt = '#,##0.00';
    const paint = (i: number, p: { bg: string; fg: string }, bold = true) => {
      const cell = row.getCell(i);
      cell.fill = fill(p.bg);
      cell.font = { size: 11, bold, color: { argb: p.fg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    };
    if (card.customerType) paint(5, card.customerType === 'B2C' ? PILL.b2c : PILL.b2b);
    paint(
      6,
      ['Repair Completed', 'Completed'].includes(status)
        ? PILL.done
        : ['BER', 'Rejected', 'Cancelled'].includes(status)
          ? PILL.bad
          : PILL.wip,
    );
    if (card.finalStatus) paint(7, PILL.done);
    const pill = tat.finished ? PILL.c : PILL[tat.band.key];
    paint(12, pill);
    paint(13, pill, false);
    paint(14, pill);
  });

  const last = 5 + cards.length;
  sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(last, 5), column: width } };
  const totals = sheet.getRow(last + 1);
  totals.height = 26;
  totals.getCell(1).value = 'Total';
  for (const col of [15, 16, 17]) {
    const letter = String.fromCharCode(64 + col);
    totals.getCell(col).value = { formula: `SUBTOTAL(109,${letter}6:${letter}${last})` } as never;
    totals.getCell(col).numFmt = '#,##0.00';
  }
  for (let c = 1; c <= width; c++) {
    const cell = totals.getCell(c);
    cell.font = { bold: true, size: 11, color: { argb: NAVY } };
    cell.fill = fill('FFF1F7FD');
    cell.border = { top: { style: 'medium', color: { argb: BLUE } } };
    cell.alignment = {
      vertical: 'middle',
      indent: c >= 15 ? 0 : 1,
      horizontal: c >= 15 ? 'right' : 'left',
    };
  }

  const legend = last + 3;
  sheet.getCell(legend, 1).value = 'TAT colours';
  sheet.getCell(legend, 1).font = { bold: true, size: 11, color: { argb: BLUE } };
  (
    [
      ['g', '● Green', 'Up to 72 hours'],
      ['y', '● Yellow', '72 hours to 5 days'],
      ['a', '● Amber', '5 to 7 days'],
      ['r', '● Red', 'More than 7 days'],
      ['c', '✓ Grey', 'Finished: final TAT, no longer counting'],
    ] as const
  ).forEach(([key, name, text], i) => {
    const label = sheet.getCell(legend + 1 + i, 1);
    label.value = name;
    label.fill = fill(PILL[key].bg);
    label.font = { bold: true, color: { argb: PILL[key].fg } };
    label.alignment = { indent: 1 };
    sheet.getCell(legend + 1 + i, 2).value = text;
    sheet.getCell(legend + 1 + i, 2).font = { color: { argb: 'FF4D5B70' } };
  });

  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return Buffer.from(await dayFirst(workbook).xlsx.writeBuffer());
}
