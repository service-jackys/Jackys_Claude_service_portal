import type { Pool, PoolClient } from 'pg';
import {
  fleetPlanSchema,
  fleetServiceSchema,
  fleetVehicleSchema,
} from '../../../../packages/contracts/src/index.js';
import { FLEET_FUEL_TYPES, FLEET_VEHICLE_TYPES } from '../../../../packages/contracts/src/index.js';
import { FLEET_DOCUMENT_TYPES } from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  deleteFleetDocument,
  deleteFleetService,
  findFleetDocument,
  findFleetService,
  findFleetVehicle,
  insertFleetDocument,
  insertFleetService,
  insertFleetVehicle,
  listFleetDocuments,
  listFleetPlans,
  saveFleetPlan,
  setFleetOverrides,
  listFleetServices,
  listFleetVehicles,
  raiseFleetKm,
  updateFleetService,
  updateFleetVehicle,
  type FleetServiceRecord,
  type FleetVehicle,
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
import {
  expiryStatus,
  itemKeys,
  itemLabel,
  maintenanceRows,
  mergePlan,
  NO_NUMBER_NEEDED,
  vehicleStatus,
  type FuelType,
  type Plan,
} from './rules.js';

import { FleetError, idOf, type FleetUpload } from './common.js';
import { createDriverFineService, driverOn } from './drivers-fines.js';
import { createCheckService, reportedProblems, withPhotoLink } from './checks.js';
import { buildFleetWorkbook } from './export.js';
import { listFleetChecks } from '../../../../packages/db/src/fleet-checks.js';
import {
  listFleetDriverChanges,
  listFleetDrivers,
  listFleetFines,
  findFleetDriver,
} from '../../../../packages/db/src/fleet-drivers.js';

export { FleetError, type FleetUpload };

const dubaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
type SavedPlans = Awaited<ReturnType<typeof listFleetPlans>>;
const savedPlan = (plans: SavedPlans, type: string | null, fuel: string | null) =>
  plans.find((p) => p.vehicleType === type && p.fuelType === fuel)?.items;

function summary(
  vehicle: FleetVehicle,
  services: FleetServiceRecord[],
  today: string,
  plans: SavedPlans,
) {
  // Type and fuel not chosen yet: the diesel starting values, so reminders do not disappear.
  const saved = savedPlan(plans, vehicle.vehicleType, vehicle.fuelType);
  const plan = mergePlan(vehicle.fuelType, saved, vehicle.intervalOverrides);
  const changed = (key: string) => vehicle.intervalOverrides[key] !== undefined;
  const maintenance = maintenanceRows(services, vehicle.currentKm, today, plan).map((row) => ({
    ...row,
    changed:
      row.key === 'tyres'
        ? changed('tyre_rotation') || changed('tyre_replacement')
        : changed(row.key),
  }));
  const registration = expiryStatus(vehicle.registrationExpiry, today);
  const insurance = expiryStatus(vehicle.insuranceExpiry, today);
  return {
    maintenance,
    registration,
    insurance,
    status: vehicleStatus(maintenance, [registration, insurance]),
  };
}

// "book engine oil and filter, 450 km over"
function todo(item: string, status: string) {
  const name =
    item === 'AC and cooling'
      ? item
      : item === 'Tyres'
        ? status.startsWith('Replacement')
          ? 'new tyres'
          : 'tyre rotation'
        : item.toLowerCase();
  const detail = status
    .replace(/^(Rotation|Replacement) /, '')
    .replace(/^overdue (.*)$/i, '$1 over')
    .toLowerCase();
  return `book ${name}, ${detail}`;
}

