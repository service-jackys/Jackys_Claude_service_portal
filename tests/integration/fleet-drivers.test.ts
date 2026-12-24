import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createFleetService } from '../../apps/api/src/fleet/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Fleet: temporary drivers and fines follow who had the vehicle on the day',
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
    const service = createFleetService(pool, () => '2026-12-24');
    const tag = randomUUID().slice(0, 8);
    let vehicleId = '';
    const driverIds: string[] = [];
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Fleet tester') RETURNING id`,
        [`fleet-${randomUUID()}@example.test`],
      );
      const auth: ApplicationAuth = {
        provider: 'local',
        subject: profile.rows[0].id,
        email: 'fleet@example.test',
        displayName: 'Fleet tester',
        profileId: profile.rows[0].id,
        roles: ['admin'],
        permissions: ['*'],
      };
      const main = await service.saveDriver(auth, null, {
        name: `Main ${tag}`,
        licenceExpiry: '2027-01-30',
      });
      const cover = await service.saveDriver(auth, null, { name: `Cover ${tag}` });
      driverIds.push(main!.id, cover!.id);
      await assert.rejects(
        service.saveDriver(auth, null, { name: `main ${tag}` }),
        /already exists/,
      );
      vehicleId = (await service.saveVehicle(auth, null, {
        plateNo: `T ${tag}`,
        mainDriverId: main!.id,
      }))!.id;

      const change = {
        vehicleId,
        driverId: cover!.id,
        startsOn: '2026-11-01',
        endsOn: '2026-11-30',
      };
      await service.addChange(auth, change);
      await assert.rejects(
        service.addChange(auth, { ...change, startsOn: '2026-11-30', endsOn: '2026-12-02' }),
        /already has this vehicle/,
      );
      await assert.rejects(
        service.addChange(auth, { ...change, startsOn: '2026-12-05', endsOn: '2026-12-01' }),
        /before the From date/,
      );
      const list = await service.drivers();
      const listed = list.drivers.find((d) => d.id === main!.id)!;
      assert.equal(listed.status.label, 'Expires in 37 days');
      assert.equal(listed.vehicles[0].id, vehicleId);

      const fine = { vehicleId, violation: 'Speeding', amount: '600' };
      const during = await service.addFine(
        auth,
        { ...fine, finedOn: '2026-11-12', finedTime: '14:20' },
        undefined,
      );
      const after = await service.addFine(auth, { ...fine, finedOn: '2026-12-10' }, undefined);
      const mine = async (id: string) => (await service.fines()).fines.find((f) => f.id === id)!;
      assert.equal((await mine(during.id)).driverName, `Cover ${tag}`);
      assert.equal((await mine(after.id)).driverName, `Main ${tag}`);
      await assert.rejects(
        service.addFine(auth, { ...fine, finedOn: '2026-12-25' }, undefined),
        /future/,
      );

      await assert.rejects(service.payFine(auth, during.id), /Confirm the driver first/);
      await service.confirmFine(auth, during.id, { driverId: main!.id });
      assert.equal((await mine(during.id)).driverName, `Main ${tag}`);
      await assert.rejects(service.removeFine(auth, during.id), /Only an open fine/);
      assert.equal((await service.overview()).totals.openFines >= 2, true);
      await service.payFine(auth, during.id);
      assert.equal((await mine(during.id)).status, 'paid');
      await service.removeFine(auth, after.id);
    } finally {
      // Deleting the vehicle removes its changes and fines; the drivers are free after that.
      if (vehicleId) await pool.query('DELETE FROM fleet_vehicles WHERE id = $1', [vehicleId]);
      if (driverIds.length)
        await pool.query('DELETE FROM fleet_drivers WHERE id = ANY($1)', [driverIds]);
      await pool.end();
    }
  },
);
