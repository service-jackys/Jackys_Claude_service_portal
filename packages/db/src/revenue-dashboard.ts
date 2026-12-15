import type { PoolClient } from 'pg';

export type BatchKind = 'revenue' | 'budget';

export type ImportBatch = {
  id: string;
  kind: BatchKind;
  fileName: string;
  fileSha256: string;
  rowCount: number;
  totalAmount: string;
  summary: Record<string, unknown>;
  isActive: boolean;
  uploadedBy: string | null;
  uploadedAt: Date;
  /** The original workbook is still held and can be downloaded as uploaded. */
  hasFile: boolean;
};

const batchColumns = `
  id,
  kind,
  file_name AS "fileName",
  file_sha256 AS "fileSha256",
  row_count AS "rowCount",
  total_amount AS "totalAmount",
  summary,
  is_active AS "isActive",
  uploaded_by AS "uploadedBy",
  uploaded_at AS "uploadedAt",
  (file_bytes IS NOT NULL) AS "hasFile"
`;

export type RevenueLineInput = {
  sourceRow: number | null;
  jobType: string;
  description: string | null;
  invDelNo: string | null;
  csoscOrderNo: string | null;
  orderDate: string | null;
  year: number | null;
  weekNo: number | null;
  monthNo: number | null;
  customer: string | null;
  lpoNo: string | null;
  csoscStatus: string | null;
  jobSheetStatus: string | null;
  salesPerson: string | null;
  qty: number;
  unitPrice: number;
  revenue: number;
  originalJobValue: number;
  billingCode: string | null;
  salesChannel: string | null;
  costStatus: string | null;
  remarks: string | null;
  /** Ref DocNo / date from the workbook's CSIJW / CSIJO sheet (repair jobs). */
  refDocNo?: string | null;
  refDocDt?: string | null;
  custCode?: string | null;
  pricing?: Record<string, unknown> | null;
};

export type BudgetLineInput = {
  section: string;
  lineItem: string;
  period: string;
  amount: number;
  sortOrder: number;
};

export async function createImportBatch(
  client: PoolClient,
  input: {
    kind: BatchKind;
    fileName: string;
    fileSha256: string;
    rowCount: number;
    totalAmount: number;
    summary: Record<string, unknown>;
    uploadedBy: string;
  },
): Promise<ImportBatch> {
  // A new upload replaces the active batch of its kind; the previous one is
  // kept (inactive) as an audit trail of what the dashboards used to show.
  await client.query('UPDATE revenue_import_batches SET is_active = false WHERE kind = $1', [
    input.kind,
  ]);
  const result = await client.query<ImportBatch>(
    `INSERT INTO revenue_import_batches
       (kind, file_name, file_sha256, row_count, total_amount, summary, is_active, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, true, $7)
     RETURNING ${batchColumns}`,
    [
      input.kind,
      input.fileName,
      input.fileSha256,
      input.rowCount,
      input.totalAmount,
      JSON.stringify(input.summary),
      input.uploadedBy,
    ],
  );
  return result.rows[0]!;
}

const REVENUE_CHUNK = 400;

export async function insertRevenueLines(
  client: PoolClient,
  batchId: string,
  lines: RevenueLineInput[],
): Promise<void> {
  for (let start = 0; start < lines.length; start += REVENUE_CHUNK) {
    const chunk = lines.slice(start, start + REVENUE_CHUNK);
    const params: unknown[] = [];
    const rows = chunk.map((line, i) => {
      const base = i * 27;
      params.push(
        batchId,
        line.sourceRow,
        line.jobType,
        line.description,
        line.invDelNo,
        line.csoscOrderNo,
        line.orderDate,
        line.year,
        line.weekNo,
        line.monthNo,
        line.customer,
        line.lpoNo,
        line.csoscStatus,
        line.jobSheetStatus,
        line.salesPerson,
        line.qty,
        line.unitPrice,
        line.revenue,
        line.originalJobValue,
        line.billingCode,
        line.salesChannel,
        line.costStatus,
        line.remarks,
        line.pricing ? JSON.stringify(line.pricing) : null,
        line.refDocNo ?? null,
        line.refDocDt ?? null,
        line.custCode ?? (line.pricing as { custCode?: string | null } | null)?.custCode ?? null,
      );
      return (
        '(' +
        Array.from(
          { length: 27 },
          (_, k) => '$' + (base + k + 1) + (k === 23 ? '::jsonb' : ''),
        ).join(', ') +
        ')'
      );
    });
    await client.query(
      `INSERT INTO revenue_lines
         (batch_id, source_row, job_type, description, inv_del_no, csosc_order_no, order_date,
          year, week_no, month_no, customer, lpo_no, csosc_status, job_sheet_status, sales_person,
          qty, unit_price, revenue, original_job_value, billing_code, sales_channel, cost_status, remarks,
          pricing, ref_doc_no, ref_doc_dt, cust_code)
       VALUES ${rows.join(', ')}`,
      params,
    );
  }
}

