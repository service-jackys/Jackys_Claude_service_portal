import assert from 'node:assert/strict';
import test from 'node:test';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'notes.read, Rate card and Scenario test permissions exist and no role holds them until ticked (modification #372)',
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
    try {
      const codes = [
        'notes.read',
        'revenue_dashboard.tab_rate_card',
        'revenue_dashboard.tab_scenario',
      ];
      const found = await pool.query<{ code: string; description: string }>(
        `SELECT code, description FROM permissions WHERE code = ANY($1) ORDER BY code`,
        [codes],
      );
      assert.deepEqual(found.rows.map((r) => r.code).sort(), [...codes].sort());
      const description = (code: string) => found.rows.find((r) => r.code === code)?.description;
      assert.match(description('revenue_dashboard.tab_scenario') ?? '', /Scenario test/);
      assert.match(description('revenue_dashboard.tab_rate_card') ?? '', /Rate card/);
      const held = await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id WHERE p.code = ANY($1)`,
        [codes],
      );
      assert.equal(held.rows[0].n, '0');
    } finally {
      await pool.end();
    }
  },
);
