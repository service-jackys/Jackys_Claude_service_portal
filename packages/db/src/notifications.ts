import type { PoolClient } from 'pg';

export async function listDismissedNotifications(client: PoolClient, profileId: string) {
  const { rows } = await client.query<{ id: string }>(
    `SELECT item_id AS id FROM notification_dismissals WHERE profile_id = $1`,
    [profileId],
  );
  return new Set(rows.map((row) => row.id));
}
export async function dismissNotifications(client: PoolClient, profileId: string, ids: string[]) {
  if (!ids.length) return;
  await client.query(
    `INSERT INTO notification_dismissals (profile_id, item_id)
     SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
    [profileId, ids],
  );
}

// Everyone with a browser registered for pop-ups, with what they may see.
export async function listPushPeople(client: PoolClient) {
  const { rows } = await client.query<{
    profileId: string;
    email: string;
    displayName: string;
    localRole: string | null;
    roles: string[];
    permissions: string[];
    primed: boolean;
  }>(`
    SELECT p.id::text AS "profileId", p.email, p.display_name AS "displayName",
      (SELECT u.role FROM local_auth_users u WHERE lower(u.email) = lower(p.email) LIMIT 1) AS "localRole",
      coalesce(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles,
      coalesce(array_agg(DISTINCT pm.code) FILTER (WHERE pm.code IS NOT NULL), '{}') AS permissions,
      EXISTS (SELECT 1 FROM notification_push_primed x WHERE x.profile_id = p.id) AS primed
    FROM profiles p
    LEFT JOIN profile_roles pr ON pr.profile_id = p.id
    LEFT JOIN roles r ON r.id = pr.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions pm ON pm.id = rp.permission_id
    WHERE p.active AND EXISTS (SELECT 1 FROM chat_push_subscriptions s WHERE s.profile_id = p.id)
    GROUP BY p.id`);
  return rows;
}
export async function listSentNotifications(client: PoolClient, profileId: string) {
  const { rows } = await client.query<{ id: string }>(
    `SELECT item_id AS id FROM notification_push_sent WHERE profile_id = $1`,
    [profileId],
  );
  return new Set(rows.map((row) => row.id));
}
// Records what has now been sent, and forgets items that are gone so that a returning one alerts again.
export async function recordSentNotifications(
  client: PoolClient,
  profileId: string,
  current: string[],
) {
  await client.query(
    `DELETE FROM notification_push_sent WHERE profile_id = $1 AND NOT (item_id = ANY($2::text[]))`,
    [profileId, current],
  );
  await client.query(
    `INSERT INTO notification_push_sent (profile_id, item_id)
     SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
    [profileId, current],
  );
  await client.query(
    `INSERT INTO notification_push_primed (profile_id) VALUES ($1) ON CONFLICT DO NOTHING`,
    [profileId],
  );
}
