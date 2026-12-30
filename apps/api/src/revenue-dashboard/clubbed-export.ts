import ExcelJS from 'exceljs';
import type { ClubbedJobs } from './clubbed-jobs.js';
import { dayFirst } from '../day-first.js';
import { hideWorkbookWording } from './wording.js';

// "Download this view" of the Clubbed jobs report: one row per salesman per clubbed invoice, so
// finance can filter or pivot by salesman, month or invoice. Invoice columns repeat on each row.

const MONEY = '#,##0.00;[Red]-#,##0.00';
const FONT = 'Arial';

export async function buildClubbedJobsWorkbook(
  data: ClubbedJobs,
  filterText: string,
  fileName: string,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Clubbed jobs', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.getCell('A1').value = 'Clubbed jobs';
  ws.getCell('A1').font = { name: FONT, size: 14, bold: true };
  ws.getCell('A2').value = fileName ? `Source: ${fileName} | ${filterText}` : filterText;
  ws.getCell('A2').font = { name: FONT, size: 10, color: { argb: 'FF5B6B80' } };
  const header = [
    'Invoice',
    'Date',
    'Customer',
    'Job type',
    'Salesman',
    'Own lines',
    'Shared charge (his share)',
    'Credited total',
    'Invoice revenue',
    'Shared charge (invoice)',
  ];
  const widths = [14, 12, 30, 12, 26, 14, 22, 16, 16, 20];
  const headRow = ws.getRow(4);
  header.forEach((h, i) => {
    const c = headRow.getCell(i + 1);
    c.value = h;
    c.font = { name: FONT, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10233F' } };
    ws.getColumn(i + 1).width = widths[i]!;
  });
  let r = 5;
  for (const inv of data.invoices) {
    for (const s of inv.salesmen) {
      const row = ws.getRow(r++);
      row.values = [
        inv.invoice,
        inv.date ?? '',
        inv.customer ?? '',
        inv.jobTypes.join(' / '),
        s.salesPerson,
        s.ownLines,
        s.share,
        s.credited,
        inv.revenue,
        inv.shared,
      ];
      row.eachCell((c, n) => {
        c.font = { name: FONT, size: 10 };
        if (n >= 6) c.numFmt = MONEY;
      });
    }
  }
  const total = ws.getRow(r + 1);
  total.getCell(1).value =
    `Total, ${data.totals.invoices} clubbed invoice${data.totals.invoices === 1 ? '' : 's'}`;
  total.getCell(7).value = { formula: `SUM(G5:G${Math.max(5, r - 1)})` };
  total.getCell(8).value = { formula: `SUM(H5:H${Math.max(5, r - 1)})` };
  total.eachCell((c, n) => {
    c.font = { name: FONT, bold: true };
    if (n >= 6) c.numFmt = MONEY;
  });
  ws.autoFilter = { from: 'A4', to: `J${Math.max(5, r - 1)}` };
  if (!fileName) hideWorkbookWording(wb);
  return Buffer.from(await dayFirst(wb).xlsx.writeBuffer());
}