export async function insertBudgetLines(
  client: PoolClient,
  batchId: string,
  lines: BudgetLineInput[],
): Promise<void> {
  for (let start = 0; start < lines.length; start += 500) {
    const chunk = lines.slice(start, start + 500);
    const params: unknown[] = [];
    const rows = chunk.map((line, i) => {
      const base = i * 6;
      params.push(batchId, line.section, line.lineItem, line.period, line.amount, line.sortOrder);
      return '(' + Array.from({ length: 6 }, (_, k) => '$' + (base + k + 1)).join(', ') + ')';
    });
    await client.query(
      `INSERT INTO budget_lines (batch_id, section, line_item, period, amount, sort_order)
       VALUES ${rows.join(', ')}`,
      params,
    );
  }
}

export async function listBatches(client: PoolClient, limit = 20): Promise<ImportBatch[]> {
  const result = await client.query<ImportBatch>(
    `SELECT ${batchColumns} FROM revenue_import_batches ORDER BY uploaded_at DESC, id DESC LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export async function findActiveBatch(
  client: PoolClient,
  kind: BatchKind,
): Promise<ImportBatch | null> {
  const result = await client.query<ImportBatch>(
    `SELECT ${batchColumns} FROM revenue_import_batches
     WHERE kind = $1 AND is_active ORDER BY uploaded_at DESC, id DESC LIMIT 1`,
    [kind],
  );
  return result.rows[0] ?? null;
}

// Dimensions a report can be filtered by or grouped on. Each maps to a SQL
// expression over revenue_lines -- always from this fixed whitelist, never
// from request text, so the generated SQL stays injection-safe.
export const REVENUE_DIMENSIONS = {
  year: 'year',
  month: 'month_no',
  week: 'week_no',
  period: "to_char(make_date(year, month_no, 1), 'YYYY-MM')",
  yearWeek: "(year::text || '-W' || lpad(week_no::text, 2, '0'))",
  jobType: 'job_type',
  channel: "COALESCE(NULLIF(sales_channel, ''), 'UNASSIGNED')",
  salesPerson: "COALESCE(NULLIF(sales_person, ''), 'UNASSIGNED')",
  customer: "COALESCE(NULLIF(customer, ''), 'UNKNOWN')",
  costStatus: "COALESCE(NULLIF(cost_status, ''), 'UNKNOWN')",
  billingCode: "COALESCE(NULLIF(billing_code, ''), 'UNKNOWN')",
  jobStatus: "COALESCE(NULLIF(job_sheet_status, ''), 'UNKNOWN')",
  orderStatus: "COALESCE(NULLIF(csosc_status, ''), 'UNKNOWN')",
  // CSIJO only (NULL for every other job type, so it never shows in other
  // breakdowns). A label, not a rule: it mirrors the "Actual ERP job value"
  // basis in pricing-logic.ts and changes no revenue figure.
  csijoBasis: `(CASE WHEN upper(job_type) = 'CSIJO' THEN
      CASE WHEN COALESCE(original_job_value, 0) > 0 AND abs(revenue - qty * unit_price) > 0.01
        THEN 'Original invoice' ELSE 'Channel-billed' END
    END)`,
} as const;

export type RevenueDimension = keyof typeof REVENUE_DIMENSIONS;

// Pre-defined data-quality / finance exception checks.
export const REVENUE_EXCEPTIONS = {
  billingReview: {
    label: 'Billing code needs review',
    description:
      'The billing code could not be derived from the job remarks (HAA / INS not stated).',
    sql: "billing_code = 'REVIEW'",
  },
  channelReview: {
    label: 'Sales channel needs review',
    description: 'The remarks do not say HAA or INS, so the channel is undecided.',
    sql: "sales_channel = 'REVIEW'",
  },
  costReview: {
    label: 'Cost status needs review',
    description:
      'Cost status is REVIEW or ZERO COST - REVIEW; the revenue rule could not be applied cleanly.',
    sql: "cost_status ILIKE '%REVIEW%'",
  },
  zeroRevenue: {
    label: 'Zero-revenue jobs',
    description:
      'Jobs that produce no revenue: zero-cost RWR, and the extra CSIDO lines of an invoice, because its single flat CSIDO charge sits on the first CSIDO line.',
    sql: 'revenue = 0',
  },
  // Delivery / installation lines built from the ERP net-sale report (workbook
  // revision of 15 Oct 2026) have no CSOSC order behind them by design, so the
  // CSOSC check leaves them out. Older uploads carry no such flag.
  // (The separate "Order not Approved" check was removed: it was always the same
  // lines, because a failed lookup leaves the status blank.)
  unmatchedOrder: {
    label: 'No matching CSOSC order',
    description:
      "The job's CSOSC order number was not found in the CSOSC export inside the workbook, so its LPO and approval status could not be read. This is usually an older order that falls before the first order in the export, or a Direct job with no CSOSC order. Lines priced from the ERP net-sale report have no CSOSC order and are not checked.",
    sql: "lpo_no = 'UNMATCHED CSOSC' AND COALESCE(pricing->>'erpSourced', 'false') <> 'true'",
  },
  noCustomer: {
    label: 'Missing customer',
    description: 'No customer name on the row.',
    sql: "COALESCE(customer, '') = ''",
  },
} as const;

export type RevenueExceptionKey = keyof typeof REVENUE_EXCEPTIONS;

export type RevenueFilters = Partial<Record<RevenueDimension, string>> & {
  exception?: RevenueExceptionKey;
  search?: string;
};

function filterClause(
  batchId: string,
  filters: RevenueFilters,
  options: { ignore?: RevenueDimension[] } = {},
): { where: string; params: unknown[] } {
  const params: unknown[] = [batchId];
  const where = ['batch_id = $1'];
  for (const dimension of Object.keys(REVENUE_DIMENSIONS) as RevenueDimension[]) {
    const value = filters[dimension];
    if (value === undefined || value === '' || options.ignore?.includes(dimension)) continue;
    params.push(value);
    where.push(`${REVENUE_DIMENSIONS[dimension]}::text = $${params.length}`);
  }
  if (filters.exception) where.push('(' + REVENUE_EXCEPTIONS[filters.exception].sql + ')');
  if (filters.search) {
    params.push('%' + filters.search.replace(/[%_\\]/g, (c) => '\\' + c) + '%');
    const p = '$' + params.length;
    where.push(
      `(customer ILIKE ${p} OR inv_del_no ILIKE ${p} OR csosc_order_no ILIKE ${p} OR remarks ILIKE ${p} OR sales_person ILIKE ${p})`,
    );
  }
  return { where: where.join(' AND '), params };
}

type Totals = { revenue: string; jobs: string; qty: string };

async function totalsFor(client: PoolClient, f: { where: string; params: unknown[] }) {
  const totals = await client.query<Totals>(
    `SELECT COALESCE(SUM(revenue), 0) AS revenue, COUNT(*) AS jobs, COALESCE(SUM(qty), 0) AS qty
     FROM revenue_lines WHERE ${f.where}`,
    f.params,
  );
  const t = totals.rows[0]!;
  return { revenue: Number(t.revenue), jobs: Number(t.jobs), qty: Number(t.qty) };
}

export async function revenueGroup(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  dimension: RevenueDimension,
  limit = 500,
) {
  const f = filterClause(batchId, filters);
  const expr = REVENUE_DIMENSIONS[dimension];
  const rows = await client.query<{ key: string; revenue: string; jobs: string; qty: string }>(
    `SELECT ${expr}::text AS key, COALESCE(SUM(revenue), 0) AS revenue, COUNT(*) AS jobs,
            COALESCE(SUM(qty), 0) AS qty
     FROM revenue_lines WHERE ${f.where} AND ${expr} IS NOT NULL
     GROUP BY 1 ORDER BY SUM(revenue) DESC, 1 LIMIT ${Math.min(Math.max(limit, 1), 2000)}`,
    f.params,
  );
  return {
    totals: await totalsFor(client, f),
    rows: rows.rows.map((r) => ({
      key: r.key,
      revenue: Number(r.revenue),
      jobs: Number(r.jobs),
      qty: Number(r.qty),
    })),
  };
}

// Two-way pivot (e.g. month x job type) used by the stacked charts and the
// finance matrix reports.
export async function revenueMatrix(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  rowDimension: RevenueDimension,
  columnDimension: RevenueDimension,
) {
  const f = filterClause(batchId, filters);
  const r = REVENUE_DIMENSIONS[rowDimension];
  const c = REVENUE_DIMENSIONS[columnDimension];
  const cells = await client.query<{
    row: string;
    col: string;
    revenue: string;
    jobs: string;
    qty: string;
  }>(
    `SELECT ${r}::text AS row, ${c}::text AS col, COALESCE(SUM(revenue), 0) AS revenue,
            COUNT(*) AS jobs, COALESCE(SUM(qty), 0) AS qty
     FROM revenue_lines WHERE ${f.where} AND ${r} IS NOT NULL AND ${c} IS NOT NULL
     GROUP BY 1, 2 ORDER BY 1, 2`,
    f.params,
  );
  return {
    totals: await totalsFor(client, f),
    cells: cells.rows.map((x) => ({
      row: x.row,
      col: x.col,
      revenue: Number(x.revenue),
      jobs: Number(x.jobs),
      qty: Number(x.qty),
    })),
  };
}

export async function revenueExceptions(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
) {
  const base = filterClause(batchId, { ...filters, exception: undefined });
  const out = [];
  for (const [key, def] of Object.entries(REVENUE_EXCEPTIONS)) {
    const result = await client.query<{ jobs: string; revenue: string }>(
      `SELECT COUNT(*) AS jobs, COALESCE(SUM(revenue), 0) AS revenue
       FROM revenue_lines WHERE ${base.where} AND (${def.sql})`,
      base.params,
    );
    out.push({
      key,
      label: def.label,
      description: def.description,
      jobs: Number(result.rows[0]!.jobs),
      revenue: Number(result.rows[0]!.revenue),
    });
  }
  return { totals: await totalsFor(client, base), exceptions: out };
}

export async function revenueSummary(client: PoolClient, batchId: string, filters: RevenueFilters) {
  const f = filterClause(batchId, filters);
  const years = await client.query<{ year: number }>(
    `SELECT DISTINCT year FROM revenue_lines WHERE batch_id = $1 AND year IS NOT NULL ORDER BY year`,
    [batchId],
  );
  const distinct = async (dimension: RevenueDimension) =>
    (
      await client.query<{ v: string }>(
        `SELECT DISTINCT ${REVENUE_DIMENSIONS[dimension]}::text AS v FROM revenue_lines
         WHERE batch_id = $1 AND ${REVENUE_DIMENSIONS[dimension]} IS NOT NULL ORDER BY 1`,
        [batchId],
      )
    ).rows.map((r) => r.v);
  const weeksClause = filterClause(batchId, { year: filters.year, month: filters.month });
  const weeks = await client.query<{ v: string }>(
    `SELECT DISTINCT week_no::text AS v FROM revenue_lines
     WHERE ${weeksClause.where} AND week_no IS NOT NULL ORDER BY 1`,
    weeksClause.params,
  );
  const rates = await client.query<{ summary: { rates?: unknown } }>(
    `SELECT summary FROM revenue_import_batches WHERE id = $1`,
    [batchId],
  );
  // The master Excel figure for the same filters, so the Overview can set it beside the portal figure.
  const workbook = await client.query<{ workbook: string }>(
    `SELECT COALESCE(SUM(COALESCE(workbook_revenue, revenue)), 0) AS workbook
     FROM revenue_lines WHERE ${f.where}`,
    f.params,
  );
  return {
    totals: {
      ...(await totalsFor(client, f)),
      workbookRevenue: Math.round(Number(workbook.rows[0]?.workbook ?? 0) * 100) / 100,
    },
    rates: rates.rows[0]?.summary?.rates ?? [],
    options: {
      years: years.rows.map((r) => r.year),
      weeks: weeks.rows.map((r) => r.v).sort((a, b) => Number(a) - Number(b)),
      jobTypes: await distinct('jobType'),
      channels: await distinct('channel'),
      costStatuses: await distinct('costStatus'),
      csijoBases: await distinct('csijoBasis'),
    },
  };
}

const lineColumns = `
  id, source_row AS "sourceRow", job_type AS "jobType", description,
  inv_del_no AS "invDelNo", csosc_order_no AS "csoscOrderNo", order_date::text AS "orderDate",
  year, week_no AS "weekNo", month_no AS "month", customer, lpo_no AS "lpoNo",
  csosc_status AS "orderStatus", job_sheet_status AS "jobSheetStatus",
  sales_person AS "salesPerson", qty, unit_price AS "unitPrice", revenue,
  original_job_value AS "originalJobValue", billing_code AS "billingCode",
  ${REVENUE_DIMENSIONS.csijoBasis} AS "csijoBasis",
  sales_channel AS "salesChannel", cost_status AS "costStatus", remarks,
  COALESCE(NULLIF(ref_doc_no, ''), pricing->>'refDocNo') AS "refDocNo", ref_doc_dt AS "refDocDt",
  COALESCE(NULLIF(cust_code, ''), pricing->>'custCode') AS "custCode",
  pricing->>'erpBrand' AS "erpBrand"
`;

/**
 * Every Delivery & Installation line (CSIDI / CSIDO / CSIII) of one Inv/Del No,
 * matched the way the portal comparison matches it (ignoring case and spaces).
 */
export async function revenueDandiInvoiceLines(
  client: PoolClient,
  batchId: string,
  invoice: string,
) {
  const rows = await client.query(
    `SELECT ${lineColumns}, COALESCE(workbook_revenue, revenue)::float8 AS "workbookRevenue", pricing
     FROM revenue_lines
     WHERE batch_id = $1 AND upper(btrim(inv_del_no)) = upper(btrim($2))
       AND upper(job_type) IN ('CSIDI', 'CSIDO', 'CSIII')
     ORDER BY source_row, id`,
    [batchId, invoice],
  );
  return rows.rows;
}

export async function revenueLines(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  page: number,
  pageSize: number,
) {
  const f = filterClause(batchId, filters);
  const totals = await client.query<{ total: string; revenue: string; qty: string }>(
    `SELECT COUNT(*) AS total, COALESCE(SUM(revenue), 0) AS revenue, COALESCE(SUM(qty), 0) AS qty
     FROM revenue_lines WHERE ${f.where}`,
    f.params,
  );
  const params = [...f.params, pageSize, (page - 1) * pageSize];
  const rows = await client.query(
    `SELECT ${lineColumns}
     FROM revenue_lines WHERE ${f.where}
     ORDER BY order_date DESC NULLS LAST, id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    items: rows.rows,
    total: Number(totals.rows[0]!.total),
    revenue: Number(totals.rows[0]!.revenue),
    qty: Number(totals.rows[0]!.qty),
  };
}

