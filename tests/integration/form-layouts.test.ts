import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { createApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createLocalAuth } from '../../apps/api/src/auth/local-auth.js';
import { createFormLayoutHandlers } from '../../apps/api/src/form-layouts/routes.js';
import { createFormLayoutService } from '../../apps/api/src/form-layouts/service.js';
import { createServiceTypeHandlers } from '../../apps/api/src/service-types/routes.js';
import { createServiceTypeService } from '../../apps/api/src/service-types/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Form layouts and the notification bell answer a signed-in user over HTTP (modification #385)',
  { skip: !databaseUrl },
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
    const localAuth = createLocalAuth({}, pool);
    const auth = createApplicationAuth(pool, localAuth);
    const suffix = randomUUID().slice(0, 6);
    const adminEmail = `layout-admin-${suffix}@example.com`;
    const userEmail = `layout-user-${suffix}@example.com`;
    const password = 'Abcdefghi1!';
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const app = express();
      app.use(express.json());
      const layouts = createFormLayoutHandlers(
        createFormLayoutService(pool),
        auth.requirePermission,
        auth.requireSignedIn,
      );
      const types = createServiceTypeHandlers(
        createServiceTypeService(pool),
        auth.requirePermission,
        auth.requireSignedIn,
      );
      app.get('/api/form-layouts', ...layouts.list);
      app.put('/api/form-layouts/:page', ...layouts.set);
      app.get('/api/notifications', ...types.notifications);
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      await localAuth.createUser({ email: adminEmail, name: 'Layout Admin', password, role: 'admin' });
      await localAuth.createUser({ email: userEmail, name: 'Layout User', password, role: 'sales' });
      await pool.query(
        'UPDATE local_auth_users SET must_change_password = false WHERE email = ANY($1)',
        [[adminEmail, userEmail]],
      );
      for (const [email, role] of [
        [adminEmail, 'admin'],
        [userEmail, 'sales'],
      ]) {
        const profile = await pool.query<{ id: string }>(
          `INSERT INTO profiles (email, display_name) VALUES ($1, 'Layout test') RETURNING id`,
          [email],
        );
        await pool.query(
          `INSERT INTO profile_roles (profile_id, role_id)
           SELECT $1, id FROM roles WHERE code = $2`,
          [profile.rows[0].id, role],
        );
      }
      const token = async (email: string) => {
        const result = (await localAuth.login({ email, password })) as { token: string };
        return result.token;
      };
      const adminToken = await token(adminEmail);
      const userToken = await token(userEmail);
      const call = (path: string, bearer: string | null, init: RequestInit = {}) =>
        fetch(base + path, {
          ...init,
          headers: {
            'content-type': 'application/json',
            ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
          },
        });

      // The bell answers any signed-in person, with nothing to review for an ordinary user.
      const bell = await call('/api/notifications', userToken);
      assert.equal(bell.status, 200);
      assert.equal(((await bell.json()) as { count: number }).count, 0);
      assert.equal((await call('/api/notifications', adminToken)).status, 200);
      assert.equal((await call('/api/notifications', null)).status, 401);

      // Every signed-in person can read the layouts; the six forms are always there.
      const read = await call('/api/form-layouts', userToken);
      assert.equal(read.status, 200);
      const body = (await read.json()) as { layouts: { pageKey: string; layout: string }[] };
      assert.deepEqual(
        body.layouts.map((l) => l.pageKey),
        ['job-card', 'job-card-view', 'walk-in', 'new-request', 'quotation', 'inspection', 'di-job', 'petty-expense'],
      );

      // Only an administrator switches one, and only to a known look.
      const put = (bearer: string, layout: string) =>
        call('/api/form-layouts/inspection', bearer, {
          method: 'PUT',
          body: JSON.stringify({ layout }),
        });
      assert.equal((await put(userToken, 'focus')).status, 403);
      assert.equal((await put(adminToken, 'sideways')).status, 400);
      const switched = await put(adminToken, 'focus');
      assert.equal(switched.status, 200);
      const after = (await switched.json()) as { layouts: { pageKey: string; layout: string }[] };
      assert.equal(after.layouts.find((l) => l.pageKey === 'inspection')!.layout, 'focus');
      const unknown = await call('/api/form-layouts/payroll', adminToken, {
        method: 'PUT',
        body: JSON.stringify({ layout: 'focus' }),
      });
      assert.equal(unknown.status, 400);

      // The change is in the Activity log, and switching back leaves the starting value.
      const audit = await pool.query(
        `SELECT metadata FROM audit_events WHERE action = 'form_layout.changed' AND metadata->>'page' = 'inspection' ORDER BY id DESC LIMIT 1`,
      );
      assert.equal(audit.rows[0].metadata.to, 'focus');
      assert.equal((await put(adminToken, 'classic')).status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await pool.query('DELETE FROM local_auth_users WHERE email = ANY($1)', [
        [adminEmail, userEmail],
      ]);
      await pool.query('DELETE FROM profiles WHERE email = ANY($1)', [[adminEmail, userEmail]]);
      await pool.end();
    }
  },
);
