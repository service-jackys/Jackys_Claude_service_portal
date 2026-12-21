import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import {
  pettyExpenseSchema,
  pettySettingsSchema,
  pettyVoucherActionSchema,
} from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  createPettyVoucher,
  deletePettyExpense,
  deletePettyFile,
  findPettyExpense,
  findPettyFile,
  findPettyVoucher,
  insertPettyExpense,
  insertPettyFile,
  listPettyCategories,
  listPettyExpenses,
  listPettyFiles,
  listPettyLogins,
  listPettyVouchers,
  readPettyBalances,
  readPettySettings,
  replacePettyCategories,
  savePettySettings,
  updatePettyExpense,
  updatePettyVoucher,
  type PettyVoucher,
} from '../../../../packages/db/src/petty-cash.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { createSignedDownloadToken, verifySignedDownloadToken } from '../attachments/signed-url.js';
import {
  deleteAttachmentFile,
  readAttachmentFile,
  saveAttachmentFile,
  validateAttachment,
} from '../attachments/storage.js';

export class PettyCashError extends Error {
  constructor(
    public readonly code: 'not-found' | 'forbidden' | 'invalid' | 'locked',
    message: string,
  ) {
    super(message);
  }
}

export type UploadedFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };

const has = (auth: ApplicationAuth, code: string) =>
  auth.permissions.includes('*') || auth.permissions.includes(code);
const money = (value: number) => Math.round(value * 100) / 100;
const dubaiMonth = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }).slice(0, 7);
const monthStartOf = (value: string) => {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(value)) throw new PettyCashError('invalid', 'Choose a month.');
  return value.slice(0, 7) + '-01';
};
const voucherNoFor = (monthStart: string) =>
  `PCV-${monthStart.slice(0, 4)}-${monthStart.slice(5, 7)}`;
// VAT is 5 percent of the net, so it is total / 21 of a VAT-inclusive amount. No TRN, no VAT claim.
export const vatOf = (total: number, trn: string | null) => (trn ? money(total / 21) : 0);

