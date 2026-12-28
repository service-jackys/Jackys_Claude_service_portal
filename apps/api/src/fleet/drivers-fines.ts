// Fleet part 2: driver master, temporary driver changes and fines.
import type { Pool, PoolClient } from 'pg';
import {
  fleetConfirmFineSchema,
  fleetDriverChangeSchema,
  fleetDriverSchema,
  fleetFineSchema,
} from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  confirmFleetFine,
  deleteFleetDriverChange,
  deleteFleetFine,
  findFleetDriver,
  findFleetFine,
  findOverlappingDriverChange,
  insertFleetDriver,
  insertFleetDriverChange,
  insertFleetFine,
  listFleetDriverChanges,
  listFleetDrivers,
  listFleetFines,
  payFleetFine,
  updateFleetDriver,
  type FleetDriverChange,
} from '../../../../packages/db/src/fleet-drivers.js';
import { listFleetLogins } from '../../../../packages/db/src/fleet-checks.js';
import {
  findFleetVehicle,
  listFleetLicences,
  listFleetVehicles,
} from '../../../../packages/db/src/fleet.js';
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
import { withDocumentLink } from './documents.js';
import { licenceStatus } from './rules.js';

/** Who drives a vehicle on a day: a temporary change covering it, else the main driver. */
export function driverOn<T extends { vehicleId: string; startsOn: string; endsOn: string }>(
  changes: T[],
  vehicleId: string,
  day: string,
): T | null {
  return (
    changes.find((c) => c.vehicleId === vehicleId && c.startsOn <= day && c.endsOn >= day) ?? null
  );
}

