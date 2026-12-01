import type { PoolClient } from 'pg';
import { salesmanNameLookup } from './salesman-aliases.js';

// The Salesmen list is the one true spelling of a salesman's name (Admin > Salesmen & channels, with
// its Salesman spellings). The master workbook writes some names differently (for example
// "SANU 0502011675"). The stored workbook data is brought to the portal's spelling, so the Service
// Revenue Dashboard, its exports and Compare with Excel all show the same name. Only the name
// changes; every amount stays as uploaded.

/** Sheet columns that hold a salesman's name in the stored workbook sheets. */
const SHEET_NAME_KEYS = ['Salesman', 'Sales Person', 'Sm Name'] as const;

/** What the Salesmen list and spellings look like now, to notice a change that needs a recalculation. */
export async function salesmanSignature(client: PoolClient): Promise<[string, string][]> {
  const lookup = await salesmanNameLookup(client);
  return [...lookup.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** Rewrites the salesman names of one stored revenue batch to the portal's spelling. Returns the rows changed. */
export async function remapRevenueSalesmen(client: PoolClient, batchId: string): Promise<number> {
  const lookup = await salesmanNameLookup(client);
  const from = [...lookup.keys()];
  const to = from.map((key) => lookup.get(key)!);
  if (!from.length) return 0;
  let changed = 0;
  const lines = await client.query(
    `UPDATE revenue_lines l SET sales_person = m.canon
       FROM unnest($2::text[], $3::text[]) AS m(f, canon)
      WHERE l.batch_id = $1 AND lower(btrim(l.sales_person)) = m.f AND l.sales_person <> m.canon`,
    [batchId, from, to],
  );
  changed += lines.rowCount ?? 0;
  for (const key of SHEET_NAME_KEYS) {
    const sheets = await client.query(
      `UPDATE workbook_sheet_rows r SET data = r.data || jsonb_build_object($4::text, m.canon)
         FROM unnest($2::text[], $3::text[]) AS m(f, canon)
        WHERE r.batch_id = $1 AND jsonb_typeof(r.data -> $4::text) = 'string'
          AND lower(btrim(r.data ->> $4::text)) = m.f AND r.data ->> $4::text <> m.canon`,
      [batchId, from, to, key],
    );
    changed += sheets.rowCount ?? 0;
  }
  return changed;
}
