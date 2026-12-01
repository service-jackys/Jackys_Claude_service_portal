import type { PoolClient } from 'pg';
import {
  revenueClubbedLines,
  revenueGroup,
  revenueIdsPassing,
  type RevenueDimension,
  type RevenueFilters,
} from '../../../../packages/db/src/revenue-dashboard.js';
import { getTransportRules } from '../../../../packages/db/src/revenue-transport-rules.js';
import { listSheetRows } from '../../../../packages/db/src/workbook-sheets.js';
import { applyCreditsToGroup, invoiceCredits, type InvoiceCredit } from './credit.js';
import { computeTransport } from './transport-rules.js';

/** Credits of every clubbed invoice of the upload, under the saved transport rules. */
export async function clubbedCredits(
  client: PoolClient,
  batchId: string,
): Promise<InvoiceCredit[]> {
  const lines = await revenueClubbedLines(client, batchId);
  if (!lines.length) return [];
  const sheet = await listSheetRows(client, batchId, 'CSIDI');
  const calc = sheet.length ? computeTransport(sheet, await getTransportRules(client)) : null;
  const byInv = new Map(calc?.invoices.map((i) => [i.invoice, i]));
  return invoiceCredits(lines, (inv) => {
    const t = byInv.get(inv);
    return t
      ? { carrier: t.carrier, scenario: t.scenario, shares: t.shares.length ? t.shares : undefined }
      : null;
  });
}

/**
 * revenueGroup, with the By Salesperson dimension credited the way the clubbed-invoice rules say:
 * a charge the invoice makes once is shared equally between its salesmen. Every other dimension, the
 * grand totals and the line figures are exactly what revenueGroup returns.
 */
export async function revenueGroupCredited(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  dimension: RevenueDimension,
  limit = 500,
) {
  const base = await revenueGroup(client, batchId, filters, dimension, limit);
  if (dimension !== 'salesPerson') return { ...base, credited: false };
  const credits = (await clubbedCredits(client, batchId)).filter((c) => c.deltas.length);
  if (!credits.length) return { ...base, credited: false };
  const passing = await revenueIdsPassing(
    client,
    batchId,
    filters,
    credits.map((c) => c.anchorId).filter((x): x is string => !!x),
  );
  const rows = applyCreditsToGroup(
    base.rows,
    credits,
    (id) => passing.has(id),
    filters.salesPerson ?? undefined,
  );
  const moved = credits.some((c) => c.anchorId && passing.has(c.anchorId));
  return { ...base, rows, credited: moved };
}