export function createDriverFineService(pool: Pool, today: () => string) {
  const audit = (
    client: PoolClient,
    auth: ApplicationAuth,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown> = {},
  ) =>
    insertAuditEvent(client, {
      actorProfileId: auth.profileId,
      action,
      targetType,
      targetId,
      metadata,
    });
  const requireVehicle = async (client: PoolClient, id: string) => {
    const vehicle = await findFleetVehicle(client, idOf(id));
    if (!vehicle) throw new FleetError('not-found', 'Vehicle not found.');
    return vehicle;
  };
  const requireDriver = async (client: PoolClient, id: string) => {
    const driver = await findFleetDriver(client, idOf(id));
    if (!driver) throw new FleetError('not-found', 'Driver not found.');
    return driver;
  };
  const vehicleChoices = async (client: PoolClient) =>
    (await listFleetVehicles(client)).map((v) => ({
      id: v.id,
      plateNo: v.plateNo,
      bodyType: v.bodyType,
      makeModel: v.makeModel,
      mainDriverId: v.mainDriverId,
      mainDriver: v.mainDriver,
      active: v.active,
    }));

  async function drivers(withLogins = false, licenceAccess = false) {
    const client = await pool.connect();
    try {
      const now = today();
      const vehicles = await vehicleChoices(client);
      const licences = licenceAccess ? await listFleetLicences(client) : [];
      return {
        today: now,
        licenceRestricted: !licenceAccess,
        vehicles,
        logins: withLogins ? await listFleetLogins(client) : [],
        changes: await listFleetDriverChanges(client),
        drivers: (await listFleetDrivers(client)).map((driver) => ({
          ...driver,
          status: licenceStatus(driver.licenceExpiry, now),
          licence: licences.filter((d) => d.driverId === driver.id).map(withDocumentLink),
          vehicles: vehicles.filter((v) => v.active && v.mainDriverId === driver.id),
        })),
      };
    } finally {
      client.release();
    }
  }

  async function saveDriver(auth: ApplicationAuth, id: string | null, body: unknown) {
    const input = fleetDriverSchema.parse(body);
    try {
      return await withTransaction(pool, async (client) => {
        let driverId: string;
        if (id) {
          driverId = (await requireDriver(client, id)).id;
          await updateFleetDriver(client, driverId, input);
        } else driverId = await insertFleetDriver(client, input);
        await audit(
          client,
          auth,
          id ? 'fleet.driver.updated' : 'fleet.driver.added',
          'fleet_driver',
          driverId,
          { name: input.name },
        );
        return findFleetDriver(client, driverId);
      });
    } catch (error) {
      const { code, constraint } = error as { code?: string; constraint?: string };
      if (code === '23505')
        throw new FleetError(
          'duplicate',
          constraint === 'fleet_drivers_profile_idx'
            ? 'This login is already linked to another driver.'
            : 'A driver with this name already exists.',
        );
      if (code === '23503') throw new FleetError('invalid', 'Choose the login from the list.');
      throw error;
    }
  }

  async function addChange(auth: ApplicationAuth, body: unknown) {
    const input = fleetDriverChangeSchema.parse(body);
    if (input.endsOn < input.startsOn)
      throw new FleetError('invalid', 'The To date is before the From date.');
    return withTransaction(pool, async (client) => {
      const vehicle = await requireVehicle(client, input.vehicleId);
      // One change at a time per vehicle: the lock stops two saves overlapping each other.
      await client.query('SELECT 1 FROM fleet_vehicles WHERE id = $1 FOR UPDATE', [vehicle.id]);
      const driver = await requireDriver(client, input.driverId);
      if (driver.id === vehicle.mainDriverId)
        throw new FleetError('invalid', `${driver.name} is already the main driver.`);
      const clash = await findOverlappingDriverChange(
        client,
        vehicle.id,
        input.startsOn,
        input.endsOn,
      );
      if (clash)
        throw new FleetError(
          'invalid',
          `${clash.driverName} already has this vehicle from ${clash.startsOn} to ${clash.endsOn}.`,
        );
      const id = await insertFleetDriverChange(client, { ...input, recordedBy: auth.profileId });
      await audit(client, auth, 'fleet.driver_change.added', 'fleet_vehicle', vehicle.id, input);
      return { id };
    });
  }

  async function removeChange(auth: ApplicationAuth, id: string) {
    await withTransaction(pool, async (client) => {
      const vehicleId = await deleteFleetDriverChange(client, idOf(id));
      if (!vehicleId) throw new FleetError('not-found', 'Driver change not found.');
      await audit(client, auth, 'fleet.driver_change.removed', 'fleet_vehicle', vehicleId, {
        changeId: id,
      });
    });
  }

  async function fines() {
    const client = await pool.connect();
    try {
      const changes: FleetDriverChange[] = await listFleetDriverChanges(client);
      return {
        today: today(),
        vehicles: await vehicleChoices(client),
        drivers: await listFleetDrivers(client),
        changes,
        fines: (await listFleetFines(client)).map(({ storageKey, contentType: _type, ...fine }) => {
          if (!storageKey) return { ...fine, url: null };
          const { token, expiresAt } = createSignedDownloadToken(`fleet-fine-${fine.id}`);
          return {
            ...fine,
            url: `/api/fleet/fine-files/${fine.id}/download?token=${token}&expires=${expiresAt}`,
          };
        }),
      };
    } finally {
      client.release();
    }
  }

  async function addFine(auth: ApplicationAuth, body: unknown, file: FleetUpload | undefined) {
    const input = fleetFineSchema.parse(body);
    if (input.finedOn > today())
      throw new FleetError('invalid', 'The fine date cannot be in the future.');
    if (file) {
      try {
        validateAttachment(file);
      } catch (error) {
        throw new FleetError('invalid', (error as Error).message);
      }
    }
    return withTransaction(pool, async (client) => {
      const vehicle = await requireVehicle(client, input.vehicleId);
      const change = driverOn(await listFleetDriverChanges(client), vehicle.id, input.finedOn);
      const storageKey = file ? await saveAttachmentFile(file.buffer, file.mimetype) : null;
      const id = await insertFleetFine(client, {
        ...input,
        driverId: change?.driverId ?? vehicle.mainDriverId,
        fileName: file?.originalname ?? null,
        contentType: file?.mimetype ?? null,
        storageKey,
        enteredBy: auth.profileId,
      });
      await audit(client, auth, 'fleet.fine.added', 'fleet_fine', id, { ...input });
      return { id };
    });
  }

  const requireFine = async (client: PoolClient, id: string) => {
    await client.query('SELECT 1 FROM fleet_fines WHERE id = $1 FOR UPDATE', [idOf(id)]);
    const fine = await findFleetFine(client, id);
    if (!fine) throw new FleetError('not-found', 'Fine not found.');
    return fine;
  };

  async function confirmFine(auth: ApplicationAuth, id: string, body: unknown) {
    const { driverId } = fleetConfirmFineSchema.parse(body);
    await withTransaction(pool, async (client) => {
      const fine = await requireFine(client, id);
      if (fine.status !== 'open')
        throw new FleetError('invalid', 'The driver is already confirmed.');
      const driver = await requireDriver(client, driverId);
      await confirmFleetFine(client, fine.id, driver.id);
      await audit(client, auth, 'fleet.fine.confirmed', 'fleet_fine', fine.id, {
        driver: driver.name,
      });
    });
  }

  async function payFine(auth: ApplicationAuth, id: string) {
    await withTransaction(pool, async (client) => {
      const fine = await requireFine(client, id);
      if (fine.status !== 'confirmed') throw new FleetError('invalid', 'Confirm the driver first.');
      await payFleetFine(client, fine.id);
      await audit(client, auth, 'fleet.fine.paid', 'fleet_fine', fine.id, { amount: fine.amount });
    });
  }

  async function removeFine(auth: ApplicationAuth, id: string) {
    const key = await withTransaction(pool, async (client) => {
      const fine = await requireFine(client, id);
      if (fine.status !== 'open')
        throw new FleetError('invalid', 'Only an open fine can be deleted.');
      await deleteFleetFine(client, fine.id);
      const { storageKey, ...removed } = fine;
      await audit(client, auth, 'fleet.fine.removed', 'fleet_fine', fine.id, { removed });
      return storageKey;
    });
    if (key) await deleteAttachmentFile(key);
  }

  async function downloadFineFile(id: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`fleet-fine-${id}`, token, Number(expires)))
      throw new FleetError('not-found', 'This link has expired. Open Fines again.');
    const client = await pool.connect();
    try {
      const fine = await findFleetFine(client, idOf(id));
      if (!fine?.storageKey) throw new FleetError('not-found', 'File not found.');
      return {
        document: { contentType: fine.contentType!, fileName: fine.fileName! },
        buffer: await readAttachmentFile(fine.storageKey),
      };
    } finally {
      client.release();
    }
  }

  return {
    drivers,
    saveDriver,
    addChange,
    removeChange,
    fines,
    addFine,
    confirmFine,
    payFine,
    removeFine,
    downloadFineFile,
  };
}
