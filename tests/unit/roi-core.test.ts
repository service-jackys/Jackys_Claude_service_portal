import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// roi-core.js is a browser script (UMD); evaluate it with a stand-in module.
const source = readFileSync(new URL('../../apps/web/src/roi-core.js', import.meta.url), 'utf8');
const holder: { exports: Record<string, any> } = { exports: {} };
new Function('module', 'self', source)(holder, undefined);
const roi = holder.exports;

test('Weeks match the Week 40 / 02/10/2026 ROI mail', () => {
  const week = roi.weekOf('2026-10-02');
  assert.deepEqual(
    [week.year, week.week, week.start, week.end, week.friday],
    [2026, 40, '2026-09-28', '2026-10-04', '2026-10-02'],
  );
  assert.equal(roi.weekOf('2026-10-04').week, 40);
  assert.equal(roi.weekOf('2026-10-05').week, 41);
  // Year boundaries
  assert.deepEqual([roi.weekOf('2026-01-01').year, roi.weekOf('2026-01-01').week], [2026, 1]);
  assert.deepEqual([roi.weekOf('2025-12-29').year, roi.weekOf('2025-12-29').week], [2026, 1]);
  // Company rule: the week holding 1 January is week 1, so there is no week 53 here
  const newYear = roi.weekOf('2027-01-02');
  assert.deepEqual(
    [newYear.year, newYear.week, newYear.start, newYear.end, newYear.friday],
    [2027, 1, '2026-12-28', '2027-01-03', '2027-01-01'],
  );
  assert.equal(roi.weekOf('2027-01-04').week, 2);
  assert.equal(roi.shiftWeek('2026-12-28', -1).week, 52);
  assert.equal(roi.subjectFor('Vysakh', newYear), 'VYSAKH-Weekly ROI: Week 1 01/01/2027');
  const december = roi.weeklyBudget(3100, 2026, 12, [{ week: 52 }, { week: 53 }]);
  assert.deepEqual(
    [december[0].label, december[1].label, december[1].days],
    ['W52', 'W1 (28/12\u201331/12)', 4],
  );
  assert.equal(roi.weekRange(2026, 40).start, '2026-09-28');
  assert.equal(roi.shiftWeek('2026-10-02', -1).week, 39);
  assert.equal(roi.formatRoiDate('2026-10-02'), '02/10/2026');
  assert.equal(roi.subjectFor('Vysakh Raju', week), 'VYSAKH RAJU-Weekly ROI: Week 40 02/10/2026');
  // Dubai is UTC+4: 21:00 UTC on the 1st is already the 2nd in Dubai.
  assert.equal(roi.dubaiDay('2026-10-01T21:00:00Z'), '2026-10-02');
});

const week = roi.weekOf('2026-10-02');
const task = (over: Record<string, unknown>) => ({
  title: 't',
  kind: 'task',
  status: 'not_started',
  priority: 'medium',
  percentComplete: 0,
  startDate: null,
  dueDate: null,
  remarks: null,
  completedAt: null,
  sortOrder: 0,
  ...over,
});

test('groupForWeek puts tasks in Result, Objective and Issues', () => {
  const groups = roi.groupForWeek(
    [
      task({
        title: 'done in week',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-10-01T05:00:00Z',
      }),
      task({
        title: 'done before',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-09-20T05:00:00Z',
      }),
      task({
        title: 'done after',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-10-05T05:00:00Z',
      }),
      task({
        title: 'just after midnight dubai',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-10-04T20:30:00Z',
      }),
      task({ title: 'low open', priority: 'low', status: 'in_progress', percentComplete: 30 }),
      task({
        title: 'urgent open',
        priority: 'urgent',
        status: 'in_progress',
        percentComplete: 30,
      }),
      task({
        title: 'archived result',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-10-01T05:00:00Z',
        archivedAt: '2026-10-02T05:00:00Z',
      }),
      task({ title: 'future start', startDate: '2026-10-20' }),
      task({ title: 'erp access', kind: 'issue' }),
      task({ title: 'closed issue', kind: 'issue', status: 'completed' }),
    ],
    week,
  );
  assert.deepEqual(
    groups.results.map((t: any) => t.title),
    // Completed and not archived, finished by the end of the week (oldest first);
    // the archived task and the two finished after the week are left out.
    ['done before', 'done in week'],
  );
  assert.deepEqual(
    groups.objectives.map((t: any) => t.title),
    ['urgent open', 'low open'],
  );
  assert.deepEqual(
    groups.issues.map((t: any) => t.title),
    ['erp access'],
  );
});

