import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createNotificationService,
  createPushScheduler,
} from '../../apps/api/src/notifications/service.js';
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
      const endpoint = `https://push.example.test/${randomUUID()}`;
      await service.subscribe(
        auth,
        {
          endpoint,
          keys: { p256dh: 'p'.repeat(60), auth: 'a'.repeat(20) },
        },
        'test',
      );
      // The browser counts as "on" only for the person it is registered to
      assert.equal((await service.status(auth, { endpoint })).registered, true);
      const other = { ...auth, profileId: '0' };
      assert.equal((await service.status(other, { endpoint })).registered, false);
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

test('Pop-up checks: soon after a save, grouped, one at a time', async () => {
  let runs = 0;
  let running = 0;
  const nudge = createPushScheduler(
    async () => {
      assert.equal(++running, 1);
      runs += 1;
      await new Promise((done) => setTimeout(done, 40));
      running -= 1;
    },
    10,
    20,
  );
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  // The timers do not keep the process alive on their own.
  const hold = setTimeout(() => {}, 1000);
  nudge();
  nudge();
  nudge();
  await wait(25);
  assert.equal(runs, 1);
  nudge(); // arrives while the first check is running
  await wait(150);
  assert.equal(runs, 2);
  clearTimeout(hold);
});