export async function revenueExportLines(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  limit = 50000,
) {
  const f = filterClause(batchId, filters);
  const rows = await client.query(
    `SELECT ${lineColumns}, workbook_revenue::float8 AS "workbookRevenue", pricing FROM revenue_lines WHERE ${f.where}
     ORDER BY order_date DESC NULLS LAST, id DESC LIMIT ${limit}`,
    f.params,
  );
  return rows.rows;
}

// The ERP numbers each document series on its own, so a repair invoice (CSIJO / CSIJW) can carry the
// same number as an unrelated delivery or installation invoice (CSIDI / CSIDO / CSIII). An invoice is
// therefore identified by its number and its job family.
export type InvoiceFamily = 'repair' | 'delivery';
export const invoiceFamilyOf = (jobType: string): InvoiceFamily =>
  jobType === 'CSIJO' || jobType === 'CSIJW' ? 'repair' : 'delivery';
const FAMILY_SQL = `CASE WHEN job_type IN ('CSIJO', 'CSIJW') THEN 'repair' ELSE 'delivery' END`;

export type RevenueInvoiceRow = {
  invoice: string;
  family: InvoiceFamily;
  key: string;
  customer: string | null;
  date: string | null;
  jobTypes: string[];
  salesPerson: string | null;
  /** Every salesman on the invoice's lines (two or more = a clubbed invoice). */
  salesmen: string[];
  /** Distinct customers on the invoice's lines (1 for almost all invoices). */
  customers: number;
  lines: number;
  revenue: number;
};

