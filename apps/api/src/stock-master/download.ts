import ExcelJS from 'exceljs';
import type { CapacityRow, StockMasterRow } from '../../../../packages/db/src/stock-master.js';
import { dayFirst } from '../day-first.js';

/** The ERP Item Listing columns, in file order. The header text is what the
 *  upload reads, so a rebuilt file can be uploaded again as it is. */
export const STOCK_FILE_COLUMNS = [
  'Item Code',
  'Item Desc',
  'Maingrp Name',
  'Grp Name',
  'SUBGRPNAME',
  'BRANDNAME',
] as const;

/** The stock master rebuilt as an Item Listing workbook (one row per item code). */
export async function buildStockMasterWorkbook(rows: StockMasterRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Item Listing');
  sheet.columns = STOCK_FILE_COLUMNS.map((header) => ({
    header,
    key: header,
    width: header === 'Item Desc' ? 46 : 22,
  }));
  for (const row of rows) {
    sheet.addRow({
      'Item Code': row.itemCode,
      'Item Desc': row.itemDesc,
      'Maingrp Name': row.mainGroup,
      'Grp Name': row.groupName,
      SUBGRPNAME: row.subGroup,
      BRANDNAME: row.brand,
    });
  }
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10233F' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return Buffer.from(await dayFirst(workbook).xlsx.writeBuffer());
}

const CAPACITY_SOURCE_TEXT: Record<string, string> = {
  description: 'From description',
  gross: 'Gross used',
  cft: 'Cubic feet converted',
  range: 'From sub group name',
  default: 'Default 400 (review)',
  manual: 'Typed by you',
  check: 'Unusual figure (check)',
};

/** The fridge capacity list (what the Stock Master screen shows) as an Excel file, with the size group. */
export async function buildCapacityWorkbook(
  rows: CapacityRow[],
  largeLitres: number,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Fridge capacity');
  sheet.columns = [
    { header: 'Item Code', key: 'code', width: 22 },
    { header: 'Item Desc', key: 'desc', width: 56 },
    { header: 'Group', key: 'group', width: 18 },
    { header: 'Sub Group', key: 'sub', width: 26 },
    { header: 'Brand', key: 'brand', width: 18 },
    { header: 'Litres', key: 'litres', width: 10 },
    { header: 'Source', key: 'source', width: 24 },
    { header: `Size group (cut-off ${largeLitres} L)`, key: 'size', width: 26 },
  ];
  for (const row of rows) {
    const litres = row.capacityLitres;
    sheet.addRow({
      code: row.itemCode,
      desc: row.itemDesc,
      group: row.groupName,
      sub: row.subGroup,
      brand: row.brand,
      litres,
      source: CAPACITY_SOURCE_TEXT[row.capacitySource ?? ''] ?? '',
      size:
        litres === null || litres === undefined
          ? ''
          : litres > largeLitres
            ? `Over ${largeLitres} L`
            : `${largeLitres} L and under`,
    });
  }
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10233F' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: 'A1', to: 'H1' };
  return Buffer.from(await dayFirst(workbook).xlsx.writeBuffer());
}
