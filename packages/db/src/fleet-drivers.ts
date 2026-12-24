import type { PoolClient } from 'pg';

export type FleetDriver = {
  id: string;
  name: string;
  phone: string | null;
  licenceNo: string | null;
  licenceExpiry: string | null;
  active: boolean;
  profileId: string | null;
};
export type FleetDriverChange = {
  id: string;
  vehicleId: string;
  driverId: string;
  driverName: string;
  plateNo: string;
  mainDriver: string | null;
  startsOn: string;
  endsOn: string;
  reason: string | null;
  recordedByName: string | null;
};
export type FleetFine = {
  id: string;
  vehicleId: string;
  plateNo: string;
  finedOn: string;
  finedTime: string | null;
  place: string | null;
  violation: string;
  amount: number;
  blackPoints: number;
  driverId: string | null;
  driverName: string | null;
  status: 'open' | 'confirmed' | 'paid';
  fileName: string | null;
  contentType: string | null;
  storageKey: string | null;
};

const day = (column: string, as: string) => `to_char(${column}, 'YYYY-MM-DD') AS "${as}"`;
const driverColumns = `id, name, phone, licence_no AS "licenceNo",
  ${day('licence_expiry', 'licenceExpiry')}, active, profile_id AS "profileId"`;
const changeSelect = `SELECT c.id, c.vehicle_id AS "vehicleId", c.driver_id AS "driverId",
  d.name AS "driverName", v.plate_no AS "plateNo", m.name AS "mainDriver",
  ${day('c.starts_on', 'startsOn')}, ${day('c.ends_on', 'endsOn')}, c.reason,
  p.display_name AS "recordedByName"
  FROM fleet_driver_changes c
  JOIN fleet_vehicles v ON v.id = c.vehicle_id
  JOIN fleet_drivers d ON d.id = c.driver_id
  LEFT JOIN fleet_drivers m ON m.id = v.main_driver_id
  LEFT JOIN profiles p ON p.id = c.recorded_by`;
const fineSelect = `SELECT f.id, f.vehicle_id AS "vehicleId", v.plate_no AS "plateNo",
  ${day('f.fined_on', 'finedOn')}, to_char(f.fined_time, 'HH24:MI') AS "finedTime", f.place,
  f.violation, f.amount::float8 AS amount, f.black_points AS "blackPoints",
  f.driver_id AS "driverId", d.name AS "driverName", f.status, f.file_name AS "fileName",
  f.content_type AS "contentType", f.storage_key AS "storageKey"
  FROM fleet_fines f
  JOIN fleet_vehicles v ON v.id = f.vehicle_id
  LEFT JOIN fleet_drivers d ON d.id = f.driver_id`;

export async function listFleetDrivers(client: PoolClient): Promise<FleetDriver[]> {
  const result = await client.query<FleetDriver>(
    `SELECT ${driverColumns} FROM fleet_drivers ORDER BY active DESC, lower(name)`,
  );
  return result.rows;
}

export async function findFleetDriver(client: PoolClient, id: string): Promise<FleetDriver | null> {
  const result = await client.query<FleetDriver>(
    `SELECT ${driverColumns} FROM fleet_drivers WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

type DriverInput = Omit<FleetDriver, 'id'>;
const driverValues = (d: DriverInput) => [
  d.name,
  d.phone,
  d.licenceNo,
  d.licenceExpiry,
  d.active,
  d.profileId,
];

export async function insertFleetDriver(client: PoolClient, input: DriverInput): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_drivers (name, phone, licence_no, licence_expiry, active, profile_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    driverValues(input),
  );
  return result.rows[0].id;
}

export async function updateFleetDriver(
  client: PoolClient,
  id: string,
  input: DriverInput,
): Promise<void> {
  await client.query(
    `UPDATE fleet_drivers SET name = $1, phone = $2, licence_no = $3, licence_expiry = $4,
       active = $5, profile_id = $6, updated_at = now() WHERE id = $7`,
    [...driverValues(input), id],
  );
}

/** Newest first. */
export async function listFleetDriverChanges(client: PoolClient): Promise<FleetDriverChange[]> {
  const result = await client.query<FleetDriverChange>(
    `${changeSelect} ORDER BY c.starts_on DESC, c.id DESC`,
  );
  return result.rows;
}

/** A change on the same vehicle whose dates overlap the given period. */
export async function findOverlappingDriverChange(
  client: PoolClient,
  vehicleId: string,
  startsOn: string,
  endsOn: string,
): Promise<FleetDriverChange | null> {
  const result = await client.query<FleetDriverChange>(
    `${changeSelect} WHERE c.vehicle_id = $1 AND c.starts_on <= $3 AND c.ends_on >= $2 LIMIT 1`,
    [vehicleId, startsOn, endsOn],
  );
  return result.rows[0] ?? null;
}

export async function insertFleetDriverChange(
  client: PoolClient,
  c: {
    vehicleId: string;
    driverId: string;
    startsOn: string;
    endsOn: string;
    reason: string | null;
    recordedBy: string | null;
  },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_driver_changes (vehicle_id, driver_id, starts_on, ends_on, reason, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [c.vehicleId, c.driverId, c.startsOn, c.endsOn, c.reason, c.recordedBy],
  );
  return result.rows[0].id;
}

export async function deleteFleetDriverChange(
  client: PoolClient,
  id: string,
): Promise<string | null> {
  const result = await client.query<{ vehicleId: string }>(
    'DELETE FROM fleet_driver_changes WHERE id = $1 RETURNING vehicle_id AS "vehicleId"',
    [id],
  );
  return result.rows[0]?.vehicleId ?? null;
}

/** Newest first. */
export async function listFleetFines(client: PoolClient): Promise<FleetFine[]> {
  const result = await client.query<FleetFine>(`${fineSelect} ORDER BY f.fined_on DESC, f.id DESC`);
  return result.rows;
}

export async function findFleetFine(client: PoolClient, id: string): Promise<FleetFine | null> {
  const result = await client.query<FleetFine>(`${fineSelect} WHERE f.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function insertFleetFine(
  client: PoolClient,
  f: {
    vehicleId: string;
    finedOn: string;
    finedTime: string | null;
    place: string | null;
    violation: string;
    amount: number;
    blackPoints: number;
    driverId: string | null;
    fileName: string | null;
    contentType: string | null;
    storageKey: string | null;
    enteredBy: string | null;
  },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_fines (vehicle_id, fined_on, fined_time, place, violation, amount,
       black_points, driver_id, file_name, content_type, storage_key, entered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [
      f.vehicleId,
      f.finedOn,
      f.finedTime,
      f.place,
      f.violation,
      f.amount,
      f.blackPoints,
      f.driverId,
      f.fileName,
      f.contentType,
      f.storageKey,
      f.enteredBy,
    ],
  );
  return result.rows[0].id;
}

export async function confirmFleetFine(
  client: PoolClient,
  id: string,
  driverId: string,
): Promise<void> {
  await client.query(
    `UPDATE fleet_fines SET status = 'confirmed', driver_id = $2, confirmed_at = now() WHERE id = $1`,
    [id, driverId],
  );
}

export async function payFleetFine(client: PoolClient, id: string): Promise<void> {
  await client.query(`UPDATE fleet_fines SET status = 'paid', paid_at = now() WHERE id = $1`, [id]);
}

export async function deleteFleetFine(client: PoolClient, id: string): Promise<void> {
  await client.query('DELETE FROM fleet_fines WHERE id = $1', [id]);
}