test('weekly budget is the monthly budget pro-rated by days and sums back to it', () => {
  // October 2026 spans weeks 40 (from Oct 1) to 44 (to Oct 31).
  const weeks = [40, 41, 42, 43, 44].map((w) => ({ week: w, actual: 1000 }));
  const rows = roi.weeklyBudget(31000, 2026, 10, weeks);
  assert.deepEqual(
    rows.map((r: any) => r.days),
    [4, 7, 7, 7, 6],
  );
  assert.equal(rows[0].from, '2026-10-01');
  assert.equal(rows[4].to, '2026-10-31');
  const total = rows.reduce((sum: number, r: any) => sum + r.budget, 0);
  assert.ok(Math.abs(total - 31000) < 1e-6);
  assert.equal(Math.round(rows[0].budget), 4000);
  assert.equal(Math.round(rows[0].variance), -3000);
});

const summary = {
  monthLabel: 'September 2026',
  totals: { jobs: 157, qty: 299, revenue: 27878 },
  byType: [{ code: 'CSIDI', label: 'Delivery + Install', jobs: 64, revenue: 19700 }],
  weeks: [{ label: 'W39', jobs: 43, qty: 73, revenue: 6720 }],
  budget: {
    monthLabel: 'Sep 26',
    monthBudget: 30000,
    monthActual: 27878,
    weeks: roi.weeklyBudget(30000, 2026, 9, [{ week: 39, actual: 6720 }]),
    ytd: { budget: 200000, actual: 180000 },
  },
  source: 'master.xlsm',
};
const input = {
  week,
  name: 'Vysakh Raju',
  title: 'Head of Service',
  greeting: 'Dear Sir,',
  signature: 'VYSAKH RAJU\nHead of Service',
  groups: roi.groupForWeek(
    [
      task({
        title: 'Complaint <portal>',
        status: 'completed',
        percentComplete: 100,
        completedAt: '2026-10-01T05:00:00Z',
        remarks: 'Live',
      }),
      task({
        title: 'Cost model',
        status: 'in_progress',
        percentComplete: 50,
        dueDate: '2026-10-20',
        remarks: 'Ongoing',
      }),
      task({ title: 'ERP access', kind: 'issue', remarks: 'Send separately' }),
    ],
    week,
  ),
  summary,
};

test('ROI email carries every section, escapes text and omits the summary when absent', () => {
  const html = roi.buildRoiHtml(input);
  for (const needle of [
    'WEEK 40 — 02/10/2026',
    'Dear Sir,',
    '>Result<',
    'Complaint &lt;portal&gt;',
    'Management summary: September 2026',
    'Revenue by job type',
    'Weekly management summary',
    'Achievement against budget',
    'AED 27,878',
    '50% &rarr; 100%',
    'Issues / Innovation',
    'ERP access',
    'Head of Service',
  ]) {
    assert.ok(html.includes(needle), 'missing: ' + needle);
  }
  assert.ok(!html.includes('<portal>'));
  const plain = roi.buildRoiHtml({ ...input, summary: null });
  assert.ok(!plain.includes('Management summary'));
  assert.ok(!plain.includes('Achievement against budget'));
  const text = roi.buildRoiText(input);
  assert.match(text, /RESULT\n {2}- Complaint <portal> \[Medium priority, Completed, 100%\] Live/);
  assert.match(text, /MANAGEMENT SUMMARY: SEPTEMBER 2026/);
  assert.match(
    text,
    /OBJECTIVE\n {2}- Cost model \[Medium priority, 50% -> 100%, In Progress, due 20\/10\]/,
  );
  assert.match(text, /\* Issue \(Medium priority\): ERP access - Send separately/);
});

