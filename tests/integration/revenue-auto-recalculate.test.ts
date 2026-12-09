import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createRevenueDashboardService } from '../../apps/api/src/revenue-dashboard/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';
import { createImportBatch } from '../../packages/db/src/revenue-dashboard.js';
import { getFridgeLogic, saveFridgeLogic } from '../../packages/db/src/revenue-rate-overrides.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'opening the dashboard recalculates once when a setting changed, and not again',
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
    const service = createRevenueDashboardService(pool);
    let profileId: string | undefined;
    let batchId: string | undefined;
    const client = await pool.connect();
    const fridgeBefore = await getFridgeLogic(client);
    const autoRuns = async () =>
      Number(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM audit_events
              WHERE action = 'revenue_dashboard.auto_recalculated' AND target_id = $1`,
            [batchId],
          )
        ).rows[0].n,
      );
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Auto recalc') RETURNING id`,
        [`auto-recalc-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      const batch = await createImportBatch(client as never, {
        kind: 'revenue',
        fileName: 'auto-recalc.xlsx',
        fileSha256: randomUUID(),
        rowCount: 0,
        totalAmount: 0,
        summary: { rates: {}, pricingRules: null },
        uploadedBy: profileId,
      });
      batchId = String(batch.id);

      await service.summary({});
      assert.equal(await autoRuns(), 1, 'first open calculates and saves the fingerprint');
      await service.summary({});
      assert.equal(await autoRuns(), 1, 'nothing changed, so no second recalculation');

      await saveFridgeLogic(
        client as never,
        { ...fridgeBefore, repriceOlder: !fridgeBefore.repriceOlder },
        profileId,
      );
      await service.summary({});
      assert.equal(await autoRuns(), 2, 'a changed setting recalculates once');
      const last = await pool.query(
        `SELECT metadata FROM audit_events
          WHERE action = 'revenue_dashboard.auto_recalculated' AND target_id = $1
          ORDER BY id DESC LIMIT 1`,
        [batchId],
      );
      assert.deepEqual(last.rows[0].metadata.changed, ['fridge']);

      // The large fridge cut-off is part of the same settings: changing it recalculates once too (#376).
      const cutBefore = (await getFridgeLogic(client)).largeLitres;
      assert.equal(cutBefore, 500, 'the saved cut-off is 500 L');
      await saveFridgeLogic(
        client as never,
        { ...(await getFridgeLogic(client)), largeLitres: 200 },
        profileId,
      );
      assert.equal((await getFridgeLogic(client)).largeLitres, 200);
      await service.summary({});
      assert.equal(await autoRuns(), 3, 'a changed cut-off recalculates once');
    } finally {
      await saveFridgeLogic(client as never, fridgeBefore, profileId ?? '').catch(() => undefined);
      if (batchId) {
        await pool.query(
          `DELETE FROM audit_events WHERE action = 'revenue_dashboard.auto_recalculated' AND target_id = $1`,
          [batchId],
        );
        await pool.query('DELETE FROM revenue_import_batches WHERE id = $1', [batchId]);
      }
      if (profileId) await pool.query('DELETE FROM profiles WHERE id = $1', [profileId]);
      client.release();
      await pool.end();
    }
  },
);
