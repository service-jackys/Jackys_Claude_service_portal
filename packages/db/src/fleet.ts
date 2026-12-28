import type { PoolClient } from 'pg';

export type FleetPlanItems = Record<
  string,
  { use: boolean; km: number | null; months: number | null }
>;
export type FleetVehicle = {
  id: string;
  plateNo: string;
  makeModel: string | null;
  bodyType: string | null;
  vehicleType: 'pickup' | 'truck' | 'van' | 'car' | null;
  fuelType: 'diesel' | 'petrol' | null;
  intervalOverrides: FleetPlanItems;
  modelYear: number | null;
  mainDriverId: string | null;
  mainDriver: string | null;
  currentKm: number | null;
  currentKmOn: string | null;
  registrationExpiry: string | null;
  insuranceExpiry: string | null;
  lastInspectionOn: string | null;
  lastInspectionResult: 'passed' | 'failed' | null;
  notes: string | null;
  active: boolean;
};
export type FleetVehicleInput = Omit<
  FleetVehicle,
  'id' | 'currentKmOn' | 'mainDriver' | 'intervalOverrides'
>;
export type FleetServiceRecord = {
  id: string;
  vehicleId: string;
  servicedOn: string;
  km: number | null;
  items: string[];
  workDone: string | null;
  garage: string | null;
  invoiceNo: string | null;
  cost: number | null;
  enteredByName: string | null;
};
export type FleetServiceInput = Omit<FleetServiceRecord, 'id' | 'vehicleId' | 'enteredByName'>;
export type FleetSide = 'front' | 'back';
export type FleetDocument = {
  id: string;
  vehicleId: string | null;
  driverId: string | null;
  docType: string;
  side: FleetSide | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedByName: string | null;
  uploadedAt: Date;
};

const day = (column: string, as: string) => `to_char(${column}, 'YYYY-MM-DD') AS "${as}"`;
const vehicleColumns = `id, plate_no AS "plateNo", make_model AS "makeModel", body_type AS "bodyType",
  model_year AS "modelYear", main_driver_id AS "mainDriverId",
  (SELECT name FROM fleet_drivers d WHERE d.id = fleet_vehicles.main_driver_id) AS "mainDriver", current_km AS "currentKm",
  ${day('current_km_on', 'currentKmOn')}, ${day('registration_expiry', 'registrationExpiry')},
  ${day('insurance_expiry', 'insuranceExpiry')}, ${day('last_inspection_on', 'lastInspectionOn')},
  last_inspection_result AS "lastInspectionResult", notes, active,
  vehicle_type AS "vehicleType", fuel_type AS "fuelType", interval_overrides AS "intervalOverrides"`;
const serviceSelect = `SELECT s.id, s.vehicle_id AS "vehicleId", ${day('s.serviced_on', 'servicedOn')},
  s.km, s.items, s.work_done AS "workDone", s.garage, s.invoice_no AS "invoiceNo",
  s.cost::float8 AS cost, p.display_name AS "enteredByName"
  FROM fleet_services s LEFT JOIN profiles p ON p.id = s.entered_by`;
const documentSelect = `SELECT d.id, d.vehicle_id AS "vehicleId", d.driver_id AS "driverId",
  d.doc_type AS "docType", d.side,
  d.file_name AS "fileName", d.content_type AS "contentType", d.size_bytes::int AS "sizeBytes",
  d.storage_key AS "storageKey", p.display_name AS "uploadedByName", d.uploaded_at AS "uploadedAt"
  FROM fleet_documents d LEFT JOIN profiles p ON p.id = d.uploaded_by`;

export async function listFleetVehicles(client: PoolClient): Promise<FleetVehicle[]> {
  const result = await client.query<FleetVehicle>(
    `SELECT ${vehicleColumns} FROM fleet_vehicles ORDER BY active DESC, plate_no`,
  );
  return result.rows;
}