export function createFleetService(pool: Pool, today: () => string = dubaiToday) {
  const requireVehicle = async (client: PoolClient, id: string) => {
    const vehicle = await findFleetVehicle(client, idOf(id));
    if (!vehicle) throw new FleetError('not-found', 'Vehicle not found.');
    return vehicle;
  };
  const audit = (
    client: PoolClient,
    auth: ApplicationAuth,
    action: string,
    vehicleId: string,
    metadata: Record<string, unknown> = {},
  ) =>
    insertAuditEvent(client, {
      actorProfileId: auth.profileId,
      action,
      targetType: 'fleet_vehicle',
      targetId: vehicleId,
      metadata,
    });
  const unique = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new FleetError('duplicate', 'A vehicle with this plate number already exists.');
      throw error;
    }
  };

  async function overview() {
    const now = today();
    const client = await pool.connect();
    try {
      const vehicles = await listFleetVehicles(client);
      const services = await listFleetServices(client);
      const changes = await listFleetDriverChanges(client);
      const fines = await listFleetFines(client);
      const plans = await listFleetPlans(client);
      const openFines = fines.filter((f) => f.status !== 'paid');
      const checks = await listFleetChecks(client);
      const thisYear = now.slice(0, 4);
      const sum = (values: (number | null)[]) => values.reduce<number>((t, v) => t + (v ?? 0), 0);
      const rows = vehicles.map((vehicle) => {
        const own = services.filter((s) => s.vehicleId === vehicle.id);
        const s = summary(vehicle, own, now, plans);
        const order = { red: 0, amber: 1, green: 2, none: 3 };
        const next =
          s.maintenance
            .filter((m) => m.nextKm !== null || m.nextOn !== null)
            .sort(
              (a, b) =>
                order[a.status.level] - order[b.status.level] ||
                (a.nextKm ?? Infinity) - (b.nextKm ?? Infinity) ||
                (a.nextOn ?? '9999').localeCompare(b.nextOn ?? '9999'),
            )[0] ?? null;
        const todayDriver = driverOn(changes, vehicle.id, now)?.driverName ?? null;
        const serviceCost = sum(
          own.filter((x) => x.servicedOn.startsWith(thisYear)).map((x) => x.cost),
        );
        const fineCost = sum(
          fines
            .filter((f) => f.vehicleId === vehicle.id && f.finedOn.startsWith(thisYear))
            .map((f) => f.amount),
        );
        const costs = {
          service: serviceCost,
          fines: fineCost,
          total: serviceCost + fineCost,
          lastServiceOn: own[0]?.servicedOn ?? null,
        };
        return { ...vehicle, ...s, next, todayDriver, costs };
      });
      const active = rows.filter((v) => v.active);
      const year = now.slice(0, 4);
      const doNext = active.flatMap((v) => [
        ...v.maintenance
          .filter((m) => m.status.level === 'red' || m.status.level === 'amber')
          .map((m) => ({
            vehicleId: v.id,
            level: m.status.level,
            badge: m.status.level === 'red' ? 'Overdue' : 'Due soon',
            text: `${v.plateNo}: ${todo(m.label, m.status.label)}`,
            expiresOn: null as string | null,
          })),
        ...[
          { name: 'registration', status: v.registration, on: v.registrationExpiry },
          { name: 'insurance', status: v.insurance, on: v.insuranceExpiry },
        ]
          .filter((d) => d.status.level === 'red' || d.status.level === 'amber')
          .map((d) => ({
            vehicleId: v.id,
            level: d.status.level,
            badge: d.status.label.replace('Renewal in ', ''),
            text: `${v.plateNo}: ${d.name} ${d.status.level === 'red' ? 'expired on' : 'expires'}`,
            expiresOn: d.on,
          })),
      ]);
      // Faults from the latest weekly check stay here until a later check says Good.
      for (const v of active) {
        const last = checks.find((c) => c.vehicleId === v.id);
        const problems = last ? reportedProblems(last) : [];
        if (last && problems.length)
          doNext.push({
            vehicleId: v.id,
            level: 'amber',
            badge: 'Reported',
            text: `${v.plateNo}: ${problems.join(', ')} (weekly check)`,
            expiresOn: null,
          });
      }
      doNext.sort((a, b) => Number(b.level === 'red') - Number(a.level === 'red'));
      const has = (v: (typeof active)[number], level: string) =>
        v.maintenance.some((m) => m.status.level === level);
      return {
        today: now,
        vehicles: rows,
        doNext,
        totals: {
          openFines: openFines.length,
          openFinesAmount: openFines.reduce((sum, f) => sum + f.amount, 0),
          vehicles: active.length,
          overdue: active.filter((v) => has(v, 'red')).length,
          dueSoon: active.filter((v) => !has(v, 'red') && has(v, 'amber')).length,
          documentsExpiring: active
            .flatMap((v) => [v.registration, v.insurance])
            .filter((s) => s.level === 'red' || s.level === 'amber').length,
          costThisYear: services
            .filter((s) => s.servicedOn.startsWith(year))
            .reduce((sum, s) => sum + (s.cost ?? 0), 0),
        },
      };
    } finally {
      client.release();
    }
  }

  async function vehicle(id: string) {
    const client = await pool.connect();
    try {
      const record = await requireVehicle(client, id);
      const services = await listFleetServices(client, record.id);
      const documents = (await listFleetDocuments(client, record.id)).map(
        ({ storageKey: _key, ...document }) => {
          const { token, expiresAt } = createSignedDownloadToken(`fleet-${document.id}`);
          return {
            ...document,
            url: `/api/fleet/files/${document.id}/download?token=${token}&expires=${expiresAt}`,
          };
        },
      );
      const todayDriver =
        driverOn(await listFleetDriverChanges(client), record.id, today())?.driverName ?? null;
      const plans = await listFleetPlans(client);
      const saved = savedPlan(plans, record.vehicleType, record.fuelType);
      return {
        plan: {
          items: itemKeys(record.fuelType),
          base: mergePlan(record.fuelType, saved),
          effective: mergePlan(record.fuelType, saved, record.intervalOverrides),
        },
        drivers: (await listFleetDrivers(client)).map((d) => ({
          id: d.id,
          name: d.name,
          active: d.active,
        })),
        vehicle: { ...record, ...summary(record, services, today(), plans), todayDriver },
        services,
        documents,
        checks: (await listFleetChecks(client))
          .filter((c) => c.vehicleId === record.id)
          .map(withPhotoLink),
      };
    } finally {
      client.release();
    }
  }

  async function saveVehicle(auth: ApplicationAuth, id: string | null, body: unknown) {
    const input = fleetVehicleSchema.parse(body);
    return unique(() =>
      withTransaction(pool, async (client) => {
        const existing = id ? await requireVehicle(client, id) : null;
        if (input.mainDriverId && !(await findFleetDriver(client, input.mainDriverId)))
          throw new FleetError('invalid', 'Choose the main driver from the list.');
        const kmOn =
          input.currentKm === null
            ? null
            : input.currentKm === existing?.currentKm
              ? existing.currentKmOn
              : today();
        const vehicleId = existing
          ? await updateFleetVehicle(client, existing.id, input, kmOn)
          : await insertFleetVehicle(client, input, kmOn);
        await audit(
          client,
          auth,
          existing ? 'fleet.vehicle.updated' : 'fleet.vehicle.added',
          vehicleId,
          {
            plateNo: input.plateNo,
          },
        );
        return findFleetVehicle(client, vehicleId);
      }),
    );
  }

  const parsePlan = (body: unknown, fuel: FuelType | null): Plan => {
    const { items } = fleetPlanSchema.parse(body);
    const plan: Plan = {};
    for (const key of itemKeys(fuel)) {
      const item = items[key];
      if (!item) continue;
      if (item.use && !item.km && !item.months && !NO_NUMBER_NEEDED.includes(key))
        throw new FleetError('invalid', `Enter km or months for ${itemLabel(key).toLowerCase()}.`);
      plan[key] = { use: item.use, km: item.km, months: item.months };
    }
    return plan;
  };

  /** Every plan as it applies now: the saved one, else the starting values. */
  async function servicePlans() {
    const client = await pool.connect();
    try {
      const saved = await listFleetPlans(client);
      return {
        plans: FLEET_VEHICLE_TYPES.flatMap((vehicleType) =>
          FLEET_FUEL_TYPES.map((fuelType) => ({
            vehicleType,
            fuelType,
            saved: savedPlan(saved, vehicleType, fuelType) !== undefined,
            items: mergePlan(fuelType, savedPlan(saved, vehicleType, fuelType)),
          })),
        ),
      };
    } finally {
      client.release();
    }
  }

  async function savePlan(auth: ApplicationAuth, type: string, fuel: string, body: unknown) {
    const vehicleType = FLEET_VEHICLE_TYPES.find((t) => t === type);
    const fuelType = FLEET_FUEL_TYPES.find((f) => f === fuel);
    if (!vehicleType || !fuelType) throw new FleetError('not-found', 'Service plan not found.');
    const items = parsePlan(body, fuelType);
    await withTransaction(pool, async (client) => {
      const before = savedPlan(await listFleetPlans(client), vehicleType, fuelType) ?? null;
      await saveFleetPlan(client, vehicleType, fuelType, items, auth.profileId);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'fleet.plan.saved',
        targetType: 'fleet_service_plan',
        metadata: { vehicleType, fuelType, items, before },
      });
    });
  }

  /** Keeps only what differs from the plan, so later plan changes still reach the other items. */
  async function saveIntervals(auth: ApplicationAuth, id: string, body: unknown) {
    await withTransaction(pool, async (client) => {
      const record = await requireVehicle(client, id);
      const saved = savedPlan(await listFleetPlans(client), record.vehicleType, record.fuelType);
      const base = mergePlan(record.fuelType, saved);
      const changes = Object.fromEntries(
        Object.entries(parsePlan(body, record.fuelType)).filter(([key, item]) => {
          const was = base[key];
          return item.use !== was.use || item.km !== was.km || item.months !== was.months;
        }),
      );
      await setFleetOverrides(client, record.id, changes);
      await audit(client, auth, 'fleet.intervals.changed', record.id, {
        changes,
        before: record.intervalOverrides,
      });
    });
  }

  const parseService = (body: unknown) => {
    const input = fleetServiceSchema.parse(body);
    if (input.servicedOn > today())
      throw new FleetError('invalid', 'The service date cannot be in the future.');
    if (!input.items.length && !input.workDone)
      throw new FleetError('invalid', 'Tick what was serviced, or type the work done.');
    return input;
  };

  async function addService(auth: ApplicationAuth, vehicleId: string, body: unknown) {
    const input = parseService(body);
    return withTransaction(pool, async (client) => {
      const record = await requireVehicle(client, vehicleId);
      const id = await insertFleetService(client, record.id, input, auth.profileId);
      if (input.km !== null) await raiseFleetKm(client, record.id, input.km, input.servicedOn);
      await audit(client, auth, 'fleet.service.added', record.id, { serviceId: id });
      return findFleetService(client, id);
    });
  }

  async function changeService(auth: ApplicationAuth, id: string, body: unknown) {
    const input = parseService(body);
    return withTransaction(pool, async (client) => {
      const existing = await findFleetService(client, idOf(id));
      if (!existing) throw new FleetError('not-found', 'Service record not found.');
      await updateFleetService(client, existing.id, input);
      if (input.km !== null)
        await raiseFleetKm(client, existing.vehicleId, input.km, input.servicedOn);
      await audit(client, auth, 'fleet.service.updated', existing.vehicleId, {
        serviceId: existing.id,
        before: existing,
      });
      return findFleetService(client, existing.id);
    });
  }

  async function removeService(auth: ApplicationAuth, id: string) {
    await withTransaction(pool, async (client) => {
      const existing = await findFleetService(client, idOf(id));
      if (!existing) throw new FleetError('not-found', 'Service record not found.');
      await deleteFleetService(client, existing.id);
      await audit(client, auth, 'fleet.service.removed', existing.vehicleId, { removed: existing });
    });
  }

  async function addDocument(
    auth: ApplicationAuth,
    vehicleId: string,
    docType: string,
    file: FleetUpload | undefined,
  ) {
    const type = FLEET_DOCUMENT_TYPES.find((t) => t === docType);
    if (!type) throw new FleetError('invalid', 'Choose the document type.');
    if (!file) throw new FleetError('invalid', 'Choose a photo or PDF.');
    try {
      validateAttachment(file);
    } catch (error) {
      throw new FleetError('invalid', (error as Error).message);
    }
    return withTransaction(pool, async (client) => {
      const record = await requireVehicle(client, vehicleId);
      const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
      const id = await insertFleetDocument(client, {
        vehicleId: record.id,
        docType: type,
        fileName: file.originalname,
        contentType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        uploadedBy: auth.profileId,
      });
      await audit(client, auth, 'fleet.document.added', record.id, { documentId: id, type });
      return { id };
    });
  }

  async function removeDocument(auth: ApplicationAuth, id: string) {
    const key = await withTransaction(pool, async (client) => {
      const document = await findFleetDocument(client, idOf(id));
      if (!document) throw new FleetError('not-found', 'Document not found.');
      await deleteFleetDocument(client, document.id);
      await audit(client, auth, 'fleet.document.removed', document.vehicleId, {
        fileName: document.fileName,
      });
      return document.storageKey;
    });
    await deleteAttachmentFile(key);
  }

  async function downloadDocument(id: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`fleet-${id}`, token, Number(expires)))
      throw new FleetError('not-found', 'This link has expired. Open the vehicle again.');
    const client = await pool.connect();
    try {
      const document = await findFleetDocument(client, idOf(id));
      if (!document) throw new FleetError('not-found', 'Document not found.');
      return { document, buffer: await readAttachmentFile(document.storageKey) };
    } finally {
      client.release();
    }
  }

  const exportWorkbook = async () => buildFleetWorkbook(pool, await overview());

  return {
    ...createDriverFineService(pool, today),
    ...createCheckService(pool, today),
    exportWorkbook,
    overview,
    vehicle,
    saveVehicle,
    servicePlans,
    savePlan,
    saveIntervals,
    addService,
    changeService,
    removeService,
    addDocument,
    removeDocument,
    downloadDocument,
  };
}
export type FleetService = ReturnType<typeof createFleetService>;
