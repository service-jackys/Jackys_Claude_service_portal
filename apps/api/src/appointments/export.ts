import ExcelJS from 'exceljs';
import type { AppointmentRecord } from '../../../../packages/db/src/appointments.js';
import { BLUE, LINE, NAVY, PALE, PILL, fill, tatBetween } from '../job-cards/export.js';
import { dayFirst } from '../day-first.js';

// Excel export of the Schedules appointment list, in the portal's look (modification #353).
// TAT: from the time the appointment was booked; it stops when the appointment is Completed
// or Cancelled (closedAt, else updatedAt). Same colour bands as the Service job cards list.

export function appointmentTat(appointment: AppointmentRecord, now: number) {
  const finished = appointment.status === 'Completed' || appointment.status === 'Cancelled';
  return tatBetween(
    appointment.createdAt,
    appointment.closedAt ?? appointment.updatedAt,
    finished,
    now,
  );
}

const COLUMNS: { label: string; width: number; tat?: boolean }[] = [
  { label: 'Appointment', width: 18 },
  { label: 'Customer', width: 38 },
  { label: 'Contact', width: 16 },
  { label: 'Customer type', width: 17 },
  { label: 'Date', width: 14 },
  { label: 'Technician', width: 18 },
  { label: 'Status', width: 14 },
  { label: 'Region', width: 14 },
  { label: 'Branch / school', width: 32 },
  { label: 'Item', width: 26 },
  { label: 'Fault', width: 36 },
  { label: 'Warranty', width: 14 },
  { label: 'Created', width: 21 },
  { label: 'TAT (days + hours)', width: 21, tat: true },
  { label: 'TAT (hours)', width: 13, tat: true },
  { label: 'TAT band', width: 19, tat: true },
];

export async function buildAppointmentsWorkbook(
  appointments: AppointmentRecord[],
  info: { filter: string; total: number; now: Date },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Jacky's Service Portal";
  const sheet = workbook.addWorksheet('Appointments', {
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
  banner(1, 'Schedules: appointments', { size: 20, bold: true, color: { argb: NAVY } }, 36);
  banner(2, 'Review scheduled service visits and update their operations status.', {
    size: 11,
    color: { argb: 'FF4D5B70' },
  });
  const stamp = info.now.toLocaleString('en-GB', {
    timeZone: 'Asia/Dubai',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const shown =
    info.total > appointments.length
      ? `${appointments.length} of ${info.total} appointments`
      : `${appointments.length} appointments`;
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
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    cell.border = { bottom: { style: 'medium', color: { argb: BLUE } } };
  });

  const now = info.now.getTime();
  appointments.forEach((appointment, index) => {
    const row = sheet.getRow(6 + index);
    row.height = 24;
    const tat = appointmentTat(appointment, now);
    const values: (string | number | Date)[] = [
      appointment.appointmentReference,
      appointment.customerName ?? '',
      appointment.contactNumber ?? '',
      appointment.customerType ?? '',
      appointment.appointmentDate,
      appointment.technicianName ?? 'Unassigned',
      appointment.status,
      appointment.region ?? '',
      appointment.b2bBranchSchool ?? '',
      [appointment.brand, appointment.model].filter(Boolean).join(' '),
      appointment.faultDescription ?? '',
      appointment.jobWarranty ?? '',
      new Date(appointment.createdAt),
      `${tat.finished ? '✓ ' : '● '}${tat.text}${tat.finished ? ' (final)' : ''}`,
      tat.wholeHours,
      tat.finished ? `${tat.band.label} (finished)` : tat.band.label,
    ];
    values.forEach((value, i) => {
      const cell = row.getCell(i + 1);
      cell.value = value;
      cell.font = { size: 11, color: { argb: NAVY } };
      cell.alignment = { vertical: 'middle', indent: 1, horizontal: 'left' };
      cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
    });
    row.getCell(1).font = { size: 11, bold: true, color: { argb: BLUE } };
    row.getCell(2).font = { size: 11, bold: true, color: { argb: NAVY } };
    row.getCell(13).numFmt = 'dd mmm yyyy hh:mm';
    const paint = (i: number, p: { bg: string; fg: string }, bold = true) => {
      const cell = row.getCell(i);
      cell.fill = fill(p.bg);
      cell.font = { size: 11, bold, color: { argb: p.fg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    };
    if (appointment.customerType)
      paint(4, appointment.customerType === 'B2C' ? PILL.b2c : PILL.b2b);
    paint(
      7,
      appointment.status === 'Completed'
        ? PILL.done
        : appointment.status === 'Cancelled'
          ? PILL.bad
          : PILL.wip,
    );
    const pill = tat.finished ? PILL.c : PILL[tat.band.key];
    paint(14, pill);
    paint(15, pill, false);
    paint(16, pill);
  });

  const last = 5 + appointments.length;
  sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(last, 5), column: width } };

  const legend = last + 2;
  sheet.getCell(legend, 1).value = 'TAT colours';
  sheet.getCell(legend, 1).font = { bold: true, size: 11, color: { argb: BLUE } };
  (
    [
      ['g', '● Green', 'Up to 72 hours since booking'],
      ['y', '● Yellow', '72 hours to 5 days'],
      ['a', '● Amber', '5 to 7 days'],
      ['r', '● Red', 'More than 7 days'],
      ['c', '✓ Grey', 'Completed or Cancelled: final TAT, no longer counting'],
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
