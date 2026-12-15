import type { PoolClient } from 'pg';
import { deriveCapacity, isCapacityGroup, type CapacitySource } from './capacity-litres.js';

/** Main groups that the item search offers first (service-relevant items). */
export const STOCK_SEARCH_GROUPS = ['MDA', 'SDA'] as const;

/** One row of the ERP Item Listing (Item Code, Item Desc, Maingrp Name, Grp Name,
 *  SUBGRPNAME, BRANDNAME). */
export type StockItem = {
  itemCode: string;
  itemDesc: string;
  mainGroup: string | null;
  groupName: string | null;
  subGroup: string | null;
  brand: string | null;
};

export type StockItemChange = {
  itemCode: string;
  fields: { field: string; from: string | null; to: string | null }[];
};

export type StockUploadSummary = {
  id: string;
  fileName: string;
  rowCount: number;
  itemCount: number;
  newItems: number;
  changedItems: number;
  report: Record<string, unknown>;
  uploadedBy: string | null;
  uploadedByName: string | null;
  uploadedAt: Date;
  /** The original file is still held and can be downloaded as uploaded. */
  hasFile: boolean;
};

const DESCRIPTIVE_FIELDS: { key: keyof StockItem; label: string }[] = [
  { key: 'itemDesc', label: 'Item Desc' },
  { key: 'mainGroup', label: 'Maingrp Name' },
  { key: 'groupName', label: 'Grp Name' },
  { key: 'subGroup', label: 'SUBGRPNAME' },
  { key: 'brand', label: 'BRANDNAME' },
];

const CHUNK = 1000;

export type ReplaceStockResult = {
  uploadId: string;
  newItems: number;
  changedItems: number;
  unchangedItems: number;
  changes: StockItemChange[];
};

const itemColumns = `
  item_code AS "itemCode",
  item_desc AS "itemDesc",
  main_group AS "mainGroup",
  group_name AS "groupName",
  sub_group AS "subGroup",
  brand
`;

type Queryable = Pick<PoolClient, 'query'>;

/**
 * Fold an uploaded Item Listing into the stock master: new item codes are added,
 * known ones are updated to what the file says. Items that are no longer in the
 * file are kept; they simply stop being refreshed (stock_master.last_seen_at is
 * older than the latest upload, shown as "not in the latest file").
 * `items` is keyed by upper-cased item code.
 */
