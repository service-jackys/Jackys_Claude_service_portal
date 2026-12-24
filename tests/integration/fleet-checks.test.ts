import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createFleetService } from '../../apps/api/src/fleet/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Fleet: a driver checks only the vehicle he has today; faults, cost and export follow',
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
    const login = async (name: string, permissions: string[]): Promise<ApplicationAuth> => {
      const row = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, $2) RETURNING id`,
        [`fleet-${randomUUID()}@example.test`, name],
      );
      const profileId = row.rows[0].id;
      return {
        provider: 'local',
        subject: profileId,
        email: 'x@example.test',
        displayName: name,
        profileId,
        roles: [],
        permissions,
      };
    };
    try {
      const office = await login('Office', ['*']);
      const main = await login('Main', ['fleet.check']);
      const cover = await login('Cover', ['fleet.check']);
      const mainDriver = await service.saveDriver(office, null, {
        name: `Main ${tag}`,
        profileId: main.profileId,
      });
      const coverDriver = await service.saveDriver(office, null, {
        name: `Cover ${tag}`,
        profileId: cover.profileId,
      });
      driverIds.push(mainDriver!.id, coverDriver!.id);
      await assert.rejects(
        service.saveDriver(office, null, { name: `Third ${tag}`, profileId: main.profileId }),
        /already linked/,
      );
      vehicleId = (await service.saveVehicle(office, null, {
        plateNo: `C ${tag}`,
        currentKm: 1000,
        mainDriverId: mainDriver!.id,
      }))!.id;
      const mine = async (auth: ApplicationAuth) =>
        (await service.checkList(auth)).vehicles.map((v) => v.id);
      assert.deepEqual(await mine(main), [vehicleId]);
      assert.deepEqual(await mine(cover), []);

      const check = {
        vehicleId,
        km: '1200',
        tyres: 'good',
        lightsBrakes: 'good',
        fluids: 'good',
        ac: 'not_cooling',
        comment: 'weak in the afternoon',
      };
      await assert.rejects(service.addCheck(cover, check, undefined), /not yours/);
      await assert.rejects(
        service.addCheck(main, { ...check, km: '900' }, undefined),
        /last reading/,
      );
      await service.addCheck(main, check, undefined);

      const after = await service.overview();
      assert.equal(after.vehicles.find((v) => v.id === vehicleId)!.currentKm, 1200);
      assert.ok(
        after.doNext.some((d) => d.vehicleId === vehicleId && /AC not cooling/.test(d.text)),
      );
      assert.equal((await service.vehicle(vehicleId)).checks.length, 1);

      // A temporary change takes the vehicle from the main driver for those days.
      await service.addChange(office, {
        vehicleId,
        driverId: coverDriver!.id,
        startsOn: '2026-12-24',
        endsOn: '2026-12-24',
      });
      assert.deepEqual(await mine(main), []);
      assert.deepEqual(await mine(cover), [vehicleId]);

      await service.addService(office, vehicleId, {
        servicedOn: '2026-12-01',
        workDone: 'Battery',
        cost: '350',
      });
      await service.addFine(
        office,
        { vehicleId, finedOn: '2026-12-02', violation: 'Parking', amount: '200' },
        undefined,
      );
      const costs = (await service.overview()).vehicles.find((v) => v.id === vehicleId)!.costs;
      assert.equal(costs.total, 550);

      const book = new ExcelJS.Workbook();
      await book.xlsx.load((await service.exportWorkbook()) as unknown as ArrayBuffer);
      assert.deepEqual(
        book.worksheets.map((w) => w.name),
        ['Vehicles', 'Service history', 'Fines', 'Drivers', 'Driver changes', 'Weekly checks'],
      );
    } finally {
      if (vehicleId) await pool.query('DELETE FROM fleet_vehicles WHERE id = $1', [vehicleId]);
      if (driverIds.length)
        await pool.query('DELETE FROM fleet_drivers WHERE id = ANY($1)', [driverIds]);
      await pool.end();
    }
  },
);
