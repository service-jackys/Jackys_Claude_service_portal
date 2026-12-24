// Fleet part 3: the weekly check a driver (or the office for him) fills in on a phone.
import type { Pool, PoolClient } from 'pg';
import { fleetCheckSchema } from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  deleteFleetCheck,
  findFleetCheck,
  insertFleetCheck,
  listFleetChecks,
  type FleetCheck,
} from '../../../../packages/db/src/fleet-checks.js';
import {
  listFleetDriverChanges,
  listFleetDrivers,
} from '../../../../packages/db/src/fleet-drivers.js';
import { listFleetVehicles, raiseFleetKm } from '../../../../packages/db/src/fleet.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { createSignedDownloadToken, verifySignedDownloadToken } from '../attachments/signed-url.js';
import {
  deleteAttachmentFile,
  readAttachmentFile,
  saveAttachmentFile,
  validateAttachment,
} from '../attachments/storage.js';
import { FleetError, idOf, type FleetUpload } from './common.js';
import { driverOn } from './drivers-fines.js';

export function reportedProblems(check: FleetCheck): string[] {
  return [
    check.tyres === 'attention' ? 'tyres need attention' : '',
    check.lightsBrakes === 'attention' ? 'lights or brakes need attention' : '',
    check.fluids === 'low' ? 'oil or coolant low' : '',
    check.ac === 'not_cooling' ? 'AC not cooling well' : '',
  ].filter(Boolean);
}

export function withPhotoLink({ storageKey, contentType: _type, ...check }: FleetCheck) {
  if (!storageKey) return { ...check, url: null };
  const { token, expiresAt } = createSignedDownloadToken(`fleet-check-${check.id}`);
  return {
    ...check,
    url: `/api/fleet/check-files/${check.id}/download?token=${token}&expires=${expiresAt}`,
  };
}

const officeUser = (auth: ApplicationAuth) =>
  auth.permissions.includes('*') || auth.permissions.includes('fleet.write');

export function createCheckService(pool: Pool, today: () => string) {
  // The office can check any vehicle. A driver sees only the vehicle he has today: a temporary
  // change takes it from the main driver for those dates.
  const vehiclesFor = async (client: PoolClient, auth: ApplicationAuth) => {
    const now = today();
    const changes = await listFleetDriverChanges(client);
    const drivers = await listFleetDrivers(client);
    const checks = await listFleetChecks(client);
    return (await listFleetVehicles(client))
      .filter((v) => v.active)
      .map((v) => {
        const driverId = driverOn(changes, v.id, now)?.driverId ?? v.mainDriverId;
        const driver = drivers.find((d) => d.id === driverId) ?? null;
        return {
          id: v.id,
          plateNo: v.plateNo,
          bodyType: v.bodyType,
          makeModel: v.makeModel,
          currentKm: v.currentKm,
          driverId: driver?.id ?? null,
          driverName: driver?.name ?? null,
          driverProfileId: driver?.active ? driver.profileId : null,
          lastCheckedOn: checks.find((c) => c.vehicleId === v.id)?.checkedOn ?? null,
        };
      })
      .filter((v) => officeUser(auth) || v.driverProfileId === auth.profileId)
      .map(({ driverProfileId: _profile, ...v }) => v);
  };

  async function checkList(auth: ApplicationAuth) {
    const client = await pool.connect();
    try {
      return {
        today: today(),
        office: officeUser(auth),
        vehicles: await vehiclesFor(client, auth),
      };
    } finally {
      client.release();
    }
  }

  async function addCheck(auth: ApplicationAuth, body: unknown, file: FleetUpload | undefined) {
    const input = fleetCheckSchema.parse(body);
    if (file) {
      try {
        validateAttachment(file);
      } catch (error) {
        throw new FleetError('invalid', (error as Error).message);
      }
    }
    return withTransaction(pool, async (client) => {
      const vehicle = (await vehiclesFor(client, auth)).find((v) => v.id === input.vehicleId);
      if (!vehicle) throw new FleetError('not-found', 'This vehicle is not yours today.');
      if (vehicle.currentKm !== null && input.km < vehicle.currentKm)
        throw new FleetError(
          'invalid',
          `The last reading was ${vehicle.currentKm.toLocaleString('en-US')} km. Check the number.`,
        );
      const storageKey = file ? await saveAttachmentFile(file.buffer, file.mimetype) : null;
      const id = await insertFleetCheck(client, {
        ...input,
        driverId: vehicle.driverId,
        checkedOn: today(),
        fileName: file?.originalname ?? null,
        contentType: file?.mimetype ?? null,
        storageKey,
        enteredBy: auth.profileId,
      });
      await raiseFleetKm(client, vehicle.id, input.km, today());
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'fleet.check.added',
        targetType: 'fleet_vehicle',
        targetId: vehicle.id,
        metadata: { checkId: id, km: input.km },
      });
      return { id };
    });
  }

  async function removeCheck(auth: ApplicationAuth, id: string) {
    const key = await withTransaction(pool, async (client) => {
      const check = await findFleetCheck(client, idOf(id));
      if (!check) throw new FleetError('not-found', 'Check not found.');
      await deleteFleetCheck(client, check.id);
      const { storageKey, ...removed } = check;
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'fleet.check.removed',
        targetType: 'fleet_vehicle',
        targetId: check.vehicleId,
        metadata: { removed },
      });
      return storageKey;
    });
    if (key) await deleteAttachmentFile(key);
  }

  async function downloadCheckFile(id: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`fleet-check-${id}`, token, Number(expires)))
      throw new FleetError('not-found', 'This link has expired. Open the vehicle again.');
    const client = await pool.connect();
    try {
      const check = await findFleetCheck(client, idOf(id));
      if (!check?.storageKey) throw new FleetError('not-found', 'Photo not found.');
      return {
        document: { contentType: check.contentType!, fileName: check.fileName! },
        buffer: await readAttachmentFile(check.storageKey),
      };
    } finally {
      client.release();
    }
  }

  return { checkList, addCheck, removeCheck, downloadCheckFile };
}
