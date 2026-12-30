import type { PoolClient } from 'pg';

export const formPageKeys = [
  'job-card',
  'job-card-view',
  'walk-in',
  'new-request',
  'quotation',
  'inspection',
  'di-job',
  'petty-expense',
] as const;
export type FormPageKey = (typeof formPageKeys)[number];

export const formLayoutValues = ['classic', 'step-bar', 'side-rail', 'focus'] as const;
export type FormLayout = (typeof formLayoutValues)[number];

export function isFormPageKey(value: unknown): value is FormPageKey {
  return typeof value === 'string' && (formPageKeys as readonly string[]).includes(value);
}
export function isFormLayout(value: unknown): value is FormLayout {
  return typeof value === 'string' && (formLayoutValues as readonly string[]).includes(value);
}

export type FormLayoutRow = {
  pageKey: FormPageKey;
  layout: FormLayout;
  updatedAt: Date | null;
  updatedByName: string | null;
};

// Every page always has an answer: a missing row reads as classic.
export async function listFormLayouts(client: PoolClient): Promise<FormLayoutRow[]> {
  const result = await client.query<{
    pageKey: FormPageKey;
    layout: FormLayout;
    updatedAt: Date;
    updatedByName: string | null;
  }>(
    `SELECT f.page_key AS "pageKey", f.layout, f.updated_at AS "updatedAt",
            p.display_name AS "updatedByName"
       FROM form_layouts f
       LEFT JOIN profiles p ON p.id = f.updated_by`,
  );
  const byKey = new Map(result.rows.map((row) => [row.pageKey, row]));
  return formPageKeys.map((key) => {
    const row = byKey.get(key);
    return {
      pageKey: key,
      layout: row?.layout ?? 'classic',
      updatedAt: row?.updatedAt ?? null,
      updatedByName: row?.updatedByName ?? null,
    };
  });
}

export async function setFormLayout(
  client: PoolClient,
  pageKey: FormPageKey,
  layout: FormLayout,
  profileId: string | null,
): Promise<{ previous: FormLayout }> {
  const before = await client.query<{ layout: FormLayout }>(
    'SELECT layout FROM form_layouts WHERE page_key = $1',
    [pageKey],
  );
  await client.query(
    `INSERT INTO form_layouts (page_key, layout, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (page_key) DO UPDATE
       SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [pageKey, layout, profileId],
  );
  return { previous: before.rows[0]?.layout ?? 'classic' };
}
