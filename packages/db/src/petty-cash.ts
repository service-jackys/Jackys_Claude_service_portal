import type { PoolClient } from 'pg';

export type PettySettings = {
  floatAmount: number;
  lowCashAlert: number;
  largeExpenseLimit: number;
  custodianProfileId: string | null;
  custodianName: string | null;
};
export type PettyCategory = { id: string; name: string; acHead: string | null; active: boolean };
export type PettyFile = {
  id: string;
  expenseId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
};
export type PettyExpense = {
  id: string;
  spentOn: string;
  categoryId: string;
  categoryName: string;
  description: string;
  supplier: string;
  supplierTrn: string | null;
  invoiceNo: string | null;
  jobCardRef: string | null;
  totalAmount: number;
  vatAmount: number;
  paidFrom: 'float' | 'own';
  paidByName: string | null;
  largeNote: string | null;
  enteredByName: string | null;
};
export type PettyVoucher = {
  id: string;
  periodMonth: string;
  voucherNo: string;
  status: 'draft' | 'submitted' | 'checked' | 'approved' | 'released';
  floatAmount: number;
  countedCash: number | null;
  cashNote: string | null;
  reopenReason: string | null;
  submittedByName: string | null;
  submittedAt: Date | null;
  checkedByName: string | null;
  checkedAt: Date | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  releasedByName: string | null;
  releasedAt: Date | null;
  scanFileName: string | null;
  scanContentType: string | null;
  scanStorageKey: string | null;
};

const num = (value: unknown) => Number(value ?? 0);

export async function readPettySettings(client: PoolClient): Promise<PettySettings> {
  const { rows } = await client.query(`
    SELECT s.float_amount, s.low_cash_alert, s.large_expense_limit, s.custodian_profile_id::text AS custodian_id, p.display_name AS custodian_name
    FROM petty_cash_settings s LEFT JOIN profiles p ON p.id = s.custodian_profile_id WHERE s.id = 1`);
  const row = rows[0];
  return {
    floatAmount: num(row.float_amount),
    lowCashAlert: num(row.low_cash_alert),
    largeExpenseLimit: num(row.large_expense_limit),
    custodianProfileId: row.custodian_id,
    custodianName: row.custodian_name,
  };
}
export async function savePettySettings(
  client: PoolClient,
  data: {
    floatAmount: number;
    lowCashAlert: number;
    largeExpenseLimit: number;
    custodianProfileId: string | null;
  },
) {
  await client.query(
    `UPDATE petty_cash_settings SET float_amount = $1, low_cash_alert = $2, large_expense_limit = $3,
       custodian_profile_id = $4, updated_at = now() WHERE id = 1`,
    [data.floatAmount, data.lowCashAlert, data.largeExpenseLimit, data.custodianProfileId],
  );
}
export async function listPettyCategories(client: PoolClient): Promise<PettyCategory[]> {
  const { rows } = await client.query(
    `SELECT id::text, name, ac_head AS "acHead", active FROM petty_cash_categories ORDER BY sort_order, id`,
  );
  return rows;
}
export async function replacePettyCategories(
  client: PoolClient,
  categories: Array<{ id: string | null; name: string; acHead: string | null; active: boolean }>,
) {
  let order = 0;
  for (const category of categories) {
    order += 1;
    if (category.id) {
      await client.query(
        `UPDATE petty_cash_categories SET name = $2, ac_head = $3, active = $4, sort_order = $5 WHERE id = $1`,
        [category.id, category.name, category.acHead, category.active, order],
      );
    } else {
      await client.query(
        `INSERT INTO petty_cash_categories (name, ac_head, active, sort_order) VALUES ($1, $2, $3, $4)`,
        [category.name, category.acHead, category.active, order],
      );
    }
  }
}
export async function listPettyLogins(client: PoolClient) {
  const { rows } = await client.query(
    `SELECT id::text, display_name AS name, email FROM profiles WHERE active ORDER BY display_name`,
  );
  return rows as Array<{ id: string; name: string; email: string }>;
}

const expenseSelect = `
  SELECT e.id::text, to_char(e.spent_on, 'YYYY-MM-DD') AS "spentOn", e.category_id::text AS "categoryId",
    c.name AS "categoryName", e.description, e.supplier, e.supplier_trn AS "supplierTrn",
    e.invoice_no AS "invoiceNo", e.job_card_ref AS "jobCardRef", e.total_amount AS "totalAmount",
    e.vat_amount AS "vatAmount", e.paid_from AS "paidFrom", e.paid_by_name AS "paidByName",
    e.large_note AS "largeNote", p.display_name AS "enteredByName"
  FROM petty_cash_expenses e
  JOIN petty_cash_categories c ON c.id = e.category_id
  LEFT JOIN profiles p ON p.id = e.entered_by`;
