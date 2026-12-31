import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import {
  pettyExpenseSchema,
  pettySettingsSchema,
  pettyVoucherActionSchema,
} from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  takePettyCarries,
  attachPettyExpenses,
  createPettyVoucher,
  deletePettyExpense,
  deletePettyFile,
  findPettyExpense,
  findPettyFile,
  findPettyVoucherById,
  insertPettyExpense,
  listOpenPettyExpenses,
  listVoucherExpenses,
  insertPettyFile,
  listPettyCategories,
  listPettyExpenses,
  listPettyFiles,
  listPettyLogins,
  listPettyVouchers,
  listPettyVouchersOfMonth,
  readPettyBalances,
  listPettyCarries,
  pettyCarriesFor,
  pettyCarryHolder,
  readPettySettings,
  replacePettyCategories,
  savePettySettings,
  updatePettyExpense,
  updatePettyVoucher,
  type PettyVoucher,
} from '../../../../packages/db/src/petty-cash.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { sendMail } from '../mail/mailer.js';
import { createSignedDownloadToken, verifySignedDownloadToken } from '../attachments/signed-url.js';
import {
  deleteAttachmentFile,
  readAttachmentFile,
  saveAttachmentFile,
  validateAttachment,
} from '../attachments/storage.js';
import { dayFirst } from '../day-first.js';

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
const voucherNoFor = (monthStart: string, seq: number) =>
  `PCV-${monthStart.slice(0, 4)}-${monthStart.slice(5, 7)}-${seq}`;
const nextMonthStart = (monthStart: string) => {
  const d = new Date(Date.UTC(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)), 1));
  return d.toISOString().slice(0, 10);
};
// VAT is 5 percent of the net, so it is total / 21 of a VAT-inclusive amount. No TRN, no VAT claim.
export const vatOf = (total: number, trn: string | null) => (trn ? money(total / 21) : 0);

export const MAX_EXPENSE_FILES = 5;

// The float is never allowed below zero (modification #466). The settings row is locked so that two
// entries saved at the same moment cannot both spend the same cash.
async function assertFloatCovers(client: PoolClient, amount: number, alreadyCounted: number) {
  await client.query('SELECT 1 FROM petty_cash_settings WHERE id = 1 FOR UPDATE');
  const settings = await readPettySettings(client);
  const balances = await readPettyBalances(client);
  const inHand = money(settings.floatAmount - balances.floatOpen + alreadyCounted);
  if (amount > inHand + 0.004)
    throw new PettyCashError(
      'invalid',
      `Not enough cash in the float: AED ${Math.max(0, inHand).toFixed(2)} in hand. Choose Own money, or wait for the float top-up.`,
    );
}