// Distinct invoices (inv_del_no) matching the filters, newest first. Feeds the
// invoice picker of the "Logic applied" worked example.
export async function revenueInvoiceList(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  limit = 300,
): Promise<RevenueInvoiceRow[]> {
  const f = filterClause(batchId, filters);
  const rows = await client.query<{
    invoice: string;
    family: InvoiceFamily;
    customer: string | null;
    date: string | null;
    jobTypes: string[];
    salesPerson: string | null;
    salesmen: string[] | null;
    customers: string;
    lines: string;
    revenue: string;
  }>(
    `SELECT inv_del_no AS invoice, ${FAMILY_SQL} AS family,
            (array_agg(customer ORDER BY source_row NULLS LAST, id) FILTER (WHERE customer IS NOT NULL AND customer <> ''))[1] AS customer,
            COUNT(DISTINCT NULLIF(customer, '')) AS customers, MIN(order_date)::text AS date,
            array_agg(DISTINCT job_type ORDER BY job_type) AS "jobTypes",
            (array_agg(NULLIF(sales_person, '') ORDER BY source_row NULLS LAST, id) FILTER (WHERE NULLIF(sales_person, '') IS NOT NULL))[1] AS "salesPerson",
            array_agg(DISTINCT NULLIF(sales_person, '')) FILTER (WHERE NULLIF(sales_person, '') IS NOT NULL) AS salesmen,
            COUNT(*) AS lines, COALESCE(SUM(revenue), 0) AS revenue
     FROM revenue_lines WHERE ${f.where} AND inv_del_no IS NOT NULL AND inv_del_no <> ''
     GROUP BY inv_del_no, ${FAMILY_SQL}
     ORDER BY MIN(order_date) DESC NULLS LAST, inv_del_no DESC, 2 LIMIT ${Math.floor(limit)}`,
    f.params,
  );
  // A sales person filter keeps only that salesman's lines above; the invoice's other salesmen still count.
  const all = new Map<string, { salesmen: string[]; customers: number }>();
  if (rows.rows.length) {
    const more = await client.query<{
      invoice: string;
      salesmen: string[] | null;
      customers: string;
    }>(
      `SELECT inv_del_no AS invoice,
              array_agg(DISTINCT NULLIF(sales_person, '')) FILTER (WHERE NULLIF(sales_person, '') IS NOT NULL) AS salesmen,
              COUNT(DISTINCT NULLIF(customer, '')) AS customers
         FROM revenue_lines WHERE batch_id = $1 AND inv_del_no = ANY($2::text[])
        GROUP BY inv_del_no`,
      [batchId, rows.rows.map((r) => r.invoice)],
    );
    for (const m of more.rows)
      all.set(m.invoice, { salesmen: m.salesmen ?? [], customers: Number(m.customers) });
  }
  return rows.rows.map((r) => ({
    ...r,
    salesmen: all.get(r.invoice)?.salesmen ?? r.salesmen ?? [],
    customers: all.get(r.invoice)?.customers ?? Number(r.customers),
    key: `${r.invoice}::${r.family}`,
    lines: Number(r.lines),
    revenue: Number(r.revenue),
  }));
}