export async function upsertStockMaster(
  client: PoolClient,
  input: {
    fileName: string;
    fileSha256: string;
    rowCount: number;
    items: Map<string, StockItem>;
    uploadedBy: string | null;
  },
): Promise<ReplaceStockResult> {
  const upload = await client.query<{ id: string }>(
    `INSERT INTO stock_uploads (file_name, file_sha256, row_count, item_count, uploaded_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id`,
    [input.fileName, input.fileSha256, input.rowCount, input.items.size, input.uploadedBy],
  );
  const uploadId = upload.rows[0].id;

  const entries = [...input.items.entries()];
  let newItems = 0;
  let changedItems = 0;
  let unchangedItems = 0;
  const changes: StockItemChange[] = [];

  for (let start = 0; start < entries.length; start += CHUNK) {
    const chunk = entries.slice(start, start + CHUNK);
    const existing = new Map<string, StockItem>();
    const found = await client.query<StockItem>(
      `SELECT ${itemColumns} FROM stock_master WHERE upper(item_code) = ANY($1::text[])`,
      [chunk.map(([upper]) => upper)],
    );
    for (const row of found.rows) existing.set(row.itemCode.toUpperCase(), row);

    const codes: string[] = [];
    const descs: string[] = [];
    const mains: (string | null)[] = [];
    const groups: (string | null)[] = [];
    const subs: (string | null)[] = [];
    const brands: (string | null)[] = [];
    const capLitres: (number | null)[] = [];
    const capSources: (string | null)[] = [];
    for (const [upper, item] of chunk) {
      const before = existing.get(upper);
      if (!before) {
        newItems += 1;
      } else {
        const fields = DESCRIPTIVE_FIELDS.filter(
          ({ key }) => (before[key] ?? null) !== (item[key] ?? null),
        ).map(({ key, label }) => ({
          field: label,
          from: before[key] ?? null,
          to: item[key] ?? null,
        }));
        if (fields.length === 0) {
          unchangedItems += 1;
        } else {
          changedItems += 1;
          changes.push({ itemCode: before.itemCode, fields });
        }
      }
      // A code already stored keeps its stored spelling (lookups ignore case).
      codes.push(before?.itemCode ?? item.itemCode);
      descs.push(item.itemDesc);
      mains.push(item.mainGroup);
      groups.push(item.groupName);
      subs.push(item.subGroup);
      brands.push(item.brand);
      const capacity = isCapacityGroup(item.groupName)
        ? deriveCapacity({ itemDesc: item.itemDesc, subGroup: item.subGroup })
        : null;
      capLitres.push(capacity ? capacity.litres : null);
      capSources.push(capacity ? capacity.source : null);
    }
    await client.query(
      `INSERT INTO stock_master (item_code, item_desc, main_group, group_name, sub_group, brand,
                                 capacity_litres, capacity_source, last_seen_at)
       SELECT code, descr, main, grp, sub, brand, cap, capsrc, now()
         FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
                     $7::numeric[], $8::text[])
              AS t(code, descr, main, grp, sub, brand, cap, capsrc)
       ON CONFLICT (item_code) DO UPDATE SET
         item_desc = EXCLUDED.item_desc,
         main_group = EXCLUDED.main_group,
         group_name = EXCLUDED.group_name,
         sub_group = EXCLUDED.sub_group,
         brand = EXCLUDED.brand,
         -- a litres value typed by an admin is kept; everything else follows the description
         capacity_litres = CASE WHEN stock_master.capacity_source = 'manual'
                                THEN stock_master.capacity_litres ELSE EXCLUDED.capacity_litres END,
         capacity_source = CASE WHEN stock_master.capacity_source = 'manual'
                                THEN stock_master.capacity_source ELSE EXCLUDED.capacity_source END,
         last_seen_at = EXCLUDED.last_seen_at,
         updated_at = CASE
           WHEN (stock_master.item_desc, stock_master.main_group, stock_master.group_name,
                 stock_master.sub_group, stock_master.brand)
                IS NOT DISTINCT FROM
                (EXCLUDED.item_desc, EXCLUDED.main_group, EXCLUDED.group_name,
                 EXCLUDED.sub_group, EXCLUDED.brand)
           THEN stock_master.updated_at ELSE now() END`,
      [codes, descs, mains, groups, subs, brands, capLitres, capSources],
    );
  }

  await client.query(
    `UPDATE stock_uploads SET new_items = $2, changed_items = $3 WHERE id = $1::bigint`,
    [uploadId, newItems, changedItems],
  );

  return { uploadId, newItems, changedItems, unchangedItems, changes };
}

export async function saveStockUploadReport(
  client: PoolClient,
  uploadId: string,
  report: Record<string, unknown>,
): Promise<void> {
  await client.query(`UPDATE stock_uploads SET report = $2::jsonb WHERE id = $1::bigint`, [
    uploadId,
    JSON.stringify(report),
  ]);
}

export type StockSearchHit = StockItem;

/** Main groups that are not repairable products (charges, 3PL, vouchers). */
export const STOCK_NON_PRODUCT_GROUPS = [
  'VOUCHERS & OTHER CHARGES',
  '3PL-NON ELECTRONICS',
] as const;

/**
 * Item search: exact code first, then code prefix, then appliances (MDA, SDA)
 * ahead of the other groups. Matches item code or description. Optional brand
 * and main-group filters give the brand-then-model cascade. Non-product groups
 * are never offered.
 */
