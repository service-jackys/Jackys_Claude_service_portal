import type ExcelJS from 'exceljs';

const DAY = /^(20\d\d)-(\d\d)-(\d\d)$/;
const MOMENT = /^20\d\d-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;
const DUBAI = 4 * 3_600_000;

/**
 * Every date in an Excel download reads dd/mm/yyyy and stays a real date, so it still sorts and
 * filters. Dates the portal holds as text (2026-12-24, or a moment in time) become date cells.
 */
export function dayFirst(workbook: ExcelJS.Workbook): ExcelJS.Workbook {
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        let value = cell.value;
        if (typeof value === 'string') {
          if (DAY.test(value)) value = new Date(`${value}T00:00:00Z`);
          // Excel has no time zones: the moment is written as Dubai clock time.
          else if (MOMENT.test(value)) value = new Date(Date.parse(value) + DUBAI);
          else return;
          if (Number.isNaN(value.getTime())) return;
          cell.value = value;
        } else if (!(value instanceof Date)) return;
        const timed = value.getUTCHours() + value.getUTCMinutes() > 0;
        cell.numFmt = timed ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy';
        const column = sheet.getColumn(cell.col);
        if ((column.width ?? 0) < (timed ? 17 : 12)) column.width = timed ? 17 : 12;
      });
    });
  }
  return workbook;
}