export function createPettyCashService(pool: Pool) {
  async function signedFile(storageId: string, extra = '') {
    const { token, expiresAt } = createSignedDownloadToken(`petty-${storageId}`);
    return `/api/petty-cash/${extra}${storageId}/download?token=${token}&expires=${expiresAt}`;
  }

  async function lockedMonth(client: PoolClient, monthStart: string) {
    const voucher = await findPettyVoucher(client, monthStart);
    return voucher && voucher.status !== 'draft' ? voucher : null;
  }

  async function overview(auth: ApplicationAuth, monthInput: string) {
    const monthStart = monthStartOf(monthInput || dubaiMonth());
    const client = await pool.connect();
    try {
      const settings = await readPettySettings(client);
      const categories = await listPettyCategories(client);
      const expenses = await listPettyExpenses(client, monthStart);
      const files = await listPettyFiles(
        client,
        expenses.map((expense) => expense.id),
      );
      const voucher = await findPettyVoucher(client, monthStart);
      const balances = await readPettyBalances(client);
      const vouchers = await listPettyVouchers(client);
      const withFiles = await Promise.all(
        expenses.map(async (expense) => ({
          ...expense,
          files: await Promise.all(
            files
              .filter((file) => file.expenseId === expense.id)
              .map(async (file) => ({
                id: file.id,
                fileName: file.fileName,
                contentType: file.contentType,
                url: await signedFile(file.id, 'files/'),
              })),
          ),
        })),
      );
      const own = expenses.filter((expense) => expense.paidFrom === 'own');
      const fromFloat = expenses.filter((expense) => expense.paidFrom === 'float');
      const cashInHand = money(settings.floatAmount - balances.floatOpen);
      const locked = Boolean(voucher && voucher.status !== 'draft');
      return {
        month: monthStart.slice(0, 7),
        today: dubaiMonth(),
        settings,
        categories: has(auth, 'petty_cash.manage')
          ? categories
          : categories.filter((c) => c.active),
        expenses: withFiles,
        voucher: voucher && {
          ...voucher,
          scanUrl: voucher.scanStorageKey ? await signedFile(voucher.id, 'scan/') : null,
        },
        vouchers: vouchers.map((item) => ({
          month: item.periodMonth.slice(0, 7),
          voucherNo: item.voucherNo,
          status: item.status,
        })),
        totals: {
          month: money(expenses.reduce((sum, e) => sum + e.totalAmount, 0)),
          fromFloat: money(fromFloat.reduce((sum, e) => sum + e.totalAmount, 0)),
          ownMoney: money(own.reduce((sum, e) => sum + e.totalAmount, 0)),
          inputVat: money(expenses.reduce((sum, e) => sum + e.vatAmount, 0)),
          floatCount: fromFloat.length,
          ownCount: own.length,
          noTrn: expenses.filter((e) => !e.supplierTrn).length,
          missingReceipt: withFiles.filter((e) => e.files.length === 0).length,
        },
        balances: {
          cashInHand,
          owedToStaff: money(balances.ownOpen),
          low: cashInHand < settings.lowCashAlert,
        },
        locked,
        can: {
          write: has(auth, 'petty_cash.write'),
          check: has(auth, 'petty_cash.check'),
          approve: has(auth, 'petty_cash.approve'),
          release: has(auth, 'petty_cash.release'),
          manage: has(auth, 'petty_cash.manage'),
        },
      };
    } finally {
      client.release();
    }
  }

  function parse(raw: unknown) {
    const result = pettyExpenseSchema.safeParse(raw);
    if (!result.success) {
      throw new PettyCashError(
        'invalid',
        result.error.issues[0]?.message || 'Please check the details and try again.',
      );
    }
    return result.data;
  }
  function validateRules(
    data: ReturnType<typeof parse>,
    limit: number,
    categories: Array<{ id: string; active: boolean }>,
  ) {
    const category = categories.find((item) => item.id === String(data.categoryId));
    if (!category || !category.active) throw new PettyCashError('invalid', 'Choose a category.');
    if (data.paidFrom === 'own' && !data.paidByName)
      throw new PettyCashError('invalid', 'Enter the name of the person who paid.');
    if (data.totalAmount > limit && !data.largeNote)
      throw new PettyCashError(
        'invalid',
        `A note for Management is needed above AED ${limit.toFixed(2)}.`,
      );
  }
  function checkFile(file: UploadedFile) {
    try {
      validateAttachment(file);
    } catch (error) {
      throw new PettyCashError('invalid', (error as Error).message);
    }
  }

  async function createExpense(
    auth: ApplicationAuth,
    raw: unknown,
    file: UploadedFile | undefined,
  ) {
    if (!has(auth, 'petty_cash.write'))
      throw new PettyCashError('forbidden', 'You cannot add expenses.');
    const data = parse(raw);
    if (!file) throw new PettyCashError('invalid', 'Attach the invoice or receipt.');
    checkFile(file);
    const id = await withTransaction(pool, async (client) => {
      const monthStart = data.spentOn.slice(0, 7) + '-01';
      if (await lockedMonth(client, monthStart))
        throw new PettyCashError('locked', 'That month is closed. Ask an approver to reopen it.');
      const settings = await readPettySettings(client);
      validateRules(data, settings.largeExpenseLimit, await listPettyCategories(client));
      const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
      const expenseId = await insertPettyExpense(client, {
        ...data,
        categoryId: String(data.categoryId),
        vatAmount: vatOf(data.totalAmount, data.supplierTrn),
        enteredBy: auth.profileId,
      });
      await insertPettyFile(client, {
        expenseId,
        fileName: file.originalname,
        contentType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        uploadedBy: auth.profileId,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.expense_created',
        targetType: 'petty_cash_expense',
        targetId: expenseId,
        metadata: { supplier: data.supplier, total: data.totalAmount, paidFrom: data.paidFrom },
      });
      return expenseId;
    });
    return findOne(id);
  }
  async function findOne(id: string) {
    const client = await pool.connect();
    try {
      return await findPettyExpense(client, id);
    } finally {
      client.release();
    }
  }

  async function updateExpense(
    auth: ApplicationAuth,
    id: string,
    raw: unknown,
    file: UploadedFile | undefined,
  ) {
    if (!has(auth, 'petty_cash.write'))
      throw new PettyCashError('forbidden', 'You cannot change expenses.');
    const data = parse(raw);
    if (file) checkFile(file);
    const removed: string[] = [];
    await withTransaction(pool, async (client) => {
      const current = await findPettyExpense(client, id);
      if (!current) throw new PettyCashError('not-found', 'The expense was not found.');
      for (const month of new Set([
        current.spentOn.slice(0, 7) + '-01',
        data.spentOn.slice(0, 7) + '-01',
      ])) {
        if (await lockedMonth(client, month))
          throw new PettyCashError('locked', 'That month is closed. Ask an approver to reopen it.');
      }
      const settings = await readPettySettings(client);
      validateRules(data, settings.largeExpenseLimit, await listPettyCategories(client));
      await updatePettyExpense(client, id, {
        ...data,
        categoryId: String(data.categoryId),
        vatAmount: vatOf(data.totalAmount, data.supplierTrn),
      });
      if (file) {
        const old = await listPettyFiles(client, [id]);
        for (const item of old) {
          await deletePettyFile(client, item.id);
          removed.push(item.storageKey);
        }
        const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
        await insertPettyFile(client, {
          expenseId: id,
          fileName: file.originalname,
          contentType: file.mimetype,
          sizeBytes: file.size,
          storageKey,
          uploadedBy: auth.profileId,
        });
      }
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.expense_updated',
        targetType: 'petty_cash_expense',
        targetId: id,
        metadata: { supplier: data.supplier, total: data.totalAmount, paidFrom: data.paidFrom },
      });
    });
    await Promise.all(removed.map((key) => deleteAttachmentFile(key)));
    return findOne(id);
  }

  async function removeExpense(auth: ApplicationAuth, id: string) {
    if (!has(auth, 'petty_cash.write'))
      throw new PettyCashError('forbidden', 'You cannot delete expenses.');
    const keys = await withTransaction(pool, async (client) => {
      const current = await findPettyExpense(client, id);
      if (!current) throw new PettyCashError('not-found', 'The expense was not found.');
      if (await lockedMonth(client, current.spentOn.slice(0, 7) + '-01'))
        throw new PettyCashError('locked', 'That month is closed. Ask an approver to reopen it.');
      const result = await deletePettyExpense(client, id);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.expense_deleted',
        targetType: 'petty_cash_expense',
        targetId: id,
        metadata: { supplier: current.supplier, total: current.totalAmount },
      });
      return result;
    });
    await Promise.all(keys.map((key) => deleteAttachmentFile(key)));
  }

  async function voucherAction(auth: ApplicationAuth, monthInput: string, raw: unknown) {
    const monthStart = monthStartOf(monthInput);
    const body = pettyVoucherActionSchema.parse(raw);
    await withTransaction(pool, async (client) => {
      const settings = await readPettySettings(client);
      let voucher = await findPettyVoucher(client, monthStart);
      if (!voucher) {
        if (body.action !== 'count' && body.action !== 'submit')
          throw new PettyCashError('not-found', 'There is no voucher for that month yet.');
        await createPettyVoucher(
          client,
          monthStart,
          voucherNoFor(monthStart),
          settings.floatAmount,
        );
        voucher = (await findPettyVoucher(client, monthStart)) as PettyVoucher;
      }
      const need = (code: string, text: string) => {
        if (!has(auth, code)) throw new PettyCashError('forbidden', text);
      };
      const status = voucher.status;
      const expect = (value: PettyVoucher['status']) => {
        if (status !== value)
          throw new PettyCashError(
            'invalid',
            `The voucher is ${status}, so this step is not available.`,
          );
      };
      const now = new Date();
      if (body.action === 'count') {
        need('petty_cash.write', 'You cannot count the cash.');
        expect('draft');
        await updatePettyVoucher(client, monthStart, {
          counted_cash: body.countedCash ?? null,
          cash_note: body.cashNote,
          float_amount: settings.floatAmount,
        });
      } else if (body.action === 'submit') {
        need('petty_cash.write', 'You cannot submit the voucher.');
        expect('draft');
        const expenses = await listPettyExpenses(client, monthStart);
        if (!expenses.length)
          throw new PettyCashError('invalid', 'There are no expenses this month.');
        const files = await listPettyFiles(
          client,
          expenses.map((e) => e.id),
        );
        if (expenses.some((e) => !files.some((f) => f.expenseId === e.id)))
          throw new PettyCashError('invalid', 'Every expense needs its receipt before you submit.');
        if (voucher.countedCash === null)
          throw new PettyCashError('invalid', 'Count the cash in the box and enter it first.');
        const balances = await readPettyBalances(client);
        const book = money(settings.floatAmount - balances.floatOpen);
        if (Math.abs(book - voucher.countedCash) > 0.004 && !voucher.cashNote)
          throw new PettyCashError(
            'invalid',
            `The counted cash differs from the book balance by AED ${money(voucher.countedCash - book).toFixed(2)}. Add a note.`,
          );
        await updatePettyVoucher(client, monthStart, {
          status: 'submitted',
          float_amount: settings.floatAmount,
          submitted_by: auth.profileId,
          submitted_at: now,
          reopen_reason: null,
        });
      } else if (body.action === 'check') {
        need('petty_cash.check', 'You cannot check the voucher.');
        expect('submitted');
        await updatePettyVoucher(client, monthStart, {
          status: 'checked',
          checked_by: auth.profileId,
          checked_at: now,
        });
      } else if (body.action === 'approve') {
        need('petty_cash.approve', 'You cannot approve the voucher.');
        expect('checked');
        await updatePettyVoucher(client, monthStart, {
          status: 'approved',
          approved_by: auth.profileId,
          approved_at: now,
        });
      } else if (body.action === 'release') {
        need('petty_cash.release', 'You cannot release the voucher.');
        expect('approved');
        await updatePettyVoucher(client, monthStart, {
          status: 'released',
          released_by: auth.profileId,
          released_at: now,
        });
      } else {
        if (!has(auth, 'petty_cash.check') && !has(auth, 'petty_cash.approve'))
          throw new PettyCashError('forbidden', 'You cannot reopen the voucher.');
        if (status === 'draft' || status === 'released')
          throw new PettyCashError('invalid', 'This voucher cannot be reopened.');
        if (!body.reason || body.reason.length < 3)
          throw new PettyCashError('invalid', 'Give a reason for reopening.');
        await updatePettyVoucher(client, monthStart, {
          status: 'draft',
          reopen_reason: body.reason,
          submitted_by: null,
          submitted_at: null,
          checked_by: null,
          checked_at: null,
          approved_by: null,
          approved_at: null,
        });
      }
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: `petty_cash.voucher_${body.action}`,
        targetType: 'petty_cash_voucher',
        targetId: voucher.id,
        metadata: { month: monthStart.slice(0, 7), reason: body.reason ?? undefined },
      });
    });
    return overview(auth, monthStart);
  }

  async function uploadScan(
    auth: ApplicationAuth,
    monthInput: string,
    file: UploadedFile | undefined,
  ) {
    if (
      !has(auth, 'petty_cash.write') &&
      !has(auth, 'petty_cash.approve') &&
      !has(auth, 'petty_cash.release')
    )
      throw new PettyCashError('forbidden', 'You cannot upload the signed voucher.');
    if (!file) throw new PettyCashError('invalid', 'Choose the signed scan.');
    checkFile(file);
    const monthStart = monthStartOf(monthInput);
    let oldKey: string | null = null;
    await withTransaction(pool, async (client) => {
      const voucher = await findPettyVoucher(client, monthStart);
      if (!voucher || voucher.status === 'draft')
        throw new PettyCashError('invalid', 'Submit the voucher before uploading the signed copy.');
      oldKey = voucher.scanStorageKey;
      const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
      await updatePettyVoucher(client, monthStart, {
        scan_file_name: file.originalname,
        scan_content_type: file.mimetype,
        scan_size_bytes: file.size,
        scan_storage_key: storageKey,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.voucher_scan_uploaded',
        targetType: 'petty_cash_voucher',
        targetId: voucher.id,
        metadata: { month: monthStart.slice(0, 7) },
      });
    });
    if (oldKey) await deleteAttachmentFile(oldKey);
    return overview(auth, monthStart);
  }

  async function downloadFile(id: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`petty-${id}`, token, Number(expires)))
      throw new PettyCashError('not-found', 'This download link has expired.');
    const client = await pool.connect();
    try {
      const file = await findPettyFile(client, id);
      if (!file) throw new PettyCashError('not-found', 'The file was not found.');
      return { buffer: await readAttachmentFile(file.storageKey), file };
    } finally {
      client.release();
    }
  }
  async function downloadScan(voucherId: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`petty-${voucherId}`, token, Number(expires)))
      throw new PettyCashError('not-found', 'This download link has expired.');
    const client = await pool.connect();
    try {
      const { rows } = await client.query(
        `SELECT scan_file_name AS "fileName", scan_content_type AS "contentType", scan_storage_key AS "key"
         FROM petty_cash_vouchers WHERE id = $1`,
        [voucherId],
      );
      if (!rows[0]?.key) throw new PettyCashError('not-found', 'The signed copy was not found.');
      return { buffer: await readAttachmentFile(rows[0].key), file: rows[0] };
    } finally {
      client.release();
    }
  }

  async function settingsView() {
    const client = await pool.connect();
    try {
      return {
        settings: await readPettySettings(client),
        categories: await listPettyCategories(client),
        logins: await listPettyLogins(client),
      };
    } finally {
      client.release();
    }
  }
  async function saveSettings(auth: ApplicationAuth, raw: unknown) {
    const data = pettySettingsSchema.parse(raw);
    await withTransaction(pool, async (client) => {
      await savePettySettings(client, data);
      await replacePettyCategories(client, data.categories);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.settings_updated',
        targetType: 'petty_cash_settings',
        targetId: '1',
        metadata: { floatAmount: data.floatAmount, lowCashAlert: data.lowCashAlert },
      });
    });
    return settingsView();
  }

  async function downloadMonth(auth: ApplicationAuth, monthInput: string) {
    const data = await overview(auth, monthInput);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Petty cash ${data.month}`);
    sheet.columns = [
      { header: 'Date', key: 'date', width: 13 },
      { header: 'Category', key: 'category', width: 22 },
      { header: 'Description', key: 'description', width: 36 },
      { header: 'Supplier', key: 'supplier', width: 28 },
      { header: 'Supplier TRN', key: 'trn', width: 18 },
      { header: 'Invoice no.', key: 'invoice', width: 14 },
      { header: 'Job card', key: 'job', width: 16 },
      { header: 'Paid from', key: 'from', width: 12 },
      { header: 'Paid by', key: 'by', width: 18 },
      { header: 'Total (AED, incl. VAT)', key: 'total', width: 20 },
      { header: 'VAT 5%', key: 'vat', width: 10 },
      { header: 'Receipt', key: 'file', width: 28 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const e of [...data.expenses].reverse()) {
      sheet.addRow({
        date: e.spentOn,
        category: e.categoryName,
        description: e.description,
        supplier: e.supplier,
        trn: e.supplierTrn ?? 'No TRN',
        invoice: e.invoiceNo ?? '',
        job: e.jobCardRef ?? '',
        from: e.paidFrom === 'float' ? 'Float' : 'Own money',
        by: e.paidByName ?? '',
        total: e.totalAmount,
        vat: e.vatAmount,
        file: e.files.map((f) => f.fileName).join(', '),
      });
    }
    sheet.addRow({});
    const sum = sheet.addRow({
      description: 'Month total',
      total: data.totals.month,
      vat: data.totals.inputVat,
    });
    sum.font = { bold: true };
    sheet.getColumn('total').numFmt = '#,##0.00';
    sheet.getColumn('vat').numFmt = '#,##0.00';
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return { buffer, fileName: `Petty_cash_${data.month}.xlsx` };
  }

  return {
    overview,
    createExpense,
    updateExpense,
    removeExpense,
    voucherAction,
    uploadScan,
    downloadFile,
    downloadScan,
    settingsView,
    saveSettings,
    downloadMonth,
  };
}
export type PettyCashService = ReturnType<typeof createPettyCashService>;
