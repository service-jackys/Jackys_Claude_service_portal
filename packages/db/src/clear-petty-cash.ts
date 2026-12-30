import 'dotenv/config';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { deleteAttachmentFile } from '../../../apps/api/src/attachments/storage.js';
import { createDbPool } from './client.js';

// Removes the petty cash test entries and their uploaded files (receipts, signed scans).
// Keeps the float, alert level, custodian, categories and role permissions, and touches nothing else.
//
//   npm run db:clear-petty-cash                          shows what would be removed (writes nothing)
//   npm run db:clear-petty-cash -- --apply --confirm <db>  removes it

const TABLES = ['petty_cash_files', 'petty_cash_expenses', 'petty_cash_vouchers'];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const pool = createDbPool();
  const client = await pool.connect();
  try {
    const dbName = (await client.query<{ n: string }>('SELECT current_database() AS n')).rows[0].n;
    await client.query('BEGIN');
    const counts: Record<string, number> = {};
    for (const table of TABLES)
      counts[table] = Number(
        (await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`)).rows[0].n,
      );
    const keys = (
      await client.query<{ key: string }>(
        `SELECT storage_key AS key FROM petty_cash_files
         UNION ALL
         SELECT scan_storage_key FROM petty_cash_vouchers WHERE scan_storage_key IS NOT NULL`,
      )
    ).rows.map((row) => row.key);
    const dir = path.resolve(process.env.ATTACHMENT_STORAGE_DIR || 'storage/attachments');
    const onDisk = keys.filter((key) => existsSync(path.join(dir, key))).length;
    console.log(`Database: ${dbName}`);
    console.table(counts);
    console.log(`Uploaded files: ${keys.length} recorded, ${onDisk} found in ${dir}`);
    console.log('Kept: petty cash settings, categories, role permissions, and all other modules.');
    if (!apply) {
      console.log(
        '\nDRY RUN: nothing was removed. Add --apply --confirm <database name> to remove the rows above.',
      );
      await client.query('ROLLBACK');
      return;
    }
    if (arg('confirm') !== dbName)
      throw new Error(
        `Refusing to clear: pass --confirm ${dbName} to confirm this is the database you mean.`,
      );
    // CASCADE is not used on purpose: it must never reach a table outside this list.
    await client.query(`TRUNCATE TABLE ${TABLES.join(', ')} RESTART IDENTITY`);
    await client.query(
      `DELETE FROM audit_events WHERE target_type IN ('petty_cash_expense', 'petty_cash_voucher')`,
    );
    await client.query('COMMIT');
    for (const key of keys) await deleteAttachmentFile(key);
    console.log('\nPetty cash test data cleared.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`\nClear failed: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