test('.eml draft is unsent, addressed and decodes back to the HTML', () => {
  const html = roi.buildRoiHtml(input);
  const eml = roi.buildEml({
    to: ['manohar@jackys.com', 'james.paul@jackys.com'],
    cc: ['hr.desk@jackys.com'],
    subject: roi.subjectFor('Vysakh Raju', week),
    html,
    text: roi.buildRoiText(input),
  });
  assert.match(
    eml,
    /^X-Unsent: 1\r\nTo: manohar@jackys.com; james.paul@jackys.com\r\nCc: hr.desk@jackys.com\r\nSubject: VYSAKH RAJU-Weekly ROI: Week 40 02\/10\/2026\r\n/,
  );
  const parts = eml.split(/--=_jd_[a-z0-9]+/);
  const htmlPart = parts.find((p: string) => p.includes('text/html'))!;
  const body = htmlPart.split('\r\n\r\n')[1].replace(/\r\n/g, '');
  assert.equal(Buffer.from(body, 'base64').toString('utf8'), html);
  assert.equal(
    roi
      .buildEml({ to: [], cc: [], subject: 'Résumé', html: 'x', text: 'x' })
      .includes('=?UTF-8?B?'),
    true,
  );
});

test('recipient parsing accepts commas, semicolons and line breaks', () => {
  assert.deepEqual(roi.parseEmails('a@x.com; b@y.com,\n c@z.com'), [
    'a@x.com',
    'b@y.com',
    'c@z.com',
  ]);
  assert.equal(roi.isEmail('a@x.com'), true);
  assert.equal(roi.isEmail('nope'), false);
});

const lpo = {
  total: 4990,
  count: 5,
  approved: 2,
  carriedCount: 3,
  carriedTotal: 3440,
  oldestDays: 56,
  asAt: '09-NOV-2026',
  byMonth: [
    { label: 'September 2026', count: 1, approved: 0, oldestDays: 56, total: 650 },
    {
      label: 'November 2026',
      count: 4,
      approved: 2,
      oldestDays: 20,
      total: 4340,
      isReportMonth: true,
    },
  ],
  items: [
    {
      reference: 'QO-2026-00004',
      customer: 'GEMS <Wellington>',
      date: '2026-09-14',
      status: 'Pending',
      days: 56,
      subtotal: 650,
    },
  ],
  moreCount: 4,
  invoiceCheck: { missing: 1, missingTotal: 400, graceDays: 7 },
};

test('ROI Management summary lists LPO pending by created month, follow-ups and the invoice check', () => {
  const html = roi.buildRoiHtml({ ...input, summary: { ...summary, lpo } });
  for (const needle of [
    'Quotations awaiting invoice (LPO pending)',
    'AED 4,990',
    'AED 3,440',
    'September 2026',
    '(this month)',
    '56 days',
    'QO-2026-00004',
    'GEMS &lt;Wellington&gt;',
    '+ 4 more quotations',
    'Invoice check:',
    '1 quotation marked Invoiced is not found in the master workbook after 7 days (AED 400)',
    'Position as at 09-NOV-2026',
  ]) {
    assert.ok(html.includes(needle), 'missing: ' + needle);
  }
  // The block comes after the budget section, as the last part of the Management summary.
  assert.ok(
    html.indexOf('Achievement against budget') < html.indexOf('Quotations awaiting invoice'),
  );
  assert.ok(html.indexOf('Quotations awaiting invoice') < html.indexOf('>Issues / Innovation<'));
  const text = roi.buildRoiText({ ...input, summary: { ...summary, lpo } });
  assert.match(text, /QUOTATIONS AWAITING INVOICE \(LPO PENDING\), as at 09-NOV-2026/);
  assert.match(text, /Carried forward: 3, AED 3,440, oldest 56 days/);
  assert.match(text, /- QO-2026-00004 GEMS <Wellington>, 2026-09-14, Pending, 56 days, AED 650/);
  assert.match(text, /Invoice check: 1 quotation\(s\) marked Invoiced not found/);
});

test('ROI Management summary leaves the LPO block out when nothing is pending', () => {
  for (const empty of [null, undefined, { ...lpo, count: 0 }]) {
    const html = roi.buildRoiHtml({ ...input, summary: { ...summary, lpo: empty } });
    assert.ok(!html.includes('Quotations awaiting invoice'));
    assert.ok(
      !roi
        .buildRoiText({ ...input, summary: { ...summary, lpo: empty } })
        .includes('AWAITING INVOICE'),
    );
  }
  const clear = roi.buildRoiHtml({
    ...input,
    summary: {
      ...summary,
      lpo: { ...lpo, invoiceCheck: { missing: 0, missingTotal: 0, graceDays: 7 } },
    },
  });
  assert.ok(clear.includes('every quotation marked Invoiced is found in the master workbook'));
});
