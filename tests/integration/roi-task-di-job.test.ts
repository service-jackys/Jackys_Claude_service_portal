import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createRoiService } from '../../apps/api/src/roi-tasks/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

const authFor = (profileId: string, permissions: string[]): ApplicationAuth => ({
  provider: 'local',
  subject: profileId,
  email: `di-${profileId}@example.test`,
  displayName: `DI User ${profileId}`,
  profileId,
  roles: ['user'],
  permissions,
});

test(
  'A task can follow up a Delivery & Installation job (modification #370)',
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
    const service = createRoiService(pool);
    const tag = randomUUID().slice(0, 8);
    const ref = `DIJ-2099-${String(Math.floor(Math.random() * 99999)).padStart(5, '0')}`;
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'DI user') RETURNING id`,
        [`di-${tag}@example.test`],
      );
      const me = profile.rows[0].id;
      const job = await pool.query<{ id: string }>(
        `INSERT INTO di_jobs (reference, service_date, customer_name)
         VALUES ($1, '2099-01-05', 'GEMS Founders School') RETURNING id`,
        [ref],
      );
      const id = job.rows[0].id;

      const allowed = authFor(me, ['tasks.use', 'di_jobs.read']);
      const task = await service.create(allowed, {
        title: 'Follow up installation sign-off',
        recordType: 'di_job',
        recordId: id,
      });
      assert.equal(task.recordType, 'di_job');
      assert.equal(task.recordId, id);
      assert.equal(task.recordLabel, `${ref} · GEMS Founders School`);

      const byRecord = await service.list(allowed, { recordType: 'di_job', recordId: id });
      assert.deepEqual(
        byRecord.map((t) => t.id),
        [task.id],
      );

      // Needs the D+I read permission, and an unknown job is rejected.
      await assert.rejects(
        service.create(authFor(me, ['tasks.use']), {
          title: 'x',
          recordType: 'di_job',
          recordId: id,
        }),
        /cannot open that record/,
      );
      await assert.rejects(
        service.create(allowed, { title: 'x', recordType: 'di_job', recordId: '999999999' }),
      );
    } finally {
      await pool.query(`DELETE FROM roi_tasks WHERE record_type = 'di_job'`);
      await pool.query(`DELETE FROM di_jobs WHERE reference LIKE 'DIJ-2099-%'`);
      await pool.end();
    }
  },
);