export async function searchStockItems(
  db: Queryable,
  options: { query: string; limit: number; brand?: string; group?: string },
): Promise<StockSearchHit[]> {
  const term = options.query.trim();
  const brand = options.brand?.trim() ?? '';
  const group = options.group?.trim() ?? '';
  if (!term && !brand && !group) return [];
  const escaped = term.replace(/[\\%_]/g, (char) => `\\${char}`);
  const result = await db.query<StockSearchHit>(
    `SELECT ${itemColumns}
       FROM stock_master
      WHERE ($1 = '' OR item_code ILIKE $2 ESCAPE '\\' OR item_desc ILIKE $3 ESCAPE '\\')
        AND ($4 = '' OR upper(brand) = upper($4))
        AND ($5 = '' OR upper(main_group) = upper($5))
        AND COALESCE(main_group, '') <> ALL($6::text[])
      ORDER BY (upper(item_code) = upper($1)) DESC,
               (item_code ILIKE $2 ESCAPE '\\') DESC,
               (COALESCE(brand, '') NOT ILIKE '%SPARES%') DESC,
               (main_group = ANY($7::text[])) DESC,
               item_code
      LIMIT $8`,
    [
      term,
      `${escaped}%`,
      `%${escaped}%`,
      brand,
      group,
      [...STOCK_NON_PRODUCT_GROUPS],
      [...STOCK_SEARCH_GROUPS],
      options.limit,
    ],
  );
  return result.rows;
}

/** Brands and main groups on offer, with item counts -- feeds the brand
 *  type-ahead and the group filter. */
export async function stockFacets(db: Queryable): Promise<{
  brands: { brand: string; count: number }[];
  groups: { group: string; count: number }[];
}> {
  const exclude = [...STOCK_NON_PRODUCT_GROUPS];
  const brands = await db.query<{ brand: string; count: number }>(
    `SELECT brand, count(*)::int AS count FROM stock_master
      WHERE brand IS NOT NULL AND COALESCE(main_group, '') <> ALL($1::text[])
      GROUP BY brand ORDER BY count(*) DESC, brand`,
    [exclude],
  );
  const groups = await db.query<{ group: string; count: number }>(
    `SELECT main_group AS "group", count(*)::int AS count FROM stock_master
      WHERE main_group IS NOT NULL AND main_group <> ALL($1::text[])
      GROUP BY main_group ORDER BY (main_group = ANY($2::text[])) DESC, count(*) DESC`,
    [exclude, [...STOCK_SEARCH_GROUPS]],
  );
  return { brands: brands.rows, groups: groups.rows };
}

/** Brands supplied in the service-relevant main groups (MDA, SDA), one row per brand,
 *  with the product groups behind them -- feeds the brand supplier-details template. */
export type BrandCatalogueRow = {
  brand: string;
  mainGroups: string[];
  groups: string[];
  itemCount: number;
};
export type BrandProductRow = {
  brand: string;
  mainGroup: string;
  groupName: string | null;
  subGroup: string | null;
  itemCount: number;
};

export async function brandCatalogue(
  db: Queryable,
): Promise<{ brands: BrandCatalogueRow[]; products: BrandProductRow[] }> {
  const groups = [...STOCK_SEARCH_GROUPS];
  const products = await db.query<BrandProductRow>(
    `SELECT upper(trim(brand)) AS brand, upper(trim(main_group)) AS "mainGroup",
            NULLIF(trim(group_name), '') AS "groupName", NULLIF(trim(sub_group), '') AS "subGroup",
            count(*)::int AS "itemCount"
       FROM stock_master
      WHERE NULLIF(trim(brand), '') IS NOT NULL AND upper(trim(main_group)) = ANY($1::text[])
      GROUP BY 1, 2, 3, 4
      ORDER BY 1, 2, 3, 4`,
    [groups],
  );
  const byBrand = new Map<string, BrandCatalogueRow>();
  for (const row of products.rows) {
    const entry = byBrand.get(row.brand) ?? {
      brand: row.brand,
      mainGroups: [],
      groups: [],
      itemCount: 0,
    };
    if (!entry.mainGroups.includes(row.mainGroup)) entry.mainGroups.push(row.mainGroup);
    if (row.groupName && !entry.groups.includes(row.groupName)) entry.groups.push(row.groupName);
    entry.itemCount += row.itemCount;
    byBrand.set(row.brand, entry);
  }
  return {
    brands: [...byBrand.values()].sort((a, b) => a.brand.localeCompare(b.brand)),
    products: products.rows,
  };
}

