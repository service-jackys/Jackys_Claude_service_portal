import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createNotificationService } from '../../apps/api/src/notifications/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Notifications: clear all keeps waiting work, pop-ups go out once for new items only',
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
    const keys = [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY];
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
    process.env.VAPID_PRIVATE_KEY = 'test-private-key';
    const pool = createDbPool(databaseUrl);
    const sent: { title: string; tag: string; link?: string }[] = [];
    const service = createNotificationService(pool, async (_browser, message) => {
      sent.push(message);
      return 'ok';
    });
    let profileId = '';
    let voucherId = '';
    const month = '2033-05-01';
    try {
      const profile = await pool.query<{ id: string; email: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Bell tester') RETURNING id, email`,
        [`bell-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      // Checker: a submitted voucher waits for this person
      await pool.query(
        `INSERT INTO profile_roles (profile_id, role_id)
         SELECT $1, rp.role_id FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
          WHERE p.code = 'petty_cash.check' LIMIT 1`,
        [profileId],
      );
      const auth: ApplicationAuth = {
        provider: 'local',
        subject: profileId,
        email: profile.rows[0].email,
        displayName: 'Bell tester',
        profileId,
        roles: ['user'],
        permissions: ['petty_cash.check', 'petty_cash.read'],
      };
      await service.subscribe(
        auth,
        {
          endpoint: `https://push.example.test/${randomUUID()}`,
          keys: { p256dh: 'p'.repeat(60), auth: 'a'.repeat(20) },
        },
        'test',
      );
      await service.pushNewItems();
      const before = sent.length;

      const voucher = await pool.query<{ id: string }>(
        `INSERT INTO petty_cash_vouchers (period_month, seq, voucher_no, status, float_amount, submitted_at)
         VALUES ($1, 1, $2, 'submitted', 3000, now()) RETURNING id`,
        [month, `PC-TEST-${randomUUID().slice(0, 8)}`],
      );
      voucherId = voucher.rows[0].id;
      await service.pushNewItems();
      const mine = sent.slice(before).filter((m) => m.tag === `petty-step:${voucherId}:submitted`);
      assert.equal(mine.length, 1);
      assert.match(mine[0].title, /waiting for you/);
      assert.equal(mine[0].link, 'petty-cash');
      await service.pushNewItems();
      assert.equal(sent.filter((m) => m.tag === `petty-step:${voucherId}:submitted`).length, 1);

      // Clear all never hides work waiting for you
      const cleared = await service.clear(auth);
      assert.ok(cleared.items.some((i) => i.id === `petty-step:${voucherId}:submitted`));
      assert.ok(cleared.items.every((i) => i.level === 'attention'));

      // For someone only watching, the same item can be cleared, for them only
      const watcher = { ...auth, permissions: ['petty_cash.read'] };
      await pool.query(`DELETE FROM notification_dismissals WHERE profile_id = $1`, [profileId]);
      assert.ok((await service.list(watcher)).items.some((i) => i.id.includes(voucherId)));
      assert.ok(!(await service.clear(watcher)).items.some((i) => i.id.includes(voucherId)));
    } finally {
      if (voucherId) await pool.query(`DELETE FROM petty_cash_vouchers WHERE id = $1`, [voucherId]);
      if (profileId) await pool.query(`DELETE FROM profiles WHERE id = $1`, [profileId]);
      [process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY] = keys;
      for (const name of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'])
        if (process.env[name] === 'undefined') delete process.env[name];
      await pool.end();
    }
  },
);
