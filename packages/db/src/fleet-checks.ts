import type { PoolClient } from 'pg';

export type FleetCheck = {
  id: string;
  vehicleId: string;
  driverName: string | null;
  checkedOn: string;
  km: number;
  tyres: 'good' | 'attention';
  lightsBrakes: 'good' | 'attention';
  fluids: 'good' | 'low';
  ac: 'good' | 'not_cooling';
  comment: string | null;
  fileName: string | null;
  contentType: string | null;
  storageKey: string | null;
  enteredByName: string | null;
};

const select = `SELECT c.id, c.vehicle_id AS "vehicleId", d.name AS "driverName",
  to_char(c.checked_on, 'YYYY-MM-DD') AS "checkedOn", c.km, c.tyres,
  c.lights_brakes AS "lightsBrakes", c.fluids, c.ac, c.comment, c.file_name AS "fileName",
  c.content_type AS "contentType", c.storage_key AS "storageKey",
  p.display_name AS "enteredByName"
  FROM fleet_checks c
  LEFT JOIN fleet_drivers d ON d.id = c.driver_id
  LEFT JOIN profiles p ON p.id = c.entered_by`;

/** Newest first. */
export async function listFleetChecks(client: PoolClient): Promise<FleetCheck[]> {
  const result = await client.query<FleetCheck>(`${select} ORDER BY c.checked_on DESC, c.id DESC`);
  return result.rows;
}

export async function findFleetCheck(client: PoolClient, id: string): Promise<FleetCheck | null> {
  const result = await client.query<FleetCheck>(`${select} WHERE c.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function insertFleetCheck(
  client: PoolClient,
  c: Omit<FleetCheck, 'id' | 'driverName' | 'enteredByName'> & {
    driverId: string | null;
    enteredBy: string | null;
  },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO fleet_checks (vehicle_id, driver_id, checked_on, km, tyres, lights_brakes, fluids,
       ac, comment, file_name, content_type, storage_key, entered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [
      c.vehicleId,
      c.driverId,
      c.checkedOn,
      c.km,
      c.tyres,
      c.lightsBrakes,
      c.fluids,
      c.ac,
      c.comment,
      c.fileName,
      c.contentType,
      c.storageKey,
      c.enteredBy,
    ],
  );
  return result.rows[0].id;
}

export async function deleteFleetCheck(client: PoolClient, id: string): Promise<void> {
  await client.query('DELETE FROM fleet_checks WHERE id = $1', [id]);
}

/** Portal logins a driver can be linked to. */
export async function listFleetLogins(
  client: PoolClient,
): Promise<{ id: string; name: string; email: string }[]> {
  const result = await client.query<{ id: string; name: string; email: string }>(
    `SELECT id, display_name AS name, email FROM profiles WHERE active ORDER BY lower(display_name)`,
  );
  return result.rows;
}
