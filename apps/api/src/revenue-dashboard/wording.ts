// Removes master workbook wording from an Excel download when the setting hides it from the user
// (modification #463). Rows and columns holding workbook figures are left out by the builders; this
// rewords the sentences that remain. Figures and formulas are never touched.
import type { Workbook } from 'exceljs';

const WORDS: [RegExp, string][] = [
  [/ \(Revenue Source sheet\)/g, ''],
  [/ \(CSIDI sheet\)/g, ''],
  [/in the master Service Dashboard workbook/g, 'in the portal'],
  [/the workbook lines priced with/g, 'priced with'],
  [/(analysis) of the uploaded workbook/gi, '$1'],
  [/ - see the "Rebuilt vs workbook" column on the Jobs sheet/g, ''],
  [/not found in the CSOSC export inside the workbook/g, 'not found in the CSOSC data'],
  [/is not in the workbook's CSOSC export/g, 'was not found'],
  [/in the workbook's CSOSC export/g, 'in the CSOSC data'],
  [/\b(new|old) master logic\b/gi, '$1 rule'],
  [/come from the workbook's live feed/g, 'come from the live feed'],
  [/ \(not changed by the new masters\)/g, ''],
  [/so the master workbook derives them/g, 'so they are derived'],
  [/read from the workbook\b/g, 'standard rates'],
  [/the workbook's/g, 'the standard'],
  [/\bworkbook\b/g, 'data'],
  [/\bWorkbook\b/g, 'Standard'],
  [/\bWORKBOOK\b/g, 'OTHER'],
];

export const plainWording = (text: string): string =>
  WORDS.reduce((out, [find, put]) => out.replace(find, put), text);

export function hideWorkbookWording(wb: Workbook): Workbook {
  wb.eachSheet((sheet) => {
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        // A merged cell repeats its master's value: change the master only.
        if (cell.isMerged && cell.master.address !== cell.address) return;
        if (typeof cell.value === 'string') {
          const next = plainWording(cell.value);
          if (next !== cell.value) cell.value = next;
        }
      });
    });
  });
  return wb;
}
