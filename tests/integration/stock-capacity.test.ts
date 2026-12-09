import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createStockMasterService } from '../../apps/api/src/stock-master/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';
import {
  recalculateCapacity,
  upsertStockMaster,
  type StockItem,
} from '../../packages/db/src/stock-master.js';

const databaseUrl = process.env.DATABASE_URL;

const item = (
  code: string,
  desc: string,
  group: string,
  sub = 'FRIDGE DOUBLE DOOR',
): StockItem => ({
  itemCode: code,
  itemDesc: desc,
  mainGroup: 'MDA',
  groupName: group,
  subGroup: sub,
  brand: 'TEST',
});

test(
  'stock upload fills fridge litres, keeps typed values and recalculates the rest',
  { skip: !databaseUrl, concurrency: false },
  async (context) => {
    try {
      await migrate();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
        context.skip('PostgreSQL is not available');
        return;
      }
      throw error;
    }
    const pool = createDbPool(databaseUrl);
    const suffix = randomUUID().slice(0, 8).toUpperCase();
    const codes = {
      a: `CAP-A-${suffix}`,
      b: `CAP-B-${suffix}`,
      c: `CAP-C-${suffix}`,
      w: `CAP-W-${suffix}`,
    };
    let profileId = '';
    try {
      profileId = (
        await pool.query<{ id: string }>(
          `INSERT INTO profiles (email, display_name) VALUES ($1, 'Capacity test') RETURNING id::text AS id`,
          [`capacity-${suffix}@example.test`],
        )
      ).rows[0].id;
      const client = await pool.connect();
      try {
        const run = async (items: StockItem[]) =>
          upsertStockMaster(client, {
            fileName: 'cap.xlsx',
            fileSha256: randomUUID(),
            rowCount: items.length,
            items: new Map(items.map((i) => [i.itemCode.toUpperCase(), i])),
            uploadedBy: null,
          });
        await run([
          item(codes.a, 'TEST FRIDGE / 561 LTRS SIDE BY SIDE', 'FRIDGE'),
          item(codes.b, 'TEST FRIDGE / 2 DOOR, SILVER', 'FRIDGE'),
          item(codes.c, 'TEST CHEST FREEZER 300L', 'FREEZER', 'FREEZER - CHEST'),
          item(codes.w, 'TEST WASHER 8KG 1400 RPM 20L', 'WASHING MACHINE', 'WASHER'),
        ]);
        const read = async (code: string) =>
          (
            await client.query<{ litres: number | null; source: string | null }>(
              `SELECT capacity_litres::float8 AS litres, capacity_source AS source
                 FROM stock_master WHERE item_code = $1`,
              [code],
            )
          ).rows[0];
        assert.deepEqual(await read(codes.a), { litres: 561, source: 'description' });
        assert.deepEqual(await read(codes.b), { litres: 400, source: 'default' });
        assert.deepEqual(await read(codes.c), { litres: 300, source: 'description' });
        // Not a fridge or freezer: no capacity.
        assert.deepEqual(await read(codes.w), { litres: null, source: null });

        // A typed value survives the next upload; the others follow the file.
        const service = createStockMasterService(pool);
        const typed = await service.capacitySet(codes.b, { litres: 650 }, profileId);
        assert.equal(typed.capacitySource, 'manual');
        await run([
          item(codes.a, 'TEST FRIDGE / 500 LTRS SIDE BY SIDE', 'FRIDGE'),
          item(codes.b, 'TEST FRIDGE / 2 DOOR, SILVER', 'FRIDGE'),
        ]);
        assert.deepEqual(await read(codes.a), { litres: 500, source: 'description' });
        assert.deepEqual(await read(codes.b), { litres: 650, source: 'manual' });

        // Clearing the typed value works it out from the description again.
        const cleared = await service.capacitySet(codes.b, { litres: null }, profileId);
        assert.equal(cleared.capacitySource, 'default');
        assert.equal(cleared.capacityLitres, 400);

        // The button fixes rows stored before the column existed.
        await client.query(
          `UPDATE stock_master SET capacity_litres = NULL, capacity_source = NULL WHERE item_code = $1`,
          [codes.a],
        );
        const result = await recalculateCapacity(client);
        assert.ok(result.changed >= 1);
        assert.deepEqual(await read(codes.a), { litres: 500, source: 'description' });

        // Download list (#376): the Excel has the shown rows, the litres, the source and the size group.
        const file = await service.capacityDownload({ filter: 'all', q: suffix }, profileId);
        assert.match(file.fileName, /^Fridge_capacity_\d{4}-\d{2}-\d{2}\.xlsx$/);
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(file.buffer as never);
        const sheet = book.getWorksheet('Fridge capacity')!;
        const header = (sheet.getRow(1).values as unknown[]).slice(1).map(String);
        assert.deepEqual(header.slice(0, 7), [
          'Item Code',
          'Item Desc',
          'Group',
          'Sub Group',
          'Brand',
          'Litres',
          'Source',
        ]);
        assert.match(header[7]!, /^Size group \(cut-off \d+ L\)$/);
        const cut = Number(/(\d+) L/.exec(header[7]!)![1]);
        const byCode = new Map<string, unknown[]>();
        sheet.eachRow((row, i) => {
          if (i > 1) {
            const values = (row.values as unknown[]).slice(1);
            byCode.set(String(values[0]), values);
          }
        });
        assert.equal(byCode.size, 3, 'the two fridges and the freezer; the washer is not listed');
        assert.equal(byCode.get(codes.a)![5], 500);
        assert.equal(byCode.get(codes.a)![7], 500 > cut ? `Over ${cut} L` : `${cut} L and under`);
        assert.equal(byCode.get(codes.b)![6], 'Default 400 (review)');
        // The filter applies: only the default-source rows.
        const onlyDefault = await service.capacityDownload(
          { filter: 'default', q: suffix },
          profileId,
        );
        const book2 = new ExcelJS.Workbook();
        await book2.xlsx.load(onlyDefault.buffer as never);
        assert.equal(book2.getWorksheet('Fridge capacity')!.rowCount, 2);
        // Nothing to download is refused with a clear message.
        await assert.rejects(
          () => service.capacityDownload({ filter: 'manual', q: suffix }, profileId),
          /No fridges or freezers match/,
        );

        // Not a fridge: refused.
        await assert.rejects(() => service.capacitySet(codes.w, { litres: 100 }, profileId));
        const list = await service.capacityList({ filter: 'default', q: suffix });
        assert.deepEqual(
          list.items.map((row) => row.itemCode),
          [codes.b],
        );
        // Size group at the cut-off (500 by default; missing litres count as 400, so small).
        const small = await service.capacityList({ filter: 'default', q: suffix, size: 'small' });
        assert.deepEqual(
          small.items.map((row) => row.itemCode),
          [codes.b],
        );
        assert.equal(small.cutoff, 500);
        const large = await service.capacityList({ filter: 'default', q: suffix, size: 'large' });
        assert.equal(large.items.length, 0);
      } finally {
        client.release();
      }
    } finally {
      await pool.query(`DELETE FROM stock_master WHERE item_code LIKE $1`, [`CAP-_-${suffix}`]);
      if (profileId) {
        await pool.query(`DELETE FROM audit_events WHERE actor_profile_id = $1::bigint`, [
          profileId,
        ]);
        await pool.query(`DELETE FROM profiles WHERE id = $1::bigint`, [profileId]);
      }
      await pool.end();
    }
  },
);