// Sales persons with invoices under the given filters (the sales person filter itself ignored),
// for the worked-example picker (#253).
export async function revenueInvoiceSalesPersons(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
): Promise<string[]> {
  const f = filterClause(batchId, filters, { ignore: ['salesPerson'] });
  const rows = await client.query<{ name: string }>(
    `SELECT DISTINCT ${REVENUE_DIMENSIONS.salesPerson} AS name
       FROM revenue_lines WHERE ${f.where} AND inv_del_no IS NOT NULL AND inv_del_no <> ''
      ORDER BY 1`,
    f.params,
  );
  return rows.rows.map((r) => r.name);
}

// Every line (all job types) of the given invoices, in workbook order.
export async function revenueInvoiceLines(client: PoolClient, batchId: string, invoices: string[]) {
  const rows = await client.query(
    `SELECT ${lineColumns}, COALESCE(workbook_revenue, revenue) AS "workbookRevenue", pricing FROM revenue_lines
     WHERE batch_id = $1 AND inv_del_no = ANY($2::text[])
     ORDER BY inv_del_no, source_row, id`,
    [batchId, invoices],
  );
  return rows.rows;
}

export async function budgetVsActual(
  client: PoolClient,
  budgetBatchId: string,
  revenueBatchId: string | null,
) {
  const budget = await client.query<{
    section: string;
    lineItem: string;
    period: string;
    amount: string;
    sortOrder: number;
  }>(
    `SELECT section, line_item AS "lineItem", to_char(period, 'YYYY-MM') AS period, amount,
            sort_order AS "sortOrder"
     FROM budget_lines WHERE batch_id = $1 ORDER BY sort_order, period`,
    [budgetBatchId],
  );
  let actual: { period: string; revenue: string; qty: string }[] = [];
  if (revenueBatchId) {
    const result = await client.query<{ period: string; revenue: string; qty: string }>(
      `SELECT to_char(make_date(year, month_no, 1), 'YYYY-MM') AS period,
              SUM(revenue) AS revenue, SUM(qty) AS qty
       FROM revenue_lines
       WHERE batch_id = $1 AND year IS NOT NULL AND month_no BETWEEN 1 AND 12
       GROUP BY 1 ORDER BY 1`,
      [revenueBatchId],
    );
    actual = result.rows;
  }
  return { budget: budget.rows, actual };
}