export async function findFleetVehicle(
  client: PoolClient,
  id: string,
): Promise<FleetVehicle | null> {
  const result = await client.query<FleetVehicle>(
    `SELECT ${vehicleColumns} FROM fleet_vehicles WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

const vehicleValues = (v: FleetVehicleInput, kmOn: string | null) => [
  v.plateNo,
  v.makeModel,
  v.bodyType,
  v.modelYear,
  v.mainDriverId,
  v.currentKm,
  kmOn,
  v.registrationExpiry,
  v.insuranceExpiry,
  v.lastInspectionOn,
  v.lastInspectionResult,
  v.notes,
  v.active,
  v.vehicleType,
  v.fuelType,
];

export async function insertFleetVehicle(
  client: PoolClient,
  input: FleetVehicleInput,
  kmOn: string | null,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_vehicles (plate_no, make_model, body_type, model_year, main_driver_id, current_km,
       current_km_on, registration_expiry, insurance_expiry, last_inspection_on,
       last_inspection_result, notes, active, vehicle_type, fuel_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
    vehicleValues(input, kmOn),
  );
  return result.rows[0].id;
}

export async function updateFleetVehicle(
  client: PoolClient,
  id: string,
  input: FleetVehicleInput,
  kmOn: string | null,
): Promise<string> {
  await client.query(
    `UPDATE fleet_vehicles SET plate_no = $1, make_model = $2, body_type = $3, model_year = $4,
       main_driver_id = $5, current_km = $6, current_km_on = $7, registration_expiry = $8,
       insurance_expiry = $9, last_inspection_on = $10, last_inspection_result = $11, notes = $12,
       active = $13, vehicle_type = $14, fuel_type = $15, updated_at = now() WHERE id = $16`,
    [...vehicleValues(input, kmOn), id],
  );
  return id;
}

/** A service reading higher than the stored one becomes the current km. */
export async function raiseFleetKm(
  client: PoolClient,
  vehicleId: string,
  km: number,
  on: string,
): Promise<void> {
  await client.query(
    `UPDATE fleet_vehicles SET current_km = $2, current_km_on = $3, updated_at = now()
     WHERE id = $1 AND (current_km IS NULL OR current_km < $2)`,
    [vehicleId, km, on],
  );
}

/** Newest first. */
export async function listFleetServices(
  client: PoolClient,
  vehicleId?: string,
): Promise<FleetServiceRecord[]> {
  const result = await client.query<FleetServiceRecord>(
    `${serviceSelect} ${vehicleId ? 'WHERE s.vehicle_id = $1' : ''}
     ORDER BY s.serviced_on DESC, s.id DESC`,
    vehicleId ? [vehicleId] : [],
  );
  return result.rows;
}

export async function findFleetService(
  client: PoolClient,
  id: string,
): Promise<FleetServiceRecord | null> {
  const result = await client.query<FleetServiceRecord>(`${serviceSelect} WHERE s.id = $1`, [id]);
  return result.rows[0] ?? null;
}

const serviceValues = (s: FleetServiceInput) => [
  s.servicedOn,
  s.km,
  s.items,
  s.workDone,
  s.garage,
  s.invoiceNo,
  s.cost,
];

export async function insertFleetService(
  client: PoolClient,
  vehicleId: string,
  input: FleetServiceInput,
  enteredBy: string | null,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_services (serviced_on, km, items, work_done, garage, invoice_no, cost,
       vehicle_id, entered_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [...serviceValues(input), vehicleId, enteredBy],
  );
  return result.rows[0].id;
}

export async function updateFleetService(
  client: PoolClient,
  id: string,
  input: FleetServiceInput,
): Promise<void> {
  await client.query(
    `UPDATE fleet_services SET serviced_on = $1, km = $2, items = $3, work_done = $4, garage = $5,
       invoice_no = $6, cost = $7 WHERE id = $8`,
    [...serviceValues(input), id],
  );
}

export async function deleteFleetService(client: PoolClient, id: string): Promise<void> {
  await client.query('DELETE FROM fleet_services WHERE id = $1', [id]);
}

export async function listFleetDocuments(
  client: PoolClient,
  vehicleId: string,
): Promise<FleetDocument[]> {
  const result = await client.query<FleetDocument>(
    `${documentSelect} WHERE d.vehicle_id = $1 ORDER BY d.id DESC`,
    [vehicleId],
  );
  return result.rows;
}

/** The front and back files of one vehicle's Mulkiya or one driver's licence. */
export async function listFleetSideDocuments(
  client: PoolClient,
  docType: string,
  owner: { vehicleId: string | null; driverId: string | null },
): Promise<FleetDocument[]> {
  const column = owner.driverId ? 'd.driver_id' : 'd.vehicle_id';
  const result = await client.query<FleetDocument>(
    `${documentSelect} WHERE d.doc_type = $1 AND ${column} = $2 AND d.side IS NOT NULL
     ORDER BY d.id DESC`,
    [docType, owner.driverId ?? owner.vehicleId],
  );
  return result.rows;
}

/** Every driving licence file, newest first. */
export async function listFleetLicences(client: PoolClient): Promise<FleetDocument[]> {
  const result = await client.query<FleetDocument>(
    `${documentSelect} WHERE d.doc_type = 'licence' ORDER BY d.id DESC`,
  );
  return result.rows;
}

export async function findFleetDocument(
  client: PoolClient,
  id: string,
): Promise<FleetDocument | null> {
  const result = await client.query<FleetDocument>(`${documentSelect} WHERE d.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function insertFleetDocument(
  client: PoolClient,
  d: Omit<FleetDocument, 'id' | 'uploadedByName' | 'uploadedAt'> & { uploadedBy: string | null },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_documents (vehicle_id, doc_type, file_name, content_type, size_bytes,
       storage_key, uploaded_by, driver_id, side)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      d.vehicleId,
      d.docType,
      d.fileName,
      d.contentType,
      d.sizeBytes,
      d.storageKey,
      d.uploadedBy,
      d.driverId,
      d.side,
    ],
  );
  return result.rows[0].id;
}

export async function deleteFleetDocument(client: PoolClient, id: string): Promise<void> {
  await client.query('DELETE FROM fleet_documents WHERE id = $1', [id]);
}

export async function listFleetPlans(
  client: PoolClient,
): Promise<{ vehicleType: string; fuelType: string; items: FleetPlanItems }[]> {
  const result = await client.query(
    `SELECT vehicle_type AS "vehicleType", fuel_type AS "fuelType", items FROM fleet_service_plans`,
  );
  return result.rows;
}

export async function saveFleetPlan(
  client: PoolClient,
  vehicleType: string,
  fuelType: string,
  items: FleetPlanItems,
  updatedBy: string | null,
): Promise<void> {
  await client.query(
    `INSERT INTO fleet_service_plans (vehicle_type, fuel_type, items, updated_by)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (vehicle_type, fuel_type)
     DO UPDATE SET items = $3::jsonb, updated_by = $4, updated_at = now()`,
    [vehicleType, fuelType, JSON.stringify(items), updatedBy],
  );
}

export async function setFleetOverrides(
  client: PoolClient,
  vehicleId: string,
  items: FleetPlanItems,
): Promise<void> {
  await client.query(
    `UPDATE fleet_vehicles SET interval_overrides = $2::jsonb, updated_at = now() WHERE id = $1`,
    [vehicleId, JSON.stringify(items)],
  );
}