const mapExpense = (row: Record<string, unknown>): PettyExpense => ({
  ...(row as unknown as PettyExpense),
  totalAmount: num(row.totalAmount),
  vatAmount: num(row.vatAmount),
});
export async function listPettyExpenses(
  client: PoolClient,
  monthStart: string,
): Promise<PettyExpense[]> {
  const { rows } = await client.query(
    `${expenseSelect} WHERE e.spent_on >= $1::date AND e.spent_on < ($1::date + interval '1 month')
     ORDER BY e.spent_on DESC, e.id DESC`,
    [monthStart],
  );
  return rows.map(mapExpense);
}
export async function findPettyExpense(
  client: PoolClient,
  id: string,
): Promise<PettyExpense | null> {
  const { rows } = await client.query(`${expenseSelect} WHERE e.id = $1`, [id]);
  return rows[0] ? mapExpense(rows[0]) : null;
}
export async function insertPettyExpense(
  client: PoolClient,
  data: {
    spentOn: string;
    categoryId: string;
    description: string;
    supplier: string;
    supplierTrn: string | null;
    invoiceNo: string | null;
    jobCardRef: string | null;
    totalAmount: number;
    vatAmount: number;
    paidFrom: string;
    paidByName: string | null;
    largeNote: string | null;
    enteredBy: string;
  },
): Promise<string> {
  const { rows } = await client.query(
    `INSERT INTO petty_cash_expenses (spent_on, category_id, description, supplier, supplier_trn, invoice_no,
       job_card_ref, total_amount, vat_amount, paid_from, paid_by_name, large_note, entered_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::text`,
    [
      data.spentOn,
      data.categoryId,
      data.description,
      data.supplier,
      data.supplierTrn,
      data.invoiceNo,
      data.jobCardRef,
      data.totalAmount,
      data.vatAmount,
      data.paidFrom,
      data.paidByName,
      data.largeNote,
      data.enteredBy,
    ],
  );
  return rows[0].id;
}
export async function updatePettyExpense(
  client: PoolClient,
  id: string,
  data: {
    spentOn: string;
    categoryId: string;
    description: string;
    supplier: string;
    supplierTrn: string | null;
    invoiceNo: string | null;
    jobCardRef: string | null;
    totalAmount: number;
    vatAmount: number;
    paidFrom: string;
    paidByName: string | null;
    largeNote: string | null;
  },
) {
  await client.query(
    `UPDATE petty_cash_expenses SET spent_on=$2, category_id=$3, description=$4, supplier=$5, supplier_trn=$6,
       invoice_no=$7, job_card_ref=$8, total_amount=$9, vat_amount=$10, paid_from=$11, paid_by_name=$12, large_note=$13
     WHERE id = $1`,
    [
      id,
      data.spentOn,
      data.categoryId,
      data.description,
      data.supplier,
      data.supplierTrn,
      data.invoiceNo,
      data.jobCardRef,
      data.totalAmount,
      data.vatAmount,
      data.paidFrom,
      data.paidByName,
      data.largeNote,
    ],
  );
}
export async function deletePettyExpense(client: PoolClient, id: string): Promise<string[]> {
  const files = await client.query(
    `SELECT storage_key FROM petty_cash_files WHERE expense_id = $1`,
    [id],
  );
  await client.query(`DELETE FROM petty_cash_expenses WHERE id = $1`, [id]);
  return files.rows.map((row) => row.storage_key as string);
}
export async function insertPettyFile(
  client: PoolClient,
  data: {
    expenseId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    storageKey: string;
    uploadedBy: string;
  },
) {
  await client.query(
    `INSERT INTO petty_cash_files (expense_id, file_name, content_type, size_bytes, storage_key, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      data.expenseId,
      data.fileName,
      data.contentType,
      data.sizeBytes,
      data.storageKey,
      data.uploadedBy,
    ],
  );
}
export async function listPettyFiles(
  client: PoolClient,
  expenseIds: string[],
): Promise<PettyFile[]> {
  if (!expenseIds.length) return [];
  const { rows } = await client.query(
    `SELECT id::text, expense_id::text AS "expenseId", file_name AS "fileName", content_type AS "contentType",
       size_bytes::int AS "sizeBytes", storage_key AS "storageKey"
     FROM petty_cash_files WHERE expense_id = ANY($1::bigint[]) ORDER BY id`,
    [expenseIds],
  );
  return rows;
}
export async function findPettyFile(client: PoolClient, id: string): Promise<PettyFile | null> {
  const { rows } = await client.query(
    `SELECT id::text, expense_id::text AS "expenseId", file_name AS "fileName", content_type AS "contentType",
       size_bytes::int AS "sizeBytes", storage_key AS "storageKey" FROM petty_cash_files WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}
export async function deletePettyFile(client: PoolClient, id: string) {
  await client.query(`DELETE FROM petty_cash_files WHERE id = $1`, [id]);
}

const voucherSelect = `
  SELECT v.id::text, to_char(v.period_month, 'YYYY-MM-DD') AS "periodMonth", v.voucher_no AS "voucherNo", v.status,
    v.float_amount AS "floatAmount", v.counted_cash AS "countedCash", v.cash_note AS "cashNote",
    v.reopen_reason AS "reopenReason",
    sb.display_name AS "submittedByName", v.submitted_at AS "submittedAt",
    cb.display_name AS "checkedByName", v.checked_at AS "checkedAt",
    ab.display_name AS "approvedByName", v.approved_at AS "approvedAt",
    rb.display_name AS "releasedByName", v.released_at AS "releasedAt",
    v.scan_file_name AS "scanFileName", v.scan_content_type AS "scanContentType", v.scan_storage_key AS "scanStorageKey"
  FROM petty_cash_vouchers v
  LEFT JOIN profiles sb ON sb.id = v.submitted_by LEFT JOIN profiles cb ON cb.id = v.checked_by
  LEFT JOIN profiles ab ON ab.id = v.approved_by LEFT JOIN profiles rb ON rb.id = v.released_by`;
const mapVoucher = (row: Record<string, unknown>): PettyVoucher => ({
  ...(row as unknown as PettyVoucher),
  floatAmount: num(row.floatAmount),
  countedCash: row.countedCash === null ? null : num(row.countedCash),
});
export async function findPettyVoucher(
  client: PoolClient,
  monthStart: string,
): Promise<PettyVoucher | null> {
  const { rows } = await client.query(`${voucherSelect} WHERE v.period_month = $1::date`, [
    monthStart,
  ]);
  return rows[0] ? mapVoucher(rows[0]) : null;
}
export async function listPettyVouchers(client: PoolClient): Promise<PettyVoucher[]> {
  const { rows } = await client.query(`${voucherSelect} ORDER BY v.period_month DESC`);
  return rows.map(mapVoucher);
}
export async function createPettyVoucher(
  client: PoolClient,
  monthStart: string,
  voucherNo: string,
  floatAmount: number,
) {
  await client.query(
    `INSERT INTO petty_cash_vouchers (period_month, voucher_no, float_amount) VALUES ($1::date, $2, $3)
     ON CONFLICT (period_month) DO NOTHING`,
    [monthStart, voucherNo, floatAmount],
  );
}
export async function updatePettyVoucher(
  client: PoolClient,
  monthStart: string,
  set: Record<string, unknown>,
) {
  const keys = Object.keys(set);
  const sql = keys.map((key, index) => `${key} = $${index + 2}`).join(', ');
  await client.query(`UPDATE petty_cash_vouchers SET ${sql} WHERE period_month = $1::date`, [
    monthStart,
    ...keys.map((key) => set[key]),
  ]);
}
// Money still with the float: spent from the float and owed to staff on every month whose voucher
// has not been released yet (a month with no voucher counts as not released).
export async function readPettyBalances(client: PoolClient) {
  const { rows } = await client.query(`
    SELECT
      coalesce(sum(e.total_amount) FILTER (WHERE e.paid_from = 'float'), 0) AS float_open,
      coalesce(sum(e.total_amount) FILTER (WHERE e.paid_from = 'own'), 0) AS own_open,
      count(*) FILTER (WHERE e.paid_from = 'float')::int AS float_count,
      count(*) FILTER (WHERE e.paid_from = 'own')::int AS own_count
    FROM petty_cash_expenses e
    LEFT JOIN petty_cash_vouchers v ON v.period_month = date_trunc('month', e.spent_on)::date
    WHERE v.status IS DISTINCT FROM 'released'`);
  return {
    floatOpen: num(rows[0].float_open),
    ownOpen: num(rows[0].own_open),
    floatCount: rows[0].float_count as number,
    ownCount: rows[0].own_count as number,
  };
}