export async function stockStatus(db: Queryable): Promise<{
  lastUpload: StockUploadSummary | null;
  totalItems: number;
  searchableItems: number;
  notInFileCount: number;
  recentUploads: StockUploadSummary[];
}> {
  const uploads = await db.query<StockUploadSummary>(
    `SELECT u.id::text AS id, u.file_name AS "fileName", u.row_count AS "rowCount",
            u.item_count AS "itemCount", u.new_items AS "newItems", u.changed_items AS "changedItems",
            u.report, u.uploaded_by::text AS "uploadedBy", p.display_name AS "uploadedByName",
            u.uploaded_at AS "uploadedAt", (u.file_bytes IS NOT NULL) AS "hasFile"
       FROM stock_uploads u
       LEFT JOIN profiles p ON p.id = u.uploaded_by
      ORDER BY u.uploaded_at DESC, u.id DESC
      LIMIT 30`,
  );
  const totals = await db.query<{ total: string; searchable: string; notInFile: string }>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE main_group = ANY($1::text[]))::text AS searchable,
            count(*) FILTER (
              WHERE last_seen_at < (SELECT max(u.uploaded_at) FROM stock_uploads u)
            )::text AS "notInFile"
       FROM stock_master`,
    [[...STOCK_SEARCH_GROUPS]],
  );
  return {
    lastUpload: uploads.rows[0] ?? null,
    totalItems: Number(totals.rows[0]?.total ?? 0),
    searchableItems: Number(totals.rows[0]?.searchable ?? 0),
    notInFileCount: Number(totals.rows[0]?.notInFile ?? 0),
    recentUploads: uploads.rows,
  };
}

/** Exact item-code lookup in the stock master (case-insensitive). */
export async function findStockItemByCode(
  db: Queryable,
  itemCode: string,
): Promise<StockItem | null> {
  const code = itemCode.trim();
  if (!code) return null;
  const result = await db.query<StockItem>(
    `SELECT ${itemColumns} FROM stock_master WHERE upper(item_code) = upper($1) LIMIT 1`,
    [code],
  );
  return result.rows[0] ?? null;
}

/**
 * Keep the original bytes of the newest upload and drop them from older uploads
 * (their rows and reports stay).
 */
export async function saveStockUploadFile(
  client: PoolClient,
  uploadId: string,
  bytes: Buffer,
): Promise<void> {
  await client.query(`UPDATE stock_uploads SET file_bytes = $2 WHERE id = $1::bigint`, [
    uploadId,
    bytes,
  ]);
  await client.query(
    `UPDATE stock_uploads SET file_bytes = NULL WHERE id <> $1::bigint AND file_bytes IS NOT NULL`,
    [uploadId],
  );
}

export type StockUploadFile = {
  id: string;
  fileName: string;
  uploadedAt: Date;
  bytes: Buffer | null;
};

/** The newest upload with its original bytes (null when not kept). */
export async function latestStockUploadFile(db: Queryable): Promise<StockUploadFile | null> {
  const result = await db.query<StockUploadFile>(
    `SELECT id::text AS id, file_name AS "fileName", uploaded_at AS "uploadedAt", file_bytes AS bytes
       FROM stock_uploads ORDER BY uploaded_at DESC, id DESC LIMIT 1`,
  );
  return result.rows[0] ?? null;
}

export type StockMasterRow = StockItem & { lastSeenAt: Date; inLatestFile: boolean };

/** The whole stock master, for the rebuilt download. */
export async function stockMasterRows(db: Queryable): Promise<StockMasterRow[]> {
  const result = await db.query<StockMasterRow>(
    `SELECT ${itemColumns}, last_seen_at AS "lastSeenAt",
            last_seen_at >= COALESCE((SELECT max(u.uploaded_at) FROM stock_uploads u), '-infinity') AS "inLatestFile"
       FROM stock_master ORDER BY item_code`,
  );
  return result.rows;
}

// --- Capacity (litres) ----------------------------------------------------------

export type CapacityRow = {
  itemCode: string;
  itemDesc: string;
  groupName: string | null;
  subGroup: string | null;
  brand: string | null;
  capacityLitres: number | null;
  capacitySource: CapacitySource | null;
};

export type CapacityFilter = 'all' | 'default' | 'check' | 'manual' | 'derived';
export type CapacitySize = 'any' | 'small' | 'large';

/** Fridge and freezer items with their capacity, newest filter first; paged. */
export async function listCapacityItems(
  db: Queryable,
  options: {
    filter: CapacityFilter;
    q: string;
    limit: number;
    offset: number;
    /** Small / large at the cut-off (litres missing count as 400). */
    size?: CapacitySize;
    cutoff?: number;
  },
): Promise<{ rows: CapacityRow[]; total: number }> {
  const escaped = options.q.trim().replace(/[\\%_]/g, (char) => `\\${char}`);
  const where = `capacity_source IS NOT NULL
        AND ($1 = '' OR item_code ILIKE $2 ESCAPE '\\' OR item_desc ILIKE $2 ESCAPE '\\'
             OR COALESCE(brand, '') ILIKE $2 ESCAPE '\\')
        AND CASE $3
              WHEN 'default' THEN capacity_source = 'default'
              WHEN 'check' THEN capacity_source = 'check'
              WHEN 'manual' THEN capacity_source = 'manual'
              WHEN 'derived' THEN capacity_source IN ('description', 'gross', 'cft', 'range')
              ELSE true END
        AND CASE $4
              WHEN 'small' THEN COALESCE(capacity_litres, 400) <= $5::numeric
              WHEN 'large' THEN COALESCE(capacity_litres, 400) > $5::numeric
              ELSE true END`;
  const params = [
    options.q.trim(),
    `%${escaped}%`,
    options.filter,
    options.size ?? 'any',
    options.cutoff ?? 500,
  ];
  const total = await db.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM stock_master WHERE ${where}`,
    params,
  );
  const rows = await db.query<CapacityRow>(
    `SELECT item_code AS "itemCode", item_desc AS "itemDesc", group_name AS "groupName",
            sub_group AS "subGroup", brand, capacity_litres::float8 AS "capacityLitres",
            capacity_source AS "capacitySource"
       FROM stock_master WHERE ${where}
      ORDER BY (capacity_source = 'default') DESC, (capacity_source = 'check') DESC, item_code
      LIMIT $6 OFFSET $7`,
    [...params, options.limit, options.offset],
  );
  return { rows: rows.rows, total: Number(total.rows[0]?.total ?? 0) };
}

