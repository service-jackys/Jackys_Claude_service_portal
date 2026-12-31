import type { PoolClient } from 'pg';

export type PettySettings = {
  floatAmount: number;
  lowCashAlert: number;
  largeExpenseLimit: number;
  custodianProfileId: string | null;
  custodianName: string | null;
  vouchersPerMonth: number;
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
  voucherId: string | null;
};
export type PettyVoucher = {
  id: string;
  periodMonth: string;
  seq: number;
  voucherNo: string;
  status: 'draft' | 'submitted' | 'checked' | 'verified' | 'approved' | 'released' | 'received';
  createdByName: string | null;
  floatAmount: number;
  countedCash: number | null;
  cashNote: string | null;
  reopenReason: string | null;
  submittedByName: string | null;
  submittedAt: Date | null;
  checkedByName: string | null;
  verifiedByName: string | null;
  verifiedAt: Date | null;
  checkedAt: Date | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  releasedByName: string | null;
  releasedAt: Date | null;
  scanFileName: string | null;
  scanContentType: string | null;
  scanStorageKey: string | null;
  receivedByName: string | null;
  receivedAt: Date | null;
  receivedOn: string | null;
  receivedFloat: number | null;
  receivedOwn: number | null;
  receivedNote: string | null;
  releasedFloat: number | null;
  releasedOwn: number | null;
  releaseNote: string | null;
  heldFloat: number;
  heldOwn: number;
  heldAbsorbed: boolean;
  carryInFloat: number;
  carryInOwn: number;
  shortFloat: number;
  shortOwn: number;
  absorbed: boolean;
  differenceStatus: 'open' | 'accepted' | 'carried' | null;
  differenceByName: string | null;
  differenceAt: Date | null;
};

const num = (value: unknown) => Number(value ?? 0);

