import type { PoolClient } from 'pg';
import {
  revenueClubbedLines,
  revenueIdsPassing,
  revenueInvoiceInfo,
  type RevenueFilters,
} from '../../../../packages/db/src/revenue-dashboard.js';
import { clubbedCredits } from './credited-group.js';

// Clubbed jobs report (modification #396): every clubbed invoice (one invoice, more than one salesman)
// with how the charge the invoice makes once was shared, under the Year / Month / Week / Job type
// filters. It only lists what the By Salesperson credit already does; no figure changes.

const r2 = (n: number) => Math.round(n * 100) / 100;

export type ClubbedSalesman = {
  salesPerson: string;
  lines: number;
  qty: number;
  /** Own unit prices left after the shared charge is taken out. */
  ownLines: number;
  /** His share of the charge the invoice makes once. */
  share: number;
  /** Credited for the invoice: own lines plus share. */
  credited: number;
};

export type ClubbedInvoice = {
  invoice: string;
  date: string | null;
  customer: string | null;
  jobTypes: string[];
  /** The invoice's revenue (the credited amounts add up to it). */
  revenue: number;
  /** The charge shared between the salesmen. */
  shared: number;
  /** Equal share each, or null when the shares differ (a trip dropped by the daily cap). */
  eachShare: number | null;
  /** Delivery + installation lines for different salesmen on one invoice (an entry mistake). */
  mixed: boolean;
  salesmen: ClubbedSalesman[];
};

export type ClubbedJobs = {
  invoices: ClubbedInvoice[];
  totals: { invoices: number; salesmen: number; shared: number; revenue: number };
};

export async function clubbedJobs(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
): Promise<ClubbedJobs> {
  const credits = await clubbedCredits(client, batchId);
  if (!credits.length) {
    return { invoices: [], totals: { invoices: 0, salesmen: 0, shared: 0, revenue: 0 } };
  }
  const lines = await revenueClubbedLines(client, batchId);
  const byInvoice = new Map<string, typeof lines>();
  for (const l of lines)
    (byInvoice.get(l.invDelNo) ?? byInvoice.set(l.invDelNo, []).get(l.invDelNo)!).push(l);
  // An invoice follows the filters through the line that carries its shared charge (the same rule By
  // Salesperson uses), or its first line when it has none.
  const gate = new Map<string, string>();
  for (const c of credits) {
    const id = c.anchorId ?? byInvoice.get(c.invoice)?.[0]?.id;
    if (id) gate.set(c.invoice, id);
  }
  const passing = await revenueIdsPassing(client, batchId, filters, [...gate.values()]);
  const kept = credits.filter((c) => passing.has(gate.get(c.invoice) ?? ''));
  const info = await revenueInvoiceInfo(
    client,
    batchId,
    kept.map((c) => c.invoice),
  );
  const invoices: ClubbedInvoice[] = kept.map((c) => {
    const set = byInvoice.get(c.invoice) ?? [];
    const salesmen = c.credited.map((x) => {
      const share = c.shared.find((s) => s.salesPerson === x.salesPerson)?.amount ?? 0;
      return {
        salesPerson: x.salesPerson,
        lines: x.lines,
        qty: x.qty,
        ownLines: r2(x.revenue - share),
        share,
        credited: x.revenue,
      };
    });
    const shares = salesmen.map((s) => s.share);
    const equal = shares.every((v) => Math.abs(v - shares[0]!) <= 0.011);
    return {
      invoice: c.invoice,
      date: info.get(c.invoice)?.date ?? null,
      customer: info.get(c.invoice)?.customer ?? null,
      jobTypes: [...new Set(set.map((l) => l.jobType))],
      revenue: r2(salesmen.reduce((t, s) => t + s.credited, 0)),
      shared: r2(c.pool),
      eachShare: equal ? shares[0]! : null,
      mixed: c.mixed,
      salesmen,
    };
  });
  invoices.sort(
    (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.invoice.localeCompare(b.invoice),
  );
  return {
    invoices,
    totals: {
      invoices: invoices.length,
      salesmen: new Set(invoices.flatMap((i) => i.salesmen.map((s) => s.salesPerson))).size,
      shared: r2(invoices.reduce((t, i) => t + i.shared, 0)),
      revenue: r2(invoices.reduce((t, i) => t + i.revenue, 0)),
    },
  };
}