/** Every fridge and freezer item matching the filter and search (no paging), for the capacity download. */
export async function allCapacityItems(
  db: Queryable,
  options: { filter: CapacityFilter; q: string; size?: CapacitySize; cutoff?: number },
): Promise<CapacityRow[]> {
  const first = await listCapacityItems(db, { ...options, limit: 1, offset: 0 });
  if (first.total === 0) return [];
  return (await listCapacityItems(db, { ...options, limit: first.total, offset: 0 })).rows;
}

export async function capacityCounts(db: Queryable): Promise<Record<string, number>> {
  const result = await db.query<{ source: string; count: number }>(
    `SELECT capacity_source AS source, count(*)::int AS count FROM stock_master
      WHERE capacity_source IS NOT NULL GROUP BY capacity_source`,
  );
  const counts: Record<string, number> = {};
  for (const row of result.rows) counts[row.source] = row.count;
  return counts;
}

/** Type a litres value (kept by uploads) or clear it (null: worked out from the description again). */
export async function setItemCapacity(
  client: Queryable,
  itemCode: string,
  litres: number | null,
): Promise<CapacityRow | null> {
  const current = await client.query<{
    itemCode: string;
    itemDesc: string;
    groupName: string | null;
    subGroup: string | null;
  }>(
    `SELECT item_code AS "itemCode", item_desc AS "itemDesc", group_name AS "groupName",
            sub_group AS "subGroup"
       FROM stock_master WHERE upper(item_code) = upper($1)`,
    [itemCode],
  );
  const item = current.rows[0];
  if (!item || !isCapacityGroup(item.groupName)) return null;
  const next =
    litres === null
      ? deriveCapacity({ itemDesc: item.itemDesc, subGroup: item.subGroup })
      : { litres, source: 'manual' as const };
  const updated = await client.query<CapacityRow>(
    `UPDATE stock_master SET capacity_litres = $2, capacity_source = $3, updated_at = now()
      WHERE item_code = $1
      RETURNING item_code AS "itemCode", item_desc AS "itemDesc", group_name AS "groupName",
                sub_group AS "subGroup", brand, capacity_litres::float8 AS "capacityLitres",
                capacity_source AS "capacitySource"`,
    [item.itemCode, next.litres, next.source],
  );
  return updated.rows[0] ?? null;
}

