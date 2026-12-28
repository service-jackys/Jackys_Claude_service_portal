import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createFleetService } from '../../apps/api/src/fleet/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Fleet: only the plate is required, service readings move the km on',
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
    const plate = `TEST ${randomUUID().slice(0, 8)}`;
    let vehicleId = '';
    let profileId = '';
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Fleet tester') RETURNING id`,
        [`fleet-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      const auth: ApplicationAuth = {
        provider: 'local',
        subject: profileId,
        email: 'fleet@example.test',
        displayName: 'Fleet tester',
        profileId,
        roles: ['admin'],
        permissions: ['*'],
      };

      const saved = await service.saveVehicle(auth, null, { plateNo: plate, currentKm: '' });
      vehicleId = saved!.id;
      assert.equal(saved!.currentKm, null);
      assert.equal(saved!.registrationExpiry, null);
      await assert.rejects(service.saveVehicle(auth, null, { plateNo: plate }), /already exists/);

      await assert.rejects(
        service.addService(auth, vehicleId, { servicedOn: '2026-12-25', items: ['engine_oil'] }),
        /future/,
      );
      await assert.rejects(
        service.addService(auth, vehicleId, { servicedOn: '2026-12-01' }),
        /Tick what was serviced/,
      );
      const first = await service.addService(auth, vehicleId, {
        servicedOn: '2026-11-01',
        km: '42000',
        items: ['engine_oil'],
        cost: '350.50',
      });
      assert.equal(first!.cost, 350.5);
      // An older, lower reading does not take the km back.
      await service.addService(auth, vehicleId, {
        servicedOn: '2026-05-01',
        km: 30000,
        items: ['brakes'],
      });
      const page = await service.vehicle(vehicleId);
      assert.equal(page.vehicle.currentKm, 42000);
      assert.equal(page.services[0].id, first!.id);
      assert.equal(page.vehicle.maintenance[0].nextKm, 52000);
      assert.equal(page.vehicle.maintenance[0].nextOn, '2027-05-01');

      const overview = await service.overview();
      assert.ok(overview.vehicles.some((v) => v.id === vehicleId));

      await service.removeService(auth, first!.id);
      assert.equal((await service.vehicle(vehicleId)).services.length, 1);
      await assert.rejects(
        service.addDocument(auth, vehicleId, 'mulkiya', {
          front: {
            originalname: 'x.exe',
            mimetype: 'application/x-msdownload',
            size: 4,
            buffer: Buffer.from('test'),
          },
        }),
      );
      await assert.rejects(service.vehicle('not-a-number'), /Not found/);
    } finally {
      if (vehicleId) await pool.query('DELETE FROM fleet_vehicles WHERE id = $1', [vehicleId]);
      await pool.end();
    }
  },
);
