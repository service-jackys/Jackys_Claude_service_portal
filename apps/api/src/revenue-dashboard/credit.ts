// Clubbed invoices (modification #341): one invoice can carry lines of several salesmen. The charge the
// invoice makes once -- the flat delivery fee, the regional transport charge on a delivery + installation
// invoice and the installation trip charge -- is credited equally between those salesmen, so a salesman
// is not left with all of it (or none of it) because his line happens to come first. Only who is credited
// moves: line revenue, invoice totals and the Compare with Excel figures stay as they are.

export type CreditLine = {
  id: string;
  invDelNo: string | null;
  jobType: string;
  salesPerson: string | null;
  revenue: number;
};

/** What the transport rules decided for the invoice (an entry of computeTransport().invoices). */
export type CreditTransport = {
  carrier: 'CSIDI' | 'CSIDO' | null;
  scenario: number;
};

export type InvoiceCredit = {
  invoice: string;
  /** Distinct salesmen on the invoice, in the order their lines come. */
  salesmen: string[];
  /** The charge shared between them (AED). */
  pool: number;
  /** Line that carries the shared charge, so the adjustment follows the report filters. */
  anchorId: string | null;
  /** Credited change per salesman: his share minus the part of the charge his own line carried. */
  deltas: { salesPerson: string; delta: number }[];
  /** Credit per salesman for the invoice: own unit prices plus his share of the charge. */
  credited: { salesPerson: string; lines: number; qty: number; revenue: number }[];
  /** Delivery + installation lines for different salesmen on one invoice: an entry mistake. */
  mixed: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The invoice's own credit, or null when it has one salesman (nothing to share). */
export function invoiceCredit(
  invoice: string,
  lines: (CreditLine & { qty?: number })[],
  transport?: CreditTransport | null,
): InvoiceCredit | null {
  const salesmen: string[] = [];
  for (const l of lines) {
    const s = (l.salesPerson ?? '').trim();
    if (s && !salesmen.includes(s)) salesmen.push(s);
  }
  if (salesmen.length < 2) return null;
  const owned = new Map<string, number>();
  const own = (s: string | null | undefined, amount: number) => {
    const k = (s ?? '').trim();
    if (k) owned.set(k, (owned.get(k) ?? 0) + amount);
  };
  let pool = 0;
  let anchorId: string | null = null;
  // CSIDO lines are charges only: the flat delivery fee, or the regional transport on a mixed invoice.
  const csido = lines.filter((l) => l.jobType === 'CSIDO' && l.revenue > 0);
  for (const l of csido) {
    pool += l.revenue;
    own(l.salesPerson, l.revenue);
    anchorId ??= l.id;
  }
  // The installation trip charge sits inside the first CSIDI line, as the transport rules decided it.
  const firstCsidi = lines.find((l) => l.jobType === 'CSIDI');
  if (firstCsidi && transport?.carrier === 'CSIDI' && transport.scenario > 0) {
    const t = Math.min(transport.scenario, Math.max(firstCsidi.revenue, 0));
    pool += t;
    own(firstCsidi.salesPerson, t);
    anchorId ??= firstCsidi.id;
  }
  pool = r2(pool);
  const n = salesmen.length;
  const share = Math.floor((pool * 100) / n) / 100;
  const shares = salesmen.map((s, i) =>
    i === n - 1 ? r2(pool - share * (n - 1)) : share,
  );
  const deltas = salesmen.map((s, i) => ({
    salesPerson: s,
    delta: r2(shares[i]! - (owned.get(s) ?? 0)),
  }));
  const credited = salesmen.map((s, i) => {
    const mine = lines.filter((l) => (l.salesPerson ?? '').trim() === s);
    const unit = mine.reduce((t, l) => t + l.revenue, 0);
    return {
      salesPerson: s,
      lines: mine.length,
      qty: mine.reduce((t, l) => t + Number(l.qty ?? 0), 0),
      revenue: r2(unit + deltas[i]!.delta),
    };
  });
  const types = new Set(lines.map((l) => l.jobType));
  return {
    invoice,
    salesmen,
    pool,
    anchorId,
    deltas: pool > 0 ? deltas : [],
    credited,
    mixed: types.has('CSIDI') && types.has('CSIDO'),
  };
}

/** Credits of every clubbed invoice in a set of lines (workbook order). */
export function invoiceCredits(
  lines: (CreditLine & { qty?: number })[],
  transportOf: (invoice: string) => CreditTransport | null | undefined,
): InvoiceCredit[] {
  const byInvoice = new Map<string, (CreditLine & { qty?: number })[]>();
  for (const l of lines) {
    if (!l.invDelNo || !['CSIDI', 'CSIDO', 'CSIII'].includes(l.jobType)) continue;
    const k = String(l.invDelNo);
    (byInvoice.get(k) ?? byInvoice.set(k, []).get(k)!).push(l);
  }
  const out: InvoiceCredit[] = [];
  for (const [inv, set] of byInvoice) {
    const c = invoiceCredit(inv, set, transportOf(inv));
    if (c) out.push(c);
  }
  return out;
}

type GroupRow = { key: string; revenue: number; jobs: number; qty: number };

/**
 * Applies the credits to a By Salesperson group: the shared charge moves from the salesman whose line
 * carried it to every salesman on the invoice. Only invoices whose carrying line passed the report
 * filters (anchorPasses) count, so a month or job-type filter keeps working.
 */
export function applyCreditsToGroup(
  rows: GroupRow[],
  credits: InvoiceCredit[],
  anchorPasses: (id: string) => boolean,
): GroupRow[] {
  const map = new Map(rows.map((r) => [r.key, { ...r }]));
  for (const c of credits) {
    if (!c.anchorId || !anchorPasses(c.anchorId)) continue;
    for (const d of c.deltas) {
      const row = map.get(d.salesPerson) ?? { key: d.salesPerson, revenue: 0, jobs: 0, qty: 0 };
      row.revenue = r2(row.revenue + d.delta);
      map.set(d.salesPerson, row);
    }
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue || a.key.localeCompare(b.key));
}