/**
 * Keep the original workbook of this batch and drop the bytes from older
 * batches of the same kind (their rows stay as history).
 */
export async function saveBatchFile(
  client: PoolClient,
  batchId: string,
  kind: BatchKind,
  bytes: Buffer,
): Promise<void> {
  await client.query(`UPDATE revenue_import_batches SET file_bytes = $2 WHERE id = $1::bigint`, [
    batchId,
    bytes,
  ]);
  await client.query(
    `UPDATE revenue_import_batches SET file_bytes = NULL
      WHERE kind = $1 AND id <> $2::bigint AND file_bytes IS NOT NULL`,
    [kind, batchId],
  );
}

export type BatchFile = ImportBatch & { bytes: Buffer | null };

export async function findBatchFile(
  client: PoolClient,
  batchId: string,
): Promise<BatchFile | null> {
  const result = await client.query<BatchFile>(
    `SELECT ${batchColumns}, file_bytes AS bytes FROM revenue_import_batches WHERE id = $1::bigint`,
    [batchId],
  );
  return result.rows[0] ?? null;
}

export async function revenueLinesForBatch(
  client: PoolClient,
  batchId: string,
): Promise<RevenueLineInput[]> {
  const result = await client.query<RevenueLineInput>(
    `SELECT source_row AS "sourceRow", job_type AS "jobType", description, inv_del_no AS "invDelNo",
            csosc_order_no AS "csoscOrderNo", to_char(order_date, 'YYYY-MM-DD') AS "orderDate",
            year, week_no AS "weekNo", month_no AS "monthNo", customer, lpo_no AS "lpoNo",
            csosc_status AS "csoscStatus", job_sheet_status AS "jobSheetStatus",
            sales_person AS "salesPerson", qty::float8 AS qty, unit_price::float8 AS "unitPrice",
            revenue::float8 AS revenue, original_job_value::float8 AS "originalJobValue",
            billing_code AS "billingCode", sales_channel AS "salesChannel",
            cost_status AS "costStatus", remarks
       FROM revenue_lines WHERE batch_id = $1::bigint ORDER BY id`,
    [batchId],
  );
  return result.rows;
}