export function createPettyCashService(pool: Pool) {
  async function signedFile(storageId: string, extra = '') {
    const { token, expiresAt } = createSignedDownloadToken(`petty-${storageId}`);
    return `/api/petty-cash/${extra}${storageId}/download?token=${token}&expires=${expiresAt}`;
  }

  // An entry is locked once the voucher it is on has been submitted (a reopened voucher is a draft again).
  async function lockedExpense(client: PoolClient, voucherId: string | null) {
    if (!voucherId) return null;
    const voucher = await findPettyVoucherById(client, voucherId);
    return voucher && voucher.status !== 'draft' ? voucher : null;
  }

  async function overview(auth: ApplicationAuth, monthInput: string, voucherInput = '') {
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
      const monthVouchers = await listPettyVouchersOfMonth(client, monthStart);
      const balances = await readPettyBalances(client);
      const carries = await listPettyCarries(client);
      const allVouchers = await listPettyVouchers(client);
      const totalOf = (list: typeof carries, from: 'float' | 'own') =>
        money(list.reduce((sum, c) => sum + c[from], 0));
      const withFiles = await Promise.all(
        expenses.map(async (expense) => {
          const onVoucher = monthVouchers.find((item) => item.id === expense.voucherId);
          return {
            ...expense,
            voucherSeq: onVoucher ? onVoucher.seq : null,
            locked: Boolean(onVoucher && onVoucher.status !== 'draft'),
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
          };
        }),
      );
      const own = expenses.filter((expense) => expense.paidFrom === 'own');
      const fromFloat = expenses.filter((expense) => expense.paidFrom === 'float');
      const cashInHand = money(settings.floatAmount - balances.floatOpen);
      const describe = async (voucher: (typeof monthVouchers)[number]) => {
        const mine = expenses.filter((expense) => expense.voucherId === voucher.id);
        const expFloat = money(
          mine.filter((e) => e.paidFrom === 'float').reduce((sum, e) => sum + e.totalAmount, 0),
        );
        const expOwn = money(
          mine.filter((e) => e.paidFrom === 'own').reduce((sum, e) => sum + e.totalAmount, 0),
        );
        const settled = voucher.status === 'received';
        const carried = pettyCarriesFor(voucher, carries, allVouchers);
        const carryFloat = settled ? voucher.carryInFloat : totalOf(carried, 'float');
        const carryOwn = settled ? voucher.carryInOwn : totalOf(carried, 'own');
        const expected = {
          float: money(expFloat + carryFloat),
          own: money(expOwn + carryOwn),
          total: money(expFloat + carryFloat + expOwn + carryOwn),
        };
        // What Accounts actually handed over; before partial releases it was always the full amount.
        const released = voucher.releasedAt
          ? {
              float: voucher.releasedFloat ?? expected.float,
              own: voucher.releasedOwn ?? expected.own,
              total: money(
                (voucher.releasedFloat ?? expected.float) + (voucher.releasedOwn ?? expected.own),
              ),
            }
          : null;
        const held = {
          float: voucher.heldFloat,
          own: voucher.heldOwn,
          total: money(voucher.heldFloat + voucher.heldOwn),
        };
        const receivedTotal = settled
          ? money((voucher.receivedFloat ?? 0) + (voucher.receivedOwn ?? 0))
          : null;
        return {
          ...voucher,
          scanUrl: voucher.scanStorageKey ? await signedFile(voucher.id, 'scan/') : null,
          entryCount: mine.length,
          entryTotal: money(mine.reduce((sum, e) => sum + e.totalAmount, 0)),
          expected,
          carried,
          released,
          held,
          receivedTotal,
          difference:
            receivedTotal === null ? null : money(receivedTotal - (released ?? expected).total),
          payees: [
            ...new Set(mine.filter((e) => e.paidFrom === 'own').map((e) => e.paidByName || '')),
          ],
        };
      };
      const described = await Promise.all(monthVouchers.map(describe));
      // Released anywhere, not yet received: money still on its way from Accounts.
      const inTransit = [];
      for (const item of (await listPettyVouchers(client)).filter((v) => v.status === 'released')) {
        const mine = await listVoucherExpenses(client, item.id);
        const sumOf = (from: 'float' | 'own') =>
          mine.filter((e) => e.paidFrom === from).reduce((sum, e) => sum + e.totalAmount, 0);
        const carried = pettyCarriesFor(item, carries, allVouchers);
        inTransit.push({
          id: item.id,
          voucherNo: item.voucherNo,
          float: item.releasedFloat ?? money(sumOf('float') + totalOf(carried, 'float')),
          own: item.releasedOwn ?? money(sumOf('own') + totalOf(carried, 'own')),
          payees: [
            ...new Set(mine.filter((e) => e.paidFrom === 'own').map((e) => e.paidByName || '')),
          ],
        });
      }
      const draft = described.find((item) => item.status === 'draft');
      const chosen =
        described.find((item) => item.id === voucherInput) ??
        draft ??
        described[described.length - 1] ??
        null;
      const openDifference = (await listPettyVouchers(client)).find(
        (item) => item.status === 'received' && item.differenceStatus === 'open',
      );
      const prepareBlockedBy = openDifference ? openDifference.voucherNo : null;
      const canPrepareNext =
        !draft && !prepareBlockedBy && monthVouchers.length < settings.vouchersPerMonth;
      return {
        month: monthStart.slice(0, 7),
        today: dubaiMonth(),
        userName: auth.displayName,
        settings,
        categories: has(auth, 'petty_cash.manage')
          ? categories
          : categories.filter((c) => c.active),
        expenses: withFiles,
        voucher: chosen,
        monthVouchers: described,
        inTransit,
        // Not on any voucher yet: the next one to be prepared takes it.
        pendingCarry: carries.filter(
          (c) => !c.absorbed && !c.absorbedBy && !pettyCarryHolder(c, allVouchers),
        ),
        voucherLimit: settings.vouchersPerMonth,
        canPrepareNext,
        prepareBlockedBy,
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
          heldFloat: money(balances.heldFloat),
          heldOwn: money(balances.heldOwn),
          shortFloat: money(balances.shortFloat),
          shortOwn: money(balances.shortOwn),
          low: cashInHand < settings.lowCashAlert,
        },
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

  async function createExpense(auth: ApplicationAuth, raw: unknown, files: UploadedFile[]) {
    if (!has(auth, 'petty_cash.write'))
      throw new PettyCashError('forbidden', 'You cannot add expenses.');
    const data = parse(raw);
    if (!files.length) throw new PettyCashError('invalid', 'Attach the invoice or receipt.');
    checkFileCount(files.length);
    files.forEach(checkFile);
    const id = await withTransaction(pool, async (client) => {
      const settings = await readPettySettings(client);
      validateRules(data, settings.largeExpenseLimit, await listPettyCategories(client));
      if (data.paidFrom === 'float') await assertFloatCovers(client, data.totalAmount, 0);
      const expenseId = await insertPettyExpense(client, {
        ...data,
        categoryId: String(data.categoryId),
        vatAmount: vatOf(data.totalAmount, data.supplierTrn),
        enteredBy: auth.profileId,
      });
      await addFiles(client, expenseId, files, auth.profileId);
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
  function checkFileCount(count: number) {
    if (count > MAX_EXPENSE_FILES)
      throw new PettyCashError(
        'invalid',
        `Attach up to ${MAX_EXPENSE_FILES} files to one expense.`,
      );
  }
  async function addFiles(
    client: PoolClient,
    expenseId: string,
    files: UploadedFile[],
    uploadedBy: string,
  ) {
    for (const file of files) {
      const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
      await insertPettyFile(client, {
        expenseId,
        fileName: file.originalname,
        contentType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        uploadedBy,
      });
    }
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
    files: UploadedFile[],
  ) {
    if (!has(auth, 'petty_cash.write'))
      throw new PettyCashError('forbidden', 'You cannot change expenses.');
    const data = parse(raw);
    files.forEach(checkFile);
    const removed: string[] = [];
    await withTransaction(pool, async (client) => {
      const current = await findPettyExpense(client, id);
      if (!current) throw new PettyCashError('not-found', 'The expense was not found.');
      if (await lockedExpense(client, current.voucherId))
        throw new PettyCashError(
          'locked',
          'This entry is on a submitted voucher. Ask an approver to reopen it.',
        );
      const settings = await readPettySettings(client);
      validateRules(data, settings.largeExpenseLimit, await listPettyCategories(client));
      if (data.paidFrom === 'float')
        await assertFloatCovers(
          client,
          data.totalAmount,
          current.paidFrom === 'float' ? current.totalAmount : 0,
        );
      await updatePettyExpense(client, id, {
        ...data,
        categoryId: String(data.categoryId),
        vatAmount: vatOf(data.totalAmount, data.supplierTrn),
      });
      const old = await listPettyFiles(client, [id]);
      const dropped = old.filter((item) => data.removeFileIds?.includes(item.id));
      const count = old.length - dropped.length + files.length;
      if (!count) throw new PettyCashError('invalid', 'Keep at least one invoice or receipt.');
      checkFileCount(count);
      for (const item of dropped) {
        await deletePettyFile(client, item.id);
        removed.push(item.storageKey);
      }
      await addFiles(client, id, files, auth.profileId);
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
      if (await lockedExpense(client, current.voucherId))
        throw new PettyCashError(
          'locked',
          'This entry is on a submitted voucher. Ask an approver to reopen it.',
        );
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

  // What this voucher owes the custodian: its expenses and anything carried onto it.
  async function dueOn(client: PoolClient, voucher: PettyVoucher) {
    const mine = await listVoucherExpenses(client, voucher.id);
    const carried = pettyCarriesFor(
      voucher,
      await listPettyCarries(client),
      await listPettyVouchers(client),
    );
    const carry = {
      float: money(carried.reduce((sum, c) => sum + c.float, 0)),
      own: money(carried.reduce((sum, c) => sum + c.own, 0)),
    };
    const sumOf = (from: 'float' | 'own') =>
      mine.filter((e) => e.paidFrom === from).reduce((sum, e) => sum + e.totalAmount, 0);
    return {
      carried,
      carry,
      due: { float: money(sumOf('float') + carry.float), own: money(sumOf('own') + carry.own) },
    };
  }

  async function voucherAction(auth: ApplicationAuth, monthInput: string, raw: unknown) {
    const monthStart = monthStartOf(monthInput);
    const body = pettyVoucherActionSchema.parse(raw);
    const focus = await withTransaction(pool, async (client) => {
      const settings = await readPettySettings(client);
      const vouchers = await listPettyVouchersOfMonth(client, monthStart);
      const need = (code: string, text: string) => {
        if (!has(auth, code)) throw new PettyCashError('forbidden', text);
      };
      const preparing = body.action === 'count' || body.action === 'submit';
      let voucher: PettyVoucher | undefined;
      if (preparing) {
        const waiting = (await listPettyVouchers(client)).find(
          (item) => item.status === 'received' && item.differenceStatus === 'open',
        );
        if (waiting)
          throw new PettyCashError(
            'invalid',
            `Voucher ${waiting.voucherNo} has a cash difference waiting for Accounts. It must be accepted or added to the next release before another voucher is prepared.`,
          );
        voucher = vouchers.find((item) => item.status === 'draft');
        if (!voucher) {
          if (vouchers.length >= settings.vouchersPerMonth)
            throw new PettyCashError(
              'invalid',
              `This month already has ${settings.vouchersPerMonth} vouchers. New entries wait for next month's voucher.`,
            );
          const seq = vouchers.length + 1;
          const id = await createPettyVoucher(
            client,
            monthStart,
            seq,
            voucherNoFor(monthStart, seq),
            settings.floatAmount,
            auth.profileId,
          );
          voucher = (await findPettyVoucherById(client, id)) as PettyVoucher;
        }
      } else if (body.voucherId) {
        voucher = vouchers.find((item) => item.id === body.voucherId);
      } else {
        const wanted = {
          check: 'submitted',
          verify: 'checked',
          approve: 'verified',
          release: 'approved',
          change_release: 'released',
          receive: 'released',
          accept_difference: 'received',
          carry_difference: 'received',
          reopen_difference: 'received',
        }[body.action as string];
        voucher =
          [...vouchers].reverse().find((item) => !wanted || item.status === wanted) ??
          vouchers.at(-1);
      }
      if (!voucher) throw new PettyCashError('not-found', 'There is no voucher for that action.');
      const status = voucher.status;
      const id = voucher.id;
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
        await updatePettyVoucher(client, id, {
          counted_cash: body.countedCash ?? null,
          cash_note: body.cashNote,
          float_amount: settings.floatAmount,
        });
      } else if (body.action === 'submit') {
        need('petty_cash.write', 'You cannot submit the voucher.');
        expect('draft');
        const attached = await listVoucherExpenses(client, id);
        const open = await listOpenPettyExpenses(client, nextMonthStart(monthStart));
        const expenses = [...attached, ...open];
        if (!expenses.length)
          throw new PettyCashError('invalid', 'There are no open expenses to put on a voucher.');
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
        await attachPettyExpenses(
          client,
          id,
          open.map((e) => e.id),
        );
        await updatePettyVoucher(client, id, {
          status: 'submitted',
          float_amount: settings.floatAmount,
          submitted_by: auth.profileId,
          submitted_at: now,
          reopen_reason: null,
        });
      } else if (body.action === 'check') {
        need('petty_cash.check', 'You cannot check the voucher.');
        expect('submitted');
        await updatePettyVoucher(client, id, {
          status: 'checked',
          checked_by: auth.profileId,
          checked_at: now,
        });
      } else if (body.action === 'verify') {
        need('petty_cash.release', 'Only Accounts can verify the voucher.');
        expect('checked');
        await updatePettyVoucher(client, id, {
          status: 'verified',
          verified_by: auth.profileId,
          verified_at: now,
        });
      } else if (body.action === 'approve') {
        need('petty_cash.approve', 'You cannot approve the voucher.');
        expect('verified');
        await updatePettyVoucher(client, id, {
          status: 'approved',
          approved_by: auth.profileId,
          approved_at: now,
        });
      } else if (body.action === 'release' || body.action === 'change_release') {
        need('petty_cash.release', 'You cannot release the voucher.');
        expect(body.action === 'release' ? 'approved' : 'released');
        const { carried, due } = await dueOn(client, voucher);
        const part = (asked: number | null | undefined, full: number) => {
          if (asked == null || full <= 0) return full;
          if (money(asked) > full)
            throw new PettyCashError(
              'invalid',
              `You cannot release more than AED ${full.toFixed(2)}.`,
            );
          return money(asked);
        };
        const float = part(body.releaseFloat, due.float);
        const own = part(body.releaseOwn, due.own);
        if (money(due.float + due.own) > 0 && money(float + own) <= 0)
          throw new PettyCashError(
            'invalid',
            'Release an amount above zero, or send the voucher back.',
          );
        const heldFloat = money(due.float - float);
        const heldOwn = money(due.own - own);
        const short = heldFloat > 0.004 || heldOwn > 0.004;
        if (short && (body.releaseNote ?? '').length < 3)
          throw new PettyCashError('invalid', 'Give a reason for releasing less.');
        await takePettyCarries(client, carried, id, false);
        await updatePettyVoucher(client, id, {
          status: 'released',
          released_float: float,
          released_own: own,
          held_float: heldFloat,
          held_own: heldOwn,
          release_note: short ? body.releaseNote : null,
          ...(body.action === 'release' ? { released_at: now } : {}),
          released_by: auth.profileId,
        });
      } else if (body.action === 'receive') {
        need('petty_cash.write', 'Only the custodian can confirm the cash received.');
        expect('released');
        if (body.receivedFloat == null || body.receivedOwn == null)
          throw new PettyCashError('invalid', 'Enter the amounts you received.');
        const { carried, carry, due } = await dueOn(client, voucher);
        const expectedFloat = voucher.releasedFloat ?? due.float;
        const expectedOwn = voucher.releasedOwn ?? due.own;
        const shortFloat = money(expectedFloat - body.receivedFloat);
        const shortOwn = money(expectedOwn - body.receivedOwn);
        const different = Math.abs(shortFloat) > 0.004 || Math.abs(shortOwn) > 0.004;
        if (different && !body.cashNote)
          throw new PettyCashError('invalid', 'Add a note: the amounts received are different.');
        await takePettyCarries(client, carried, id, true);
        await updatePettyVoucher(client, id, {
          status: 'received',
          received_by: auth.profileId,
          received_at: now,
          received_on: body.receivedOn || now.toISOString().slice(0, 10),
          received_float: body.receivedFloat,
          received_own: body.receivedOwn,
          received_note: body.cashNote,
          carry_in_float: carry.float,
          carry_in_own: carry.own,
          short_float: shortFloat,
          short_own: shortOwn,
          difference_status: different ? 'open' : null,
        });
      } else if (body.action === 'accept_difference' || body.action === 'carry_difference') {
        if (!has(auth, 'petty_cash.release') && !has(auth, 'petty_cash.manage'))
          throw new PettyCashError('forbidden', 'Only Accounts and Admin can settle a difference.');
        expect('received');
        if (voucher.differenceStatus !== 'open')
          throw new PettyCashError('invalid', 'There is no open difference on this voucher.');
        await updatePettyVoucher(client, id, {
          difference_status: body.action === 'accept_difference' ? 'accepted' : 'carried',
          difference_by: auth.profileId,
          difference_at: now,
        });
      } else if (body.action === 'reopen_difference') {
        if (!has(auth, 'petty_cash.release') && !has(auth, 'petty_cash.manage'))
          throw new PettyCashError('forbidden', 'Only Accounts and Admin can change a difference.');
        expect('received');
        if (voucher.differenceStatus !== 'accepted')
          throw new PettyCashError('invalid', 'Only an accepted difference can be changed.');
        const onTheWay = (await listPettyVouchers(client)).find(
          (item) => item.status === 'released',
        );
        if (onTheWay)
          throw new PettyCashError(
            'invalid',
            `Voucher ${onTheWay.voucherNo} is released and waiting for the cash. Change the difference after the custodian confirms it.`,
          );
        await updatePettyVoucher(client, id, {
          difference_status: 'carried',
          difference_by: auth.profileId,
          difference_at: now,
        });
      } else {
        // Accounts may send a voucher back only while it is waiting for their verification.
        const accountsTurn = status === 'checked' && has(auth, 'petty_cash.release');
        if (!has(auth, 'petty_cash.check') && !has(auth, 'petty_cash.approve') && !accountsTurn)
          throw new PettyCashError('forbidden', 'You cannot reopen the voucher.');
        if (status === 'draft' || status === 'released' || status === 'received')
          throw new PettyCashError('invalid', 'This voucher cannot be reopened.');
        if (!body.reason || body.reason.length < 3)
          throw new PettyCashError('invalid', 'Give a reason for sending it back.');
        // Only one draft at a time: a draft that only holds a cash count is dropped.
        for (const other of vouchers) {
          if (other.id !== id && other.status === 'draft')
            await client.query(
              `DELETE FROM petty_cash_vouchers WHERE id = $1 AND NOT EXISTS
                 (SELECT 1 FROM petty_cash_expenses WHERE voucher_id = $1)`,
              [other.id],
            );
        }
        await updatePettyVoucher(client, id, {
          status: 'draft',
          reopen_reason: body.reason,
          submitted_by: null,
          submitted_at: null,
          checked_by: null,
          checked_at: null,
          verified_by: null,
          verified_at: null,
          approved_by: null,
          approved_at: null,
        });
      }
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: `petty_cash.voucher_${body.action}`,
        targetType: 'petty_cash_voucher',
        targetId: id,
        metadata: { month: monthStart.slice(0, 7), reason: body.reason ?? undefined },
      });
      return id;
    });
    if (body.action === 'receive') await notifyDifference(focus);
    return overview(auth, monthStart, focus);
  }

  // Accounts and Admin hear about a cash difference by email (when email is set up); the bell is always on.
  async function notifyDifference(voucherId: string) {
    try {
      const client = await pool.connect();
      try {
        const voucher = await findPettyVoucherById(client, voucherId);
        if (!voucher || voucher.differenceStatus !== 'open') return;
        const { rows } = await client.query(
          `SELECT DISTINCT p.email FROM profiles p
             JOIN profile_roles pr ON pr.profile_id = p.id
             JOIN role_permissions rp ON rp.role_id = pr.role_id
             JOIN permissions pm ON pm.id = rp.permission_id
            WHERE p.active AND pm.code IN ('petty_cash.release', 'petty_cash.manage')`,
        );
        const short = money(voucher.shortFloat + voucher.shortOwn);
        const text =
          `Petty cash voucher ${voucher.voucherNo} was received with a difference.\n\n` +
          `The custodian received ${short > 0 ? `${short.toFixed(2)} less` : `${Math.abs(short).toFixed(2)} more`} than Accounts released.\n` +
          `Custodian's note: ${voucher.receivedNote ?? ''}\n\n` +
          `Open Petty cash > Month close and choose Accept difference or Add to next release.`;
        for (const row of rows)
          await sendMail({
            to: String(row.email),
            subject: `Petty cash ${voucher.voucherNo}: cash difference to review`,
            text,
          });
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('Petty cash difference email failed', error);
    }
  }

  // Items for the notification bell. Everyone who works with petty cash sees where each voucher
  // stands; it counts on the badge only for the person who has to act next.
  async function bellItems(auth: ApplicationAuth) {
    const involved = [
      'petty_cash.read',
      'petty_cash.write',
      'petty_cash.check',
      'petty_cash.approve',
      'petty_cash.release',
      'petty_cash.manage',
    ].some((code) => has(auth, code));
    if (!involved) return [];
    const reviewer = has(auth, 'petty_cash.release') || has(auth, 'petty_cash.manage');
    const nextStep: Record<string, { who: string; code: string; verb: string }> = {
      submitted: { who: 'the Dept. Head', code: 'petty_cash.check', verb: 'check' },
      checked: { who: 'Accounts', code: 'petty_cash.release', verb: 'verify' },
      verified: { who: 'Management', code: 'petty_cash.approve', verb: 'approve' },
      approved: { who: 'Accounts', code: 'petty_cash.release', verb: 'release the funds for' },
      released: {
        who: 'the custodian',
        code: 'petty_cash.write',
        verb: 'confirm the cash received for',
      },
    };
    const client = await pool.connect();
    try {
      const items = [];
      for (const item of await listPettyVouchers(client)) {
        if (item.status === 'draft' && item.reopenReason && has(auth, 'petty_cash.write')) {
          items.push({
            id: `petty-reopened:${item.id}`,
            kind: 'petty_cash',
            title: `Petty cash ${item.voucherNo}: sent back to you`,
            detail: `Reason: ${item.reopenReason}`,
            at: new Date(),
            link: 'petty-cash',
            level: 'attention' as const,
          });
        }
        const step = nextStep[item.status];
        if (step) {
          const mine = has(auth, step.code);
          const at =
            item.status === 'submitted'
              ? item.submittedAt
              : item.status === 'checked'
                ? item.checkedAt
                : item.status === 'verified'
                  ? item.verifiedAt
                  : item.status === 'approved'
                    ? item.approvedAt
                    : item.releasedAt;
          items.push({
            id: `petty-step:${item.id}:${item.status}`,
            kind: 'petty_cash',
            title: mine
              ? `Petty cash ${item.voucherNo}: waiting for you`
              : `Petty cash ${item.voucherNo}: waiting for ${step.who}`,
            detail: mine
              ? `Open Petty cash > Month close to ${step.verb} this voucher.`
              : `${step.who[0].toUpperCase()}${step.who.slice(1)} has to ${step.verb} this voucher.`,
            at: at ?? new Date(),
            link: 'petty-cash',
            level: mine ? ('attention' as const) : ('info' as const),
          });
        }
        // Management hears when Accounts releases less than the approved amount.
        const heldBack = money(item.heldFloat + item.heldOwn);
        if (has(auth, 'petty_cash.approve') && heldBack > 0 && !item.heldAbsorbed) {
          items.push({
            id: `petty-short:${item.id}`,
            kind: 'petty_cash',
            title: `Petty cash ${item.voucherNo}: released short by Accounts`,
            detail: `AED ${heldBack.toFixed(2)} held back for a later voucher. Reason: ${item.releaseNote ?? ''}`,
            at: item.releasedAt ?? new Date(),
            link: 'petty-cash',
            // It pops up once; after the cash is confirmed it can be cleared.
            level: item.status === 'released' ? ('attention' as const) : ('info' as const),
          });
        }
        if (reviewer && item.status === 'received' && item.differenceStatus === 'open') {
          const short = money(item.shortFloat + item.shortOwn);
          items.push({
            id: `petty-difference:${item.id}`,
            kind: 'petty_cash',
            title: 'Petty cash: cash difference to review',
            detail: `${item.voucherNo}: received ${Math.abs(short).toFixed(2)} ${short > 0 ? 'less' : 'more'} than released. Accept it or add it to the next release.`,
            at: item.receivedAt ?? new Date(),
            link: 'petty-cash',
            level: 'attention' as const,
          });
        }
      }
      return items;
    } finally {
      client.release();
    }
  }

  async function uploadScan(
    auth: ApplicationAuth,
    monthInput: string,
    voucherInput: string,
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
    let focusId = '';
    await withTransaction(pool, async (client) => {
      const voucher = voucherInput
        ? await findPettyVoucherById(client, voucherInput)
        : ((await listPettyVouchersOfMonth(client, monthStart)).at(-1) ?? null);
      if (!voucher || voucher.status === 'draft')
        throw new PettyCashError('invalid', 'Submit the voucher before uploading the signed copy.');
      oldKey = voucher.scanStorageKey;
      focusId = voucher.id;
      const storageKey = await saveAttachmentFile(file.buffer, file.mimetype);
      await updatePettyVoucher(client, voucher.id, {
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
    return overview(auth, monthStart, focusId);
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
      const spent = money((await readPettyBalances(client)).floatOpen);
      if (data.floatAmount < spent)
        throw new PettyCashError(
          'invalid',
          `The float cannot be less than the AED ${spent.toFixed(2)} already spent and not yet topped up.`,
        );
      await savePettySettings(client, data);
      await replacePettyCategories(client, data.categories);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'petty_cash.settings_updated',
        targetType: 'petty_cash_settings',
        targetId: '1',
        metadata: {
          floatAmount: data.floatAmount,
          lowCashAlert: data.lowCashAlert,
          vouchersPerMonth: data.vouchersPerMonth,
        },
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
    const buffer = Buffer.from(await dayFirst(workbook).xlsx.writeBuffer());
    return { buffer, fileName: `Petty_cash_${data.month}.xlsx` };
  }

  return {
    overview,
    createExpense,
    updateExpense,
    removeExpense,
    voucherAction,
    uploadScan,
    bellItems,
    downloadFile,
    downloadScan,
    settingsView,
    saveSettings,
    downloadMonth,
  };
}
export type PettyCashService = ReturnType<typeof createPettyCashService>;
