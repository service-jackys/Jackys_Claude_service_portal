// Who sees master workbook information on the revenue and budget pages (modification #463).
import type { Pool } from 'pg';

export type WorkbookInfo = 'all' | 'admin' | 'none';

export async function readWorkbookInfo(pool: Pool): Promise<WorkbookInfo> {
  const result = await pool.query<{ workbookInfo: WorkbookInfo }>(
    'SELECT workbook_info AS "workbookInfo" FROM revenue_display_settings WHERE id = 1',
  );
  return result.rows[0]?.workbookInfo ?? 'all';
}

export async function writeWorkbookInfo(pool: Pool, value: WorkbookInfo, profileId: string) {
  await pool.query(
    'UPDATE revenue_display_settings SET workbook_info = $1, updated_by = $2, updated_at = now() WHERE id = 1',
    [value, profileId],
  );
}