export async function budgetLinesForBatch(
  client: PoolClient,
  batchId: string,
): Promise<BudgetLineInput[]> {
  const result = await client.query<BudgetLineInput>(
    `SELECT section, line_item AS "lineItem", to_char(period, 'YYYY-MM-DD') AS period,
            amount::float8 AS amount, sort_order AS "sortOrder"
       FROM budget_lines WHERE batch_id = $1::bigint ORDER BY sort_order, period`,
    [batchId],
  );
  return result.rows;
}

// Lines of delivery documents that carry more than one salesman (clubbed invoices), for the credited
// By Salesperson figures. Not filtered: the filters decide afterwards which of these count.
export async function revenueClubbedLines(client: PoolClient, batchId: string) {
  const rows = await client.query<{
    id: string;
    invDelNo: string;
    jobType: string;
    salesPerson: string | null;
    revenue: string;
    qty: string;
  }>(
    `SELECT id::text AS id, inv_del_no AS "invDelNo", job_type AS "jobType",
            NULLIF(sales_person, '') AS "salesPerson", revenue::text AS revenue, qty::text AS qty
       FROM revenue_lines
      WHERE batch_id = $1 AND job_type IN ('CSIDI', 'CSIDO', 'CSIII') AND inv_del_no IN (
        SELECT inv_del_no FROM revenue_lines
         WHERE batch_id = $1 AND job_type IN ('CSIDI', 'CSIDO', 'CSIII')
           AND inv_del_no IS NOT NULL AND inv_del_no <> '' AND NULLIF(sales_person, '') IS NOT NULL
         GROUP BY inv_del_no HAVING COUNT(DISTINCT NULLIF(sales_person, '')) > 1)
      ORDER BY inv_del_no, source_row NULLS LAST, id`,
    [batchId],
  );
  return rows.rows.map((r) => ({ ...r, revenue: Number(r.revenue), qty: Number(r.qty) }));
}