/**
 * Work the capacity out again for every fridge and freezer item that is not typed by hand
 * (items stored before this column existed have none until an upload or this runs).
 */
export async function recalculateCapacity(
  client: PoolClient,
): Promise<{ checked: number; changed: number }> {
  const result = await client.query<{
    itemCode: string;
    itemDesc: string;
    subGroup: string | null;
    litres: number | null;
    source: string | null;
  }>(
    `SELECT item_code AS "itemCode", item_desc AS "itemDesc", sub_group AS "subGroup",
            capacity_litres::float8 AS litres, capacity_source AS source
       FROM stock_master
      WHERE upper(trim(group_name)) IN ('FRIDGE', 'FREEZER')
        AND capacity_source IS DISTINCT FROM 'manual'`,
  );
  const codes: string[] = [];
  const litres: number[] = [];
  const sources: string[] = [];
  for (const row of result.rows) {
    const next = deriveCapacity({ itemDesc: row.itemDesc, subGroup: row.subGroup });
    if (next.litres === row.litres && next.source === row.source) continue;
    codes.push(row.itemCode);
    litres.push(next.litres);
    sources.push(next.source);
  }
  for (let start = 0; start < codes.length; start += CHUNK) {
    await client.query(
      `UPDATE stock_master s SET capacity_litres = t.litres, capacity_source = t.source
         FROM unnest($1::text[], $2::numeric[], $3::text[]) AS t(code, litres, source)
        WHERE s.item_code = t.code`,
      [
        codes.slice(start, start + CHUNK),
        litres.slice(start, start + CHUNK),
        sources.slice(start, start + CHUNK),
      ],
    );
  }
  return { checked: result.rows.length, changed: codes.length };
}

/** Litres of the given item codes (fridge and freezer items only), upper-cased code to capacity. */
export async function capacityForCodes(
  db: Queryable,
  codes: string[],
): Promise<Map<string, { litres: number; source: string; group?: string | null }>> {
  const unique = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  const out = new Map<string, { litres: number; source: string; group?: string | null }>();
  if (!unique.length) return out;
  const r = await db.query<{ code: string; litres: number; source: string; group: string | null }>(
    `SELECT upper(item_code) AS code, capacity_litres::float8 AS litres, capacity_source AS source,
            group_name AS "group"
       FROM stock_master
      WHERE upper(item_code) = ANY($1::text[]) AND capacity_litres IS NOT NULL`,
    [unique],
  );
  for (const row of r.rows)
    out.set(row.code, { litres: row.litres, source: row.source, group: row.group });
  return out;
}