export async function readPettySettings(client: PoolClient): Promise<PettySettings> {
  const { rows } = await client.query(`
    SELECT s.float_amount, s.low_cash_alert, s.large_expense_limit, s.custodian_profile_id::text AS custodian_id, p.display_name AS custodian_name, s.vouchers_per_month
    FROM petty_cash_settings s LEFT JOIN profiles p ON p.id = s.custodian_profile_id WHERE s.id = 1`);
  const row = rows[0];
  return {
    floatAmount: num(row.float_amount),
    lowCashAlert: num(row.low_cash_alert),
    largeExpenseLimit: num(row.large_expense_limit),
    custodianProfileId: row.custodian_id,
    custodianName: row.custodian_name,
    vouchersPerMonth: Number(row.vouchers_per_month),
  };
}
export async function savePettySettings(
  client: PoolClient,
  data: {
    floatAmount: number;
    lowCashAlert: number;
    largeExpenseLimit: number;
    custodianProfileId: string | null;
    vouchersPerMonth: number;
  },
) {
  await client.query(
    `UPDATE petty_cash_settings SET float_amount = $1, low_cash_alert = $2, large_expense_limit = $3,
       custodian_profile_id = $4, vouchers_per_month = $5, updated_at = now() WHERE id = 1`,
    [
      data.floatAmount,
      data.lowCashAlert,
      data.largeExpenseLimit,
      data.custodianProfileId,
      data.vouchersPerMonth,
    ],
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
    e.large_note AS "largeNote", p.display_name AS "enteredByName", e.voucher_id::text AS "voucherId"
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
    `${expenseSelect} WHERE (e.spent_on >= $1::date AND e.spent_on < ($1::date + interval '1 month'))
       OR e.voucher_id IN (SELECT id FROM petty_cash_vouchers WHERE period_month = $1::date)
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
  SELECT v.id::text, to_char(v.period_month, 'YYYY-MM-DD') AS "periodMonth", v.seq::int AS seq,
    v.voucher_no AS "voucherNo", v.status,
    v.float_amount AS "floatAmount", v.counted_cash AS "countedCash", v.cash_note AS "cashNote",
    v.reopen_reason AS "reopenReason",
    mk.display_name AS "createdByName",
    sb.display_name AS "submittedByName", v.submitted_at AS "submittedAt",
    cb.display_name AS "checkedByName", v.checked_at AS "checkedAt",
    vb.display_name AS "verifiedByName", v.verified_at AS "verifiedAt",
    ab.display_name AS "approvedByName", v.approved_at AS "approvedAt",
    rb.display_name AS "releasedByName", v.released_at AS "releasedAt",
    v.scan_file_name AS "scanFileName", v.scan_content_type AS "scanContentType", v.scan_storage_key AS "scanStorageKey",
    xb.display_name AS "receivedByName", v.received_at AS "receivedAt", to_char(v.received_on, 'YYYY-MM-DD') AS "receivedOn",
    v.received_float AS "receivedFloat", v.received_own AS "receivedOwn", v.received_note AS "receivedNote",
    v.carry_in_float AS "carryInFloat", v.carry_in_own AS "carryInOwn", v.short_float AS "shortFloat",
    v.short_own AS "shortOwn", v.absorbed,
    v.released_float AS "releasedFloat", v.released_own AS "releasedOwn", v.release_note AS "releaseNote",
    v.held_float AS "heldFloat", v.held_own AS "heldOwn", v.held_absorbed AS "heldAbsorbed", v.difference_status AS "differenceStatus",
    db.display_name AS "differenceByName", v.difference_at AS "differenceAt"
  FROM petty_cash_vouchers v
  LEFT JOIN profiles mk ON mk.id = v.created_by
  LEFT JOIN profiles sb ON sb.id = v.submitted_by LEFT JOIN profiles cb ON cb.id = v.checked_by
  LEFT JOIN profiles vb ON vb.id = v.verified_by LEFT JOIN profiles ab ON ab.id = v.approved_by LEFT JOIN profiles rb ON rb.id = v.released_by
  LEFT JOIN profiles xb ON xb.id = v.received_by LEFT JOIN profiles db ON db.id = v.difference_by`;
const mapVoucher = (row: Record<string, unknown>): PettyVoucher => ({
  ...(row as unknown as PettyVoucher),
  floatAmount: num(row.floatAmount),
  countedCash: row.countedCash === null ? null : num(row.countedCash),
  receivedFloat: row.receivedFloat === null ? null : num(row.receivedFloat),
  receivedOwn: row.receivedOwn === null ? null : num(row.receivedOwn),
  releasedFloat: row.releasedFloat === null ? null : num(row.releasedFloat),
  releasedOwn: row.releasedOwn === null ? null : num(row.releasedOwn),
  heldFloat: num(row.heldFloat),
  heldOwn: num(row.heldOwn),
  carryInFloat: num(row.carryInFloat),
  carryInOwn: num(row.carryInOwn),
  shortFloat: num(row.shortFloat),
  shortOwn: num(row.shortOwn),
});
export async function findPettyVoucherById(
  client: PoolClient,
  id: string,
): Promise<PettyVoucher | null> {
  const { rows } = await client.query(`${voucherSelect} WHERE v.id = $1`, [id]);
  return rows[0] ? mapVoucher(rows[0]) : null;
}
export async function listPettyVouchersOfMonth(
  client: PoolClient,
  monthStart: string,
): Promise<PettyVoucher[]> {
  const { rows } = await client.query(
    `${voucherSelect} WHERE v.period_month = $1::date ORDER BY v.seq`,
    [monthStart],
  );
  return rows.map(mapVoucher);
}
export async function listPettyVouchers(client: PoolClient): Promise<PettyVoucher[]> {
  const { rows } = await client.query(`${voucherSelect} ORDER BY v.period_month DESC, v.seq DESC`);
  return rows.map(mapVoucher);
}
export async function createPettyVoucher(
  client: PoolClient,
  monthStart: string,
  seq: number,
  voucherNo: string,
  floatAmount: number,
  createdBy: string,
): Promise<string> {
  const { rows } = await client.query(
    `INSERT INTO petty_cash_vouchers (period_month, seq, voucher_no, float_amount, created_by)
     VALUES ($1::date, $2, $3, $4, $5) RETURNING id::text`,
    [monthStart, seq, voucherNo, floatAmount, createdBy],
  );
  return rows[0].id;
}
export async function updatePettyVoucher(
  client: PoolClient,
  id: string,
  set: Record<string, unknown>,
) {
  const keys = Object.keys(set);
  const sql = keys.map((key, index) => `${key} = $${index + 2}`).join(', ');
  await client.query(`UPDATE petty_cash_vouchers SET ${sql} WHERE id = $1`, [
    id,
    ...keys.map((key) => set[key]),
  ]);
}
// Open entries of a month (and any older month) that are not on a voucher yet.
export async function listOpenPettyExpenses(
  client: PoolClient,
  beforeDate: string,
): Promise<PettyExpense[]> {
  const { rows } = await client.query(
    `${expenseSelect} WHERE e.voucher_id IS NULL AND e.spent_on < $1::date ORDER BY e.spent_on, e.id`,
    [beforeDate],
  );
  return rows.map(mapExpense);
}
export async function attachPettyExpenses(
  client: PoolClient,
  voucherId: string,
  expenseIds: string[],
) {
  await client.query(
    `UPDATE petty_cash_expenses SET voucher_id = $1 WHERE id = ANY($2::bigint[])`,
    [voucherId, expenseIds],
  );
}
export async function listVoucherExpenses(
  client: PoolClient,
  voucherId: string,
): Promise<PettyExpense[]> {
  const { rows } = await client.query(
    `${expenseSelect} WHERE e.voucher_id = $1 ORDER BY e.spent_on, e.id`,
    [voucherId],
  );
  return rows.map(mapExpense);
}
// Money still with the float. A voucher counts as settled only once the custodian has confirmed the cash
// received. Until then, and for any shortfall not carried into a later release, the money is still open.
export async function readPettyBalances(client: PoolClient) {
  const { rows } = await client.query(`
    SELECT
      coalesce(sum(e.total_amount) FILTER (WHERE e.paid_from = 'float'), 0) AS float_open,
      coalesce(sum(e.total_amount) FILTER (WHERE e.paid_from = 'own'), 0) AS own_open,
      count(*) FILTER (WHERE e.paid_from = 'float')::int AS float_count,
      count(*) FILTER (WHERE e.paid_from = 'own')::int AS own_count
    FROM petty_cash_expenses e
    LEFT JOIN petty_cash_vouchers v ON v.id = e.voucher_id
    WHERE v.status IS DISTINCT FROM 'received'`);
  const short = await client.query(`
    SELECT coalesce(sum(short_float), 0) AS short_float, coalesce(sum(short_own), 0) AS short_own
    FROM petty_cash_vouchers WHERE status = 'received' AND NOT absorbed`);
  const held = await client.query(`
    SELECT coalesce(sum(held_float), 0) AS held_float, coalesce(sum(held_own), 0) AS held_own
    FROM petty_cash_vouchers WHERE status = 'received' AND NOT held_absorbed`);
  return {
    floatOpen:
      num(rows[0].float_open) + num(short.rows[0].short_float) + num(held.rows[0].held_float),
    ownOpen: num(rows[0].own_open) + num(short.rows[0].short_own) + num(held.rows[0].held_own),
    heldFloat: num(held.rows[0].held_float),
    heldOwn: num(held.rows[0].held_own),
    floatCount: rows[0].float_count as number,
    ownCount: rows[0].own_count as number,
    shortFloat: num(short.rows[0].short_float),
    shortOwn: num(short.rows[0].short_own),
  };
}
// Money a later release still owes: a difference Accounts added to the next release, or an amount
// Accounts held back when releasing. Each belongs to one voucher only.
export type PettyCarry = {
  kind: 'difference' | 'held';
  voucherId: string;
  voucherNo: string;
  seq: number;
  float: number;
  own: number;
  receivedOn: string | null;
  byName: string | null;
  at: Date | null;
  note: string | null;
  absorbed: boolean;
  absorbedBy: string | null;
};
export async function listPettyCarries(client: PoolClient): Promise<PettyCarry[]> {
  const { rows } = await client.query(`
    SELECT 'difference' AS kind, v.id::text AS "voucherId", v.voucher_no AS "voucherNo", v.seq,
      v.short_float AS float, v.short_own AS own, to_char(v.received_on, 'YYYY-MM-DD') AS "receivedOn",
      p.display_name AS "byName", v.difference_at AS at, NULL::text AS note,
      v.absorbed, v.absorbed_by::text AS "absorbedBy"
    FROM petty_cash_vouchers v LEFT JOIN profiles p ON p.id = v.difference_by
    WHERE v.status = 'received' AND v.difference_status = 'carried'
    UNION ALL
    SELECT 'held', v.id::text, v.voucher_no, v.seq, v.held_float, v.held_own,
      to_char(v.received_on, 'YYYY-MM-DD'), p.display_name, v.received_at, v.release_note,
      v.held_absorbed, v.held_absorbed_by::text
    FROM petty_cash_vouchers v LEFT JOIN profiles p ON p.id = v.released_by
    WHERE v.status = 'received' AND (v.held_float <> 0 OR v.held_own <> 0)
    ORDER BY at`);
  return rows.map((row) => ({ ...row, float: num(row.float), own: num(row.own) }));
}
// An amount released through the amount box is fixed: what it included cannot move.
const fixedRelease = (v: PettyVoucher) => v.status === 'released' && v.releasedFloat !== null;
// The earliest voucher still open that can take it: not one already released before it arose.
export function pettyCarryHolder(carry: PettyCarry, newestFirst: PettyVoucher[]) {
  return [...newestFirst]
    .reverse()
    .find(
      (v) =>
        v.status !== 'received' &&
        !fixedRelease(v) &&
        (!v.releasedAt || !carry.at || v.releasedAt >= carry.at),
    );
}
export function pettyCarriesFor(
  voucher: PettyVoucher,
  carries: PettyCarry[],
  newestFirst: PettyVoucher[],
) {
  return carries.filter((carry) => {
    if (voucher.status === 'received' || fixedRelease(voucher))
      return carry.absorbedBy === voucher.id;
    return (
      !carry.absorbed &&
      !carry.absorbedBy &&
      pettyCarryHolder(carry, newestFirst)?.id === voucher.id
    );
  });
}
// Ties carries to a voucher. They count as settled only once that voucher's cash is received.
export async function takePettyCarries(
  client: PoolClient,
  carries: PettyCarry[],
  voucherId: string,
  settled: boolean,
) {
  const ids = (kind: PettyCarry['kind']) =>
    carries.filter((c) => c.kind === kind).map((c) => c.voucherId);
  await client.query(
    `UPDATE petty_cash_vouchers SET absorbed = $3, absorbed_by = $2 WHERE id = ANY($1::bigint[])`,
    [ids('difference'), voucherId, settled],
  );
  await client.query(
    `UPDATE petty_cash_vouchers SET held_absorbed = $3, held_absorbed_by = $2 WHERE id = ANY($1::bigint[])`,
    [ids('held'), voucherId, settled],
  );
}