/** Date and customer of each clubbed invoice (the first line's), for the Clubbed jobs report. */
export async function revenueInvoiceInfo(
  client: PoolClient,
  batchId: string,
  invoices: string[],
): Promise<Map<string, { date: string | null; customer: string | null }>> {
  const out = new Map<string, { date: string | null; customer: string | null }>();
  if (!invoices.length) return out;
  const rows = await client.query<{ inv: string; date: string | null; customer: string | null }>(
    `SELECT inv_del_no AS inv, MIN(order_date)::text AS date, MIN(NULLIF(customer, '')) AS customer
       FROM revenue_lines
      WHERE batch_id = $1 AND inv_del_no = ANY($2::text[])
      GROUP BY inv_del_no`,
    [batchId, invoices],
  );
  for (const r of rows.rows) out.set(r.inv, { date: r.date, customer: r.customer });
  return out;
}

// Which of the given lines pass the report filters (the sales person filter ignored: the credited
// figures apply that filter on the credited salesman).
export async function revenueIdsPassing(
  client: PoolClient,
  batchId: string,
  filters: RevenueFilters,
  ids: string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const f = filterClause(batchId, filters, { ignore: ['salesPerson'] });
  const rows = await client.query<{ id: string }>(
    `SELECT id::text AS id FROM revenue_lines WHERE ${f.where} AND id::text = ANY($${f.params.length + 1}::text[])`,
    [...f.params, ids],
  );
  return new Set(rows.rows.map((r) => r.id));
}
