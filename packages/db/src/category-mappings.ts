import type { PoolClient } from 'pg';
import { STOCK_NON_PRODUCT_GROUPS } from './stock-master.js';

// Delivery & installation category mapping (see migrations/057_dandi_masters.sql):
// an item group is installable or not, and an installable group names the
// pricing category (a category of the D+I pricing master) its rates come from.
// A group with no row is "unmapped"; the D&I entry screen asks the admin to link
// it instead of guessing.
/** Appliance classes the D+I pricing master (D+I Admin Entry) holds rates for. */
export const PRICING_CATEGORIES = [
  'Freestanding Refrigerator',
  'Freestanding Washing Machine',
  'Freestanding Cooker',
  'Freestanding Dishwasher',
] as const;

export type CategoryMappingRecord = {
  id: string;
  groupName: string;
  installable: boolean;
  pricingCategory: string | null;
  active: boolean;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const columns = `
  category_mappings.id,
  category_mappings.group_name AS "groupName",
  category_mappings.installable,
  category_mappings.pricing_category AS "pricingCategory",
  category_mappings.active,
  category_mappings.notes,
  category_mappings.created_at AS "createdAt",
  category_mappings.updated_at AS "updatedAt"
`;

export type CategoryMappingInput = {
  groupName: string;
  installable: boolean;
  pricingCategory?: string | null;
  active?: boolean;
  notes?: string | null;
};

export async function listCategoryMappings(client: PoolClient): Promise<CategoryMappingRecord[]> {
  const result = await client.query<CategoryMappingRecord>(
    `SELECT ${columns} FROM category_mappings ORDER BY lower(category_mappings.group_name) ASC`,
  );
  return result.rows;
}

export async function insertCategoryMapping(
  client: PoolClient,
  input: CategoryMappingInput,
): Promise<CategoryMappingRecord> {
  const result = await client.query<CategoryMappingRecord>(
    `INSERT INTO category_mappings (group_name, installable, pricing_category, active, notes)
     VALUES ($1, $2, $3, COALESCE($4, true), $5)
     RETURNING ${columns}`,
    [
      input.groupName,
      input.installable,
      input.installable ? (input.pricingCategory ?? null) : null,
      input.active ?? null,
      input.notes ?? null,
    ],
  );
  return result.rows[0];
}

export async function updateCategoryMapping(
  client: PoolClient,
  id: string,
  input: CategoryMappingInput,
): Promise<CategoryMappingRecord | null> {
  const result = await client.query<CategoryMappingRecord>(
    `UPDATE category_mappings
     SET group_name = $2, installable = $3, pricing_category = $4,
         active = COALESCE($5, active), notes = $6, updated_at = now()
     WHERE id = $1
     RETURNING ${columns}`,
    [
      id,
      input.groupName,
      input.installable,
      input.installable ? (input.pricingCategory ?? null) : null,
      input.active ?? null,
      input.notes ?? null,
    ],
  );
  return result.rows[0] ?? null;
}

export type UnmappedGroup = { groupName: string; mainGroup: string | null; itemCount: number };

/**
 * Item groups present in the stock master that have no active mapping yet, with
 * how many items each holds, so the admin can see what still needs linking.
 */
export async function listUnmappedGroups(client: PoolClient): Promise<UnmappedGroup[]> {
  const result = await client.query<UnmappedGroup>(
    `SELECT stock_master.group_name AS "groupName",
            min(stock_master.main_group) AS "mainGroup",
            count(*)::int AS "itemCount"
     FROM stock_master
     WHERE stock_master.group_name IS NOT NULL AND length(trim(stock_master.group_name)) > 0
       AND COALESCE(stock_master.main_group, '') <> ALL($1::text[])
       AND NOT EXISTS (
         SELECT 1 FROM category_mappings
         WHERE lower(trim(category_mappings.group_name)) = lower(trim(stock_master.group_name))
       )
     GROUP BY stock_master.group_name
     ORDER BY count(*) DESC, stock_master.group_name ASC
     LIMIT 300`,
    [[...STOCK_NON_PRODUCT_GROUPS]],
  );
  return result.rows;
}

/** The pricing category the fridge rule (capacity based) uses. Same text the D+I engine and the rate card use. */
export const FRIDGE_PRICING_CATEGORY = 'Freestanding Refrigerator';

/**
 * Fridges and freezers are priced by the same capacity rule, whatever the category mapping says
 * (modification #395; freezers once management applies it). A group the mapping marks as not installable keeps no category.
 */
export async function freezersFollowFridge(client: PoolClient): Promise<boolean> {
  const r = await client.query<{ on: boolean }>(
    'SELECT freezers_follow_fridge AS "on" FROM revenue_fridge_logic WHERE id = 1',
  );
  return r.rows[0]?.on === true;
}

export function effectivePricingCategory(
  groupName: string | null | undefined,
  mapped: string | null | undefined,
  installable: boolean | null | undefined,
  freezersFollowFridge = false,
): string | null {
  const group = (groupName ?? '').trim().toUpperCase();
  if (
    (group === 'FRIDGE' || (group === 'FREEZER' && freezersFollowFridge)) &&
    installable !== false
  ) {
    return FRIDGE_PRICING_CATEGORY;
  }
  return mapped ?? null;
}

export type ItemCategory = {
  itemCode: string;
  /** Null when the item is not in the stock master. */
  groupName: string | null;
  /** Null when the item or its group is not linked (unmapped or mapping switched off). */
  installable: boolean | null;
  pricingCategory: string | null;
};

/**
 * For each item code: its stock-master group and what the category mapping says
 * about it. Codes are matched ignoring case and surrounding spaces; an item the
 * stock master does not know comes back with nulls so the caller can say so.
 */
export async function resolveItemCategories(
  client: PoolClient,
  itemCodes: string[],
): Promise<Map<string, ItemCategory>> {
  const wanted = [...new Set(itemCodes.map((code) => code.trim()).filter(Boolean))];
  const found = new Map<string, ItemCategory>();
  if (wanted.length) {
    const freezers = await freezersFollowFridge(client);
    const result = await client.query<ItemCategory & { requested: string }>(
      `SELECT wanted.code AS requested,
              stock_master.item_code AS "itemCode",
              stock_master.group_name AS "groupName",
              category_mappings.installable,
              category_mappings.pricing_category AS "pricingCategory"
       FROM unnest($1::text[]) AS wanted(code)
       JOIN stock_master ON lower(stock_master.item_code) = lower(wanted.code)
       LEFT JOIN category_mappings
         ON category_mappings.active
        AND lower(trim(category_mappings.group_name)) = lower(trim(stock_master.group_name))`,
      [wanted],
    );
    for (const row of result.rows) {
      found.set(row.requested.toLowerCase(), {
        itemCode: row.itemCode,
        groupName: row.groupName,
        installable: row.installable,
        pricingCategory: effectivePricingCategory(
          row.groupName,
          row.pricingCategory,
          row.installable,
          freezers,
        ),
      });
    }
  }
  const out = new Map<string, ItemCategory>();
  for (const code of itemCodes) {
    const key = code.trim().toLowerCase();
    out.set(
      code,
      found.get(key) ?? {
        itemCode: code.trim(),
        groupName: null,
        installable: null,
        pricingCategory: null,
      },
    );
  }
  return out;
}
