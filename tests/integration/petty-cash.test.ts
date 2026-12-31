import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createPettyCashService, vatOf } from '../../apps/api/src/petty-cash/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const authFor = (profileId: string, permissions: string[]): ApplicationAuth => ({
  provider: 'local',
  subject: profileId,
  email: `petty-${profileId}@example.test`,
  displayName: `Petty ${profileId}`,
  profileId,
  roles: ['user'],
  permissions,
});
const pdf = (name = 'invoice.pdf') => ({
  originalname: name,
  mimetype: 'application/pdf',
  size: 12,
  buffer: Buffer.from('%PDF-1.4 test'),
});

test('VAT is 5 percent inside the total and only claimed with a TRN', () => {
  assert.equal(vatOf(105, '100234567800003'), 5);
  assert.equal(vatOf(262.5, '100234567800003'), 12.5);
  assert.equal(vatOf(130, null), 0);
});

test(
  'Petty cash: expenses need a receipt, voucher steps, locking, balances',
  { skip: !databaseUrl, concurrency: false },
  async (context) => {
    try {
      await migrate();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
        context.skip('PostgreSQL is not available');
        return;
      }
      throw error;
    }
    const pool = createDbPool(databaseUrl);
    const service = createPettyCashService(pool);
    let profileId = '';
    const month = '2031-03';
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Petty tester') RETURNING id`,
        [`petty-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      const admin = authFor(profileId, ['*']);
      const custodian = authFor(profileId, ['petty_cash.write', 'petty_cash.read']);
      const checker = authFor(profileId, ['petty_cash.check']);
      const approver = authFor(profileId, ['petty_cash.approve']);
      const releaser = authFor(profileId, ['petty_cash.release']);
      const reader = authFor(profileId, ['petty_cash.read']);

      const view = await service.settingsView();
      await service.saveSettings(admin, {
        floatAmount: 3000,
        lowCashAlert: 500,
        largeExpenseLimit: 500,
        custodianProfileId: profileId,
        vouchersPerMonth: 2,
        categories: view.categories.map((c) => ({
          id: c.id,
          name: c.name,
          acHead: 'A100',
          active: true,
        })),
      });
      const categoryId = (await service.settingsView()).categories[0].id;
      const base = await service.overview(admin, month);
      const base_cash = base.balances.cashInHand;
      const form = {
        spentOn: `${month}-02`,
        categoryId,
        description: 'Compressor relay',
        supplier: 'Gulf Spares Trading LLC',
        supplierTrn: '100234567800003',
        invoiceNo: 'GS-1',
        jobCardRef: null,
        totalAmount: 262.5,
        paidFrom: 'float',
        paidByName: null,
        largeNote: null,
      };

      // A receipt is required, the form is validated, readers cannot write
      await assert.rejects(() => service.createExpense(custodian, form, []), /Attach the invoice/);
      await assert.rejects(
        () => service.createExpense(custodian, { ...form, supplierTrn: '1234' }, [pdf()]),
        /15 digits/,
      );
      await assert.rejects(
        () => service.createExpense(custodian, { ...form, paidFrom: 'own' }, [pdf()]),
        /name of the person/,
      );
      await assert.rejects(
        () => service.createExpense(custodian, { ...form, totalAmount: 800 }, [pdf()]),
        /note for Management/,
      );
      await assert.rejects(() => service.createExpense(reader, form, [pdf()]), /cannot add/);

      // The float never goes below zero; own money is not limited by it; up to 5 files an expense
      await assert.rejects(
        () =>
          service.createExpense(
            custodian,
            { ...form, totalAmount: base_cash + 1, largeNote: 'big' },
            [pdf()],
          ),
        /Not enough cash in the float/,
      );
      await assert.rejects(
        () =>
          service.createExpense(
            custodian,
            form,
            Array.from({ length: 6 }, () => pdf()),
          ),
        /up to 5 files/,
      );
      const several = await service.createExpense(custodian, { ...form, totalAmount: 10 }, [
        pdf('a.pdf'),
        pdf('b.pdf'),
      ]);
      const filesOfSeveral = async () =>
        (await service.overview(admin, month)).expenses.find((e) => e.id === several?.id)?.files ??
        [];
      const two = await filesOfSeveral();
      assert.equal(two.length, 2);
      await assert.rejects(
        () =>
          service.updateExpense(
            custodian,
            several!.id,
            { ...form, totalAmount: 10, removeFileIds: two.map((f) => f.id) },
            [],
          ),
        /at least one/,
      );
      await service.updateExpense(
        custodian,
        several!.id,
        { ...form, totalAmount: 10, removeFileIds: [two[0].id] },
        [pdf('c.pdf')],
      );
      assert.deepEqual(
        (await filesOfSeveral()).map((f) => f.fileName),
        ['b.pdf', 'c.pdf'],
      );
      await service.removeExpense(custodian, several!.id);

      const first = await service.createExpense(custodian, form, [pdf()]);
      assert.equal(first?.vatAmount, 12.5);
      const second = await service.createExpense(
        custodian,
        {
          ...form,
          spentOn: `${month}-11`,
          supplier: 'Cash shop',
          supplierTrn: '',
          totalAmount: 130,
          paidFrom: 'own',
          paidByName: 'Helper 1',
        },
        [pdf('receipt.pdf')],
      );
      assert.equal(second?.vatAmount, 0);
      assert.equal(second?.supplierTrn, null);

      const book = await service.overview(admin, month);
      assert.equal(book.expenses.length, 2);
      assert.equal(book.expenses[0].files.length, 1);
      assert.equal(book.totals.month, 392.5);
      assert.equal(book.totals.inputVat, 12.5);
      assert.equal(book.totals.noTrn, 1);
      assert.equal(book.balances.cashInHand, Math.round((base_cash - 262.5) * 100) / 100);
      assert.equal(book.can.write, true);

      // The file can be downloaded with its signed link
      const url = new URL(book.expenses[0].files[0].url, 'http://x');
      const fileId = url.pathname.split('/')[4];
      const download = await service.downloadFile(
        fileId,
        url.searchParams.get('token') ?? '',
        url.searchParams.get('expires') ?? '',
      );
      assert.equal(download.file.contentType, 'application/pdf');
      await assert.rejects(() => service.downloadFile(fileId, 'bad', '1'), /expired/);

      // Voucher: count cash first, a difference needs a note, then submit locks the month
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'submit' }),
        /Count the cash/,
      );
      const bookCash = book.balances.cashInHand;
      await service.voucherAction(custodian, month, { action: 'count', countedCash: bookCash - 5 });
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'submit' }),
        /differs from the book balance/,
      );
      await service.voucherAction(custodian, month, {
        action: 'count',
        countedCash: bookCash - 5,
        cashNote: 'Coffee, no receipt',
      });
      const submitted = await service.voucherAction(custodian, month, { action: 'submit' });
      assert.equal(submitted.voucher?.status, 'submitted');
      assert.equal(submitted.voucher?.voucherNo, 'PCV-2031-03-1');
      assert.equal(
        submitted.expenses.every((e) => e.locked),
        true,
      );
      await assert.rejects(
        () => service.removeExpense(custodian, first?.id as string),
        /submitted voucher/,
      );
      // A new entry while the voucher waits is allowed. It stays open for the next voucher.
      const third = await service.createExpense(
        custodian,
        { ...form, supplier: 'Late shop', totalAmount: 20, supplierTrn: '' },
        [pdf('late.pdf')],
      );
      const withOpen = await service.overview(admin, month);
      assert.equal(withOpen.expenses.find((e) => e.id === third?.id)?.locked, false);
      assert.equal(withOpen.expenses.find((e) => e.id === third?.id)?.voucherId, null);

      // Steps need the right permission, in order
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'check' }),
        /cannot check/,
      );
      await assert.rejects(
        () => service.voucherAction(approver, month, { action: 'approve' }),
        /not available/,
      );
      assert.equal(
        (await service.voucherAction(checker, month, { action: 'check' })).voucher?.status,
        'checked',
      );
      // Accounts verifies before Management approves
      await assert.rejects(
        () => service.voucherAction(approver, month, { action: 'approve' }),
        /not available/,
      );
      await assert.rejects(
        () => service.voucherAction(approver, month, { action: 'verify' }),
        /Only Accounts can verify/,
      );
      const waiting = await service.bellItems(releaser);
      assert.ok(waiting.some((i) => i.level === 'attention' && /waiting for you/.test(i.title)));
      assert.ok(
        (await service.bellItems(custodian)).every(
          (i) => i.level === 'info' || /received/.test(i.detail),
        ),
      );
      assert.equal(
        (await service.voucherAction(releaser, month, { action: 'verify' })).voucher?.status,
        'verified',
      );
      assert.equal(
        (await service.voucherAction(approver, month, { action: 'approve' })).voucher?.status,
        'approved',
      );

      // Reopen needs a reason and reopens editing
      await assert.rejects(
        () => service.voucherAction(approver, month, { action: 'reopen' }),
        /reason/,
      );
      const reopened = await service.voucherAction(approver, month, {
        action: 'reopen',
        reason: 'Wrong amount',
      });
      assert.equal(reopened.voucher?.status, 'draft');
      assert.equal(reopened.voucher?.reopenReason, 'Wrong amount');
      // The custodian is told it came back, with the reason
      assert.ok(
        (await service.bellItems(custodian)).some(
          (i) => /sent back to you/.test(i.title) && /Wrong amount/.test(i.detail),
        ),
      );
      await service.voucherAction(custodian, month, { action: 'submit' });
      // Accounts can send it back only while it waits for their verification
      await assert.rejects(
        () => service.voucherAction(releaser, month, { action: 'reopen', reason: 'Too early' }),
        /cannot reopen/,
      );
      await service.voucherAction(checker, month, { action: 'check' });
      const sentBack = await service.voucherAction(releaser, month, {
        action: 'reopen',
        reason: 'Receipt unclear',
      });
      assert.equal(sentBack.voucher?.status, 'draft');
      await service.voucherAction(custodian, month, { action: 'submit' });
      await service.voucherAction(checker, month, { action: 'check' });
      await service.voucherAction(releaser, month, { action: 'verify' });
      await service.voucherAction(approver, month, { action: 'approve' });
      // Approving does not let a person release the funds, and releasing does not let him approve
      await assert.rejects(
        () => service.voucherAction(approver, month, { action: 'release' }),
        /cannot release/,
      );
      await assert.rejects(
        () => service.voucherAction(releaser, month, { action: 'approve' }),
        /cannot approve/,
      );
      const released = await service.voucherAction(releaser, month, { action: 'release' });
      assert.equal(released.voucher?.status, 'released');
      // Released is not received: the book still waits for the custodian to confirm the cash
      assert.equal(released.balances.cashInHand, Math.round((base_cash - 282.5) * 100) / 100);
      assert.equal(released.voucher?.expected.total, 412.5);
      assert.equal(released.voucher?.entryCount, 3);

      // Cash received: only the custodian, amounts needed, a note when they differ
      await assert.rejects(
        () =>
          service.voucherAction(checker, month, {
            action: 'receive',
            receivedFloat: 1,
            receivedOwn: 1,
          }),
        /custodian/,
      );
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'receive' }),
        /Enter the amounts/,
      );
      await assert.rejects(
        () =>
          service.voucherAction(custodian, month, {
            action: 'receive',
            receivedFloat: 280,
            receivedOwn: 130,
          }),
        /Add a note/,
      );
      const received = await service.voucherAction(custodian, month, {
        action: 'receive',
        receivedFloat: 280,
        receivedOwn: 130,
        cashNote: 'Accounts sent 280',
      });
      assert.equal(received.voucher?.status, 'received');
      assert.equal(received.voucher?.difference, -2.5);
      assert.equal(received.voucher?.differenceStatus, 'open');
      // The book follows what really arrived
      assert.equal(received.balances.cashInHand, Math.round((base_cash - 2.5) * 100) / 100);
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'accept_difference' }),
        /Only Accounts and Admin/,
      );
      // The bell tells Accounts and Admin, not the custodian
      assert.equal((await service.bellItems(releaser)).length, 1);
      assert.equal((await service.bellItems(custodian)).length, 0);
      // No other voucher can be prepared while the difference waits for Accounts
      const blocked = await service.overview(admin, month);
      assert.equal(blocked.canPrepareNext, false);
      assert.equal(blocked.prepareBlockedBy, 'PCV-2031-03-1');
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'count', countedCash: 1 }),
        /cash difference waiting for Accounts/,
      );
      const accepted = await service.voucherAction(releaser, month, {
        action: 'accept_difference',
      });
      assert.equal(accepted.voucher?.differenceStatus, 'accepted');
      assert.equal((await service.overview(admin, month)).prepareBlockedBy, null);

      // Second voucher in the same month, then the limit of 2 is reached
      await service.createExpense(
        custodian,
        { ...form, supplier: 'Second batch', totalAmount: 10, supplierTrn: '' },
        [pdf('second.pdf')],
      );
      const bookNow = (await service.overview(admin, month)).balances.cashInHand;
      await service.voucherAction(custodian, month, { action: 'count', countedCash: bookNow });
      const second2 = await service.voucherAction(custodian, month, { action: 'submit' });
      assert.equal(second2.voucher?.voucherNo, 'PCV-2031-03-2');
      assert.equal(second2.voucher?.entryCount, 1);
      assert.equal(second2.monthVouchers.length, 2);
      await service.createExpense(
        custodian,
        { ...form, supplier: 'Third batch', totalAmount: 5, supplierTrn: '' },
        [pdf('third.pdf')],
      );
      await assert.rejects(
        () => service.voucherAction(custodian, month, { action: 'count', countedCash: 1 }),
        /already has 2 vouchers/,
      );

      // An accepted difference can be changed to "add to next release", by Accounts or Admin only
      await assert.rejects(
        () =>
          service.voucherAction(custodian, month, {
            action: 'reopen_difference',
            voucherId: accepted.voucher?.id,
          }),
        /Only Accounts and Admin/,
      );
      const changed = await service.voucherAction(releaser, month, {
        action: 'reopen_difference',
        voucherId: accepted.voucher?.id,
      });
      assert.equal(
        changed.monthVouchers.find((v) => v.id === accepted.voucher?.id)?.differenceStatus,
        'carried',
      );
      await assert.rejects(
        () =>
          service.voucherAction(releaser, month, {
            action: 'reopen_difference',
            voucherId: accepted.voucher?.id,
          }),
        /Only an accepted difference/,
      );

      // The difference added to the next release is named on one voucher only, the earliest open one
      const carrierView = changed.monthVouchers[1];
      assert.equal(carrierView.carried.length, 1);
      assert.equal(carrierView.carried[0].voucherNo, 'PCV-2031-03-1');
      assert.equal(carrierView.carried[0].float, 2.5);
      assert.equal(carrierView.expected.total, 12.5);
      const limits = await service.settingsView();
      await service.saveSettings(admin, {
        floatAmount: 3000,
        lowCashAlert: 500,
        largeExpenseLimit: 500,
        custodianProfileId: profileId,
        vouchersPerMonth: 3,
        categories: limits.categories.map((c) => ({
          id: c.id,
          name: c.name,
          acHead: 'A100',
          active: true,
        })),
      });
      const cash = (await service.overview(admin, month)).balances.cashInHand;
      await service.voucherAction(custodian, month, { action: 'count', countedCash: cash });
      const laterView = await service.voucherAction(custodian, month, { action: 'submit' });
      assert.equal(laterView.monthVouchers[2].carried.length, 0);
      assert.equal(laterView.monthVouchers[2].expected.total, 5);
      for (const [who, action] of [
        [checker, 'check'],
        [releaser, 'verify'],
        [approver, 'approve'],
        [releaser, 'release'],
      ] as const)
        await service.voucherAction(who, month, { action, voucherId: carrierView.id });
      const settledView = await service.voucherAction(custodian, month, {
        action: 'receive',
        voucherId: carrierView.id,
        receivedFloat: 12.5,
        receivedOwn: 0,
      });
      assert.equal(settledView.monthVouchers[1].difference, 0);
      assert.equal(settledView.monthVouchers[1].carried[0].voucherNo, 'PCV-2031-03-1');
      assert.equal(settledView.monthVouchers[2].carried.length, 0);
      assert.equal(settledView.pendingCarry.length, 0);

      // Accounts releases less than the voucher: the rest is held and comes with a later voucher
      const short3 = settledView.monthVouchers[2];
      for (const [who, action] of [
        [checker, 'check'],
        [releaser, 'verify'],
        [approver, 'approve'],
      ] as const)
        await service.voucherAction(who, month, { action, voucherId: short3.id });
      const release = (extra: object, action = 'release') =>
        service.voucherAction(releaser, month, { action, voucherId: short3.id, ...extra });
      await assert.rejects(() => release({ releaseFloat: 6 }), /cannot release more/);
      await assert.rejects(() => release({ releaseFloat: 0 }), /above zero/);
      await assert.rejects(() => release({ releaseFloat: 3 }), /reason for releasing less/);
      const partial = await release({ releaseFloat: 3, releaseNote: 'Only 3 in the safe' });
      assert.equal(partial.monthVouchers[2].released?.total, 3);
      assert.equal(partial.monthVouchers[2].held.total, 2);
      assert.equal(partial.inTransit[0].float, 3);
      const corrected = await release(
        { releaseFloat: 2, releaseNote: 'Only 2 in the safe' },
        'change_release',
      );
      assert.equal(corrected.monthVouchers[2].held.total, 3);
      assert.ok(
        (await service.bellItems(approver)).some(
          (i) => /released short/.test(i.title) && i.level === 'attention',
        ),
      );
      const confirmed = await service.voucherAction(custodian, month, {
        action: 'receive',
        voucherId: short3.id,
        receivedFloat: 2,
        receivedOwn: 0,
      });
      assert.equal(confirmed.monthVouchers[2].difference, 0);
      assert.equal(confirmed.monthVouchers[2].differenceStatus, null);
      assert.equal(confirmed.balances.heldFloat, 3);
      assert.equal(confirmed.pendingCarry[0].kind, 'held');
      assert.equal(confirmed.pendingCarry[0].float, 3);
      await assert.rejects(
        () => release({ releaseFloat: 5 }, 'change_release'),
        /voucher is received/,
      );
      const again = await service.settingsView();
      await service.saveSettings(admin, {
        floatAmount: 3000,
        lowCashAlert: 500,
        largeExpenseLimit: 500,
        custodianProfileId: profileId,
        vouchersPerMonth: 4,
        categories: again.categories.map((c) => ({
          id: c.id,
          name: c.name,
          acHead: 'A100',
          active: true,
        })),
      });
      await service.createExpense(custodian, { ...form, totalAmount: 5 }, [pdf()]);
      const box = (await service.overview(admin, month)).balances.cashInHand;
      await service.voucherAction(custodian, month, { action: 'count', countedCash: box });
      const takes = await service.voucherAction(custodian, month, { action: 'submit' });
      const fourth = takes.monthVouchers[3];
      assert.equal(fourth.carried[0].kind, 'held');
      assert.equal(fourth.expected.total, 8);
      for (const [who, action] of [
        [checker, 'check'],
        [releaser, 'verify'],
        [approver, 'approve'],
        [releaser, 'release'],
      ] as const)
        await service.voucherAction(who, month, { action, voucherId: fourth.id });
      const squared = await service.voucherAction(custodian, month, {
        action: 'receive',
        voucherId: fourth.id,
        receivedFloat: 8,
        receivedOwn: 0,
      });
      assert.equal(squared.balances.heldFloat, 0);
      assert.equal(squared.pendingCarry.length, 0);
      assert.equal(squared.monthVouchers[3].difference, 0);
      // The float is whole again, apart from entries not yet on any voucher
      assert.equal(squared.balances.cashInHand, box + 8);

      // Scan upload and the Excel download
      const scanned = await service.uploadScan(custodian, month, '', pdf('signed.pdf'));
      assert.ok(scanned.voucher?.scanUrl);
      const xlsx = await service.downloadMonth(admin, month);
      assert.equal(xlsx.fileName, 'Petty_cash_2031-03.xlsx');
      assert.ok(xlsx.buffer.length > 1000);
    } finally {
      const keys = await pool.query<{ k: string }>(
        `SELECT storage_key AS k FROM petty_cash_files WHERE expense_id IN
           (SELECT id FROM petty_cash_expenses WHERE spent_on >= '2031-03-01' AND spent_on < '2031-04-01')
         UNION SELECT scan_storage_key FROM petty_cash_vouchers WHERE period_month = '2031-03-01' AND scan_storage_key IS NOT NULL`,
      );
      const { deleteAttachmentFile } = await import('../../apps/api/src/attachments/storage.js');
      for (const row of keys.rows) await deleteAttachmentFile(row.k);
      await pool.query(
        `DELETE FROM petty_cash_expenses WHERE spent_on >= '2031-03-01' AND spent_on < '2031-04-01'`,
      );
      await pool.query(`DELETE FROM petty_cash_vouchers WHERE period_month = '2031-03-01'`);
      if (profileId) {
        await pool.query(`UPDATE petty_cash_settings SET custodian_profile_id = NULL WHERE id = 1`);
        await pool
          .query(`DELETE FROM audit_events WHERE actor_profile_id = $1`, [profileId])
          .catch(() => undefined);
        await pool.query(`DELETE FROM profiles WHERE id = $1`, [profileId]).catch(() => undefined);
      }
      await pool.end();
    }
  },
);
