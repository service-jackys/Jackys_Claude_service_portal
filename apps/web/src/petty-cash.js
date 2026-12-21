/* Petty cash (modification #405): Option B guided cards with a Table view, add expense in 3 steps,
 * month close and sign-offs, voucher print in the portal's print style, and the settings tab.
 * Loaded before app.js; app.js calls JdPettyCash.create({...}) once. The server does every check.
 */
(function () {
  'use strict';

  const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const STEPS = ['draft', 'submitted', 'checked', 'approved', 'released'];
  const STEP_LABELS = ['Draft', 'Submitted', 'Checked', 'Approved', 'Released'];
  const money = (value) =>
    Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const monthLabel = (month) => MONTHS[Number(month.slice(5, 7)) - 1] + ' ' + month.slice(0, 4);
  const shiftMonth = (month, by) => {
    const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
    return d.toISOString().slice(0, 7);
  };
  const shortDate = (day) =>
    new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
  const longDate = (day) =>
    new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const stamp = (value) =>
    value
      ? new Date(value).toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Dubai',
        })
      : '';

  const ONES = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const TENS = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];
  function words(n) {
    if (n === 0) return 'Zero';
    const parts = [];
    const below1000 = (x) => {
      const out = [];
      if (x >= 100) {
        out.push(ONES[Math.floor(x / 100)] + ' Hundred');
        x %= 100;
        if (x) out.push('and');
      }
      if (x >= 20) out.push(TENS[Math.floor(x / 10)] + (x % 10 ? '-' + ONES[x % 10] : ''));
      else if (x) out.push(ONES[x]);
      return out.join(' ');
    };
    const million = Math.floor(n / 1e6);
    const thousand = Math.floor((n % 1e6) / 1000);
    const rest = n % 1000;
    if (million) parts.push(below1000(million) + ' Million');
    if (thousand) parts.push(below1000(thousand) + ' Thousand');
    if (rest)
      parts.push((million || thousand) && rest < 100 ? 'and ' + below1000(rest) : below1000(rest));
    return parts.join(' ');
  }
  function amountInWords(total) {
    const cents = Math.round(total * 100);
    const dirhams = Math.floor(cents / 100);
    const fils = cents % 100;
    return words(dirhams) + ' Dirhams' + (fils ? ' and ' + words(fils) + ' Fils' : '') + ' Only';
  }

  function create(deps) {
    const esc = deps.escapeHtml;
    const st = {
      month: null,
      view: 'cards', // cards | table | close
      filter: 'all',
      data: null,
      root: null,
    };
    try {
      st.layout = localStorage.getItem('pc-layout') === 'table' ? 'table' : 'cards';
    } catch {
      st.layout = 'cards';
    }
    st.view = st.layout;

    const chip = (text, tone) => '<span class="pc-chip pc-chip-' + tone + '">' + text + '</span>';
    const paidChip = (e) =>
      e.paidFrom === 'float' ? chip('Float', 'blue') : chip('Own money', 'amber');
    const receiptChip = (e) =>
      e.files.length ? chip('Receipt attached', 'green') : chip('Receipt missing', 'red');
    const trnChip = (e) =>
      e.supplierTrn ? chip('TRN entered', 'green') : chip('No TRN, no VAT claim', 'red');

    function host() {
      let mount = document.querySelector('.pc-modal-host');
      if (!mount) {
        mount = document.createElement('div');
        mount.className = 'pc-modal-host';
        document.body.appendChild(mount);
      }
      return mount;
    }
    function closeModal() {
      host().innerHTML = '';
    }
    function say(el, text, isError) {
      if (!el) return;
      el.textContent = text || '';
      el.className = 'pc-msg' + (isError ? ' pc-msg-error' : '');
      el.hidden = !text;
    }

    // ------------------------------------------------------------------ load and frame
    async function render(root) {
      st.root = root;
      if (!root.querySelector('.pc')) root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      try {
        st.data = await deps.apiRequest('/api/petty-cash' + (st.month ? '?month=' + st.month : ''));
        st.month = st.data.month;
      } catch (error) {
        root.innerHTML = '<p class="form-note">' + esc(error.message || 'Could not load.') + '</p>';
        return;
      }
      draw();
    }

    function head() {
      const d = st.data;
      const table = st.view === 'table';
      const close = st.view === 'close';
      const monthName = MONTHS[Number(d.month.slice(5, 7)) - 1];
      const title = close
        ? monthName + ' close (Service Head and Admin)'
        : table
          ? 'Petty cash book'
          : 'Petty cash';
      const status = d.voucher
        ? chip(
            STEP_LABELS[STEPS.indexOf(d.voucher.status)],
            d.voucher.status === 'released' ? 'green' : 'blue',
          )
        : chip(close ? 'Draft' : 'Open', 'blue');
      const arrows = (inner) =>
        '<button type="button" class="pc-btn pc-btn-mini" data-pcc-month="-1" aria-label="Previous month">&#9664;</button>' +
        inner +
        '<button type="button" class="pc-btn pc-btn-mini" data-pcc-month="1" aria-label="Next month">&#9654;</button>';
      const canAdd = d.can.write && !d.locked;
      return (
        (table ? '<div class="pc-crumb">Records &gt; Petty cash</div>' : '') +
        '<div class="pc-head"><h3>' +
        esc(title) +
        '</h3>' +
        (close
          ? status
          : arrows(
              table
                ? '<strong class="pc-month">' + esc(monthLabel(d.month)) + '</strong>'
                : '<span class="pc-monthlbl">' + esc(monthLabel(d.month)) + '</span>',
            ) + (table ? status : '')) +
        '<span class="pc-grow"></span>' +
        '<span class="pc-seg" role="group" aria-label="View">' +
        '<button type="button" class="' +
        (st.view === 'cards' ? 'on' : '') +
        '" data-pcc-view="cards">Cards</button>' +
        '<button type="button" class="' +
        (table ? 'on' : '') +
        '" data-pcc-view="table">Table</button>' +
        '<button type="button" class="' +
        (close ? 'on' : '') +
        '" data-pcc-view="close">Month close</button></span>' +
        (table || close
          ? '<button type="button" class="pc-btn" data-pcc-xlsx>Download .xlsx</button>'
          : '') +
        (table
          ? '<button type="button" class="pc-btn" data-pcc-view="close">Month voucher</button>'
          : '') +
        (canAdd && !close && !table
          ? '<button type="button" class="pc-btn pc-btn-lg" data-pcc-snap>Snap a receipt</button>'
          : '') +
        (canAdd && !close
          ? '<button type="button" class="pc-btn pc-btn-primary pc-btn-lg" data-pcc-add>+ Add expense</button>'
          : '') +
        '</div><p class="pc-msg" data-pcc-note hidden></p>'
      );
    }

    function draw() {
      const d = st.data;
      let body;
      if (st.view === 'close') body = closeHtml();
      else if (st.view === 'table') body = tableHtml();
      else body = cardsHtml();
      st.root.innerHTML = '<div class="pc">' + head() + body + '</div>';
      wire();
    }

    // ------------------------------------------------------------------ cards view (Option B)
    function stepperHtml(voucher) {
      // Mockup shows four steps: Draft, Checked, Approved, Released. The Draft step reads
      // "Submitted" once the custodian has submitted the voucher.
      const status = voucher ? voucher.status : 'draft';
      const at = { draft: 0, submitted: 0, checked: 1, approved: 2, released: 3 }[status];
      const labels = [
        status === 'draft' ? 'Draft' : 'Submitted',
        'Checked',
        'Approved',
        'Released',
      ];
      return (
        '<div class="pc-stepper">' +
        labels
          .map((label, i) => {
            const done = i < at || status === 'released' || (i === 0 && status !== 'draft');
            const on = i === at && !done;
            return (
              (i ? '<i class="pc-bar' + (i <= at ? ' on' : '') + '"></i>' : '') +
              '<span class="pc-stp' +
              (done ? ' done' : on ? ' on' : '') +
              '"><b>' +
              (done ? '&#10003;' : i + 1) +
              '</b><em>' +
              label +
              '</em></span>'
            );
          })
          .join('') +
        '</div>'
      );
    }

    function expenseCard(e) {
      const day = e.spentOn.slice(8, 10);
      return (
        '<button type="button" class="pc-card" data-pcc-open="' +
        e.id +
        '"><span class="pc-date"><b>' +
        day +
        '</b><em>' +
        esc(shortDate(e.spentOn).slice(3)) +
        '</em></span><span class="pc-card-main"><b>' +
        esc(e.supplier) +
        '</b><span class="pc-sub">' +
        esc(e.categoryName) +
        (e.jobCardRef ? ' · ' + esc(e.jobCardRef) : '') +
        (e.paidFrom === 'own' ? ' · ' + esc(e.paidByName || '') + ' paid' : '') +
        (e.supplierTrn ? ' · TRN ' + esc(e.supplierTrn) : '') +
        '</span><span class="pc-chips">' +
        paidChip(e) +
        receiptChip(e) +
        trnChip(e) +
        '</span></span><span class="pc-amt">AED ' +
        money(e.totalAmount) +
        '</span></button>'
      );
    }

    function filtered() {
      const list = st.data.expenses;
      if (st.filter === 'float') return list.filter((e) => e.paidFrom === 'float');
      if (st.filter === 'own') return list.filter((e) => e.paidFrom === 'own');
      if (st.filter === 'missing') return list.filter((e) => !e.files.length);
      return list;
    }

    function cardsHtml() {
      const d = st.data;
      const pct = d.settings.floatAmount
        ? Math.max(0, Math.min(100, (d.balances.cashInHand / d.settings.floatAmount) * 100))
        : 0;
      const todo = [];
      const owedPeople = ownByPerson().length;
      if (d.totals.missingReceipt)
        todo.push(
          d.totals.missingReceipt === 1
            ? '1 entry has no receipt.'
            : d.totals.missingReceipt + ' entries have no receipt.',
        );
      if (d.balances.owedToStaff > 0)
        todo.push(
          (owedPeople === 1 ? '1 staff is' : owedPeople + ' staff are') +
            ' waiting to be reimbursed (' +
            money(d.balances.owedToStaff) +
            ').',
        );
      if (d.balances.low)
        todo.push(
          'Cash in hand is below the alert level of ' + money(d.settings.lowCashAlert) + '.',
        );
      const chips = [
        ['all', 'All ' + d.expenses.length],
        ['float', 'Float ' + d.totals.floatCount],
        ['own', 'Own money ' + d.totals.ownCount],
        ['missing', 'Missing receipt ' + d.totals.missingReceipt],
      ];
      const list = filtered();
      return (
        '<div class="pc-grid"><div class="pc-col">' +
        '<div class="pc-panel"><div class="pc-flex"><div><div class="pc-lbl">Cash in hand</div><div class="pc-big' +
        (d.balances.low ? ' pc-neg' : ' pc-pos') +
        '">' +
        money(d.balances.cashInHand) +
        '</div></div><div class="pc-right pc-sub">of the ' +
        money(d.settings.floatAmount) +
        ' float<br>Spent ' +
        money(Math.max(0, d.settings.floatAmount - d.balances.cashInHand)) +
        ' · Owed to staff ' +
        money(d.balances.owedToStaff) +
        '</div></div><div class="pc-meter"><i style="width:' +
        pct.toFixed(1) +
        '%"></i></div></div>' +
        (todo.length
          ? '<div class="pc-todo"><b>To do:</b><span>' +
            esc(todo.join(' ')) +
            '</span><span class="pc-grow"></span>' +
            (d.totals.missingReceipt
              ? '<button type="button" class="pc-link" data-pcc-filter="missing">Fix now</button>'
              : '') +
            '</div>'
          : '') +
        '<div class="pc-panel pc-panel-flush"><div class="pc-filters"><b>This month</b>' +
        chips
          .map(
            ([k, label]) =>
              '<button type="button" class="pc-pill' +
              (st.filter === k ? ' on' : '') +
              (k === 'missing' ? ' warn' : '') +
              '" data-pcc-filter="' +
              k +
              '">' +
              esc(label) +
              '</button>',
          )
          .join('') +
        '</div>' +
        (list.length
          ? list.map(expenseCard).join('')
          : '<p class="pc-empty">' +
            (d.expenses.length ? 'Nothing matches this filter.' : 'No expenses this month yet.') +
            '</p>') +
        '</div></div><div class="pc-col">' +
        '<div class="pc-panel"><div class="pc-lbl">' +
        esc(MONTHS[Number(d.month.slice(5, 7)) - 1]) +
        ' voucher</div>' +
        stepperHtml(d.voucher) +
        '<p class="pc-sub pc-pad">At month end the voucher is made from these entries. Entries lock when it is submitted.</p>' +
        '<button type="button" class="pc-btn pc-btn-primary pc-wide" data-pcc-view="close">' +
        (d.voucher && d.voucher.status !== 'draft'
          ? 'Open the voucher'
          : 'Prepare ' + esc(MONTHS[Number(d.month.slice(5, 7)) - 1]) + ' voucher') +
        '</button></div>' +
        '<div class="pc-panel"><div class="pc-lbl">How it works</div><ol class="pc-how"><li>Buy what the job needs.</li><li>Add the expense and attach the receipt.</li><li>Pick Float or Own money.</li><li>At month end, prepare the voucher, sign, send to Accounts.</li></ol></div>' +
        '</div></div>'
      );
    }

    // ------------------------------------------------------------------ table view (Option A)
    function tableHtml() {
      const d = st.data;
      const tile = (label, value, sub, tone) =>
        '<div class="pc-tile"><div class="pc-lbl">' +
        label +
        '</div><div class="pc-tile-v' +
        (tone ? ' ' + tone : '') +
        '">' +
        value +
        '</div><div class="pc-sub">' +
        sub +
        '</div></div>';
      return (
        '<div class="pc-tiles">' +
        tile('Float', money(d.settings.floatAmount), 'Set by Admin') +
        tile('Spent from float', money(d.totals.fromFloat), d.totals.floatCount + ' entries') +
        tile(
          'Cash in hand',
          money(d.balances.cashInHand),
          'Alert below ' + money(d.settings.lowCashAlert),
          d.balances.low ? 'pc-neg' : 'pc-pos',
        ) +
        tile(
          'Owed to staff',
          money(d.balances.owedToStaff),
          d.totals.ownCount + ' entries paid from own money',
          'pc-amber',
        ) +
        tile('Input VAT claimable', money(d.totals.inputVat), 'Entries with a TRN') +
        '</div><div class="pc-scroll"><table class="pc-table"><thead><tr><th>Date</th><th>Category</th><th>Supplier and job</th><th>TRN</th><th class="r">VAT</th><th class="r">Total</th><th>Paid from</th><th>File</th></tr></thead><tbody>' +
        (d.expenses.length
          ? [...d.expenses]
              .reverse()
              .map(
                (e) =>
                  '<tr data-pcc-open="' +
                  e.id +
                  '"><td>' +
                  esc(shortDate(e.spentOn)) +
                  '</td><td>' +
                  esc(e.categoryName) +
                  '</td><td><b>' +
                  esc(e.supplier) +
                  '</b><div class="pc-sub">' +
                  esc(
                    (e.paidFrom === 'own' ? e.paidByName + ' paid, owed to him' : e.description) +
                      (e.jobCardRef ? ' · ' + e.jobCardRef : ''),
                  ) +
                  '</div></td><td>' +
                  (e.supplierTrn ? esc(e.supplierTrn) : chip('No TRN', 'red')) +
                  '</td><td class="r">' +
                  money(e.vatAmount) +
                  '</td><td class="r"><b>' +
                  money(e.totalAmount) +
                  '</b></td><td>' +
                  paidChip(e) +
                  '</td><td>' +
                  (e.files.length
                    ? '<span class="pc-link">' + e.files.length + '</span>'
                    : chip('Missing', 'red')) +
                  '</td></tr>',
              )
              .join('') +
            '<tr class="tot"><td></td><td></td><td>Month total (' +
            d.expenses.length +
            ' entries)</td><td></td><td class="r">' +
            money(d.totals.inputVat) +
            '</td><td class="r">' +
            money(d.totals.month) +
            '</td><td></td><td></td></tr>'
          : '<tr><td colspan="8" class="pc-empty">No expenses this month yet.</td></tr>') +
        '</tbody></table></div><p class="pc-sub pc-pad">Entries without a TRN are marked No TRN and carry no input VAT. Each entry needs its invoice or receipt attached. Once the month voucher is submitted the entries lock. Staff who paid from their own money are reimbursed on the same voucher.</p>'
      );
    }

    // ------------------------------------------------------------------ month close (Service Head, Admin)
    function ownByPerson() {
      const totals = {};
      for (const e of st.data.expenses)
        if (e.paidFrom === 'own')
          totals[e.paidByName] = (totals[e.paidByName] || 0) + e.totalAmount;
      return Object.entries(totals);
    }
    function closeHtml() {
      const d = st.data;
      const v = d.voucher;
      const status = v ? v.status : 'draft';
      const draft = status === 'draft';
      const dot = (state, n) =>
        '<span class="pc-dot ' + state + '">' + (state === 'done' ? '&#10003;' : n) + '</span>';
      const book = d.balances.cashInHand;
      const counted = v && v.countedCash !== null ? v.countedCash : null;
      const diff = counted === null ? null : Math.round((counted - book) * 100) / 100;
      const okReceipts = d.expenses.length > 0 && d.totals.missingReceipt === 0;
      const okCash = counted !== null && (diff === 0 || (v && v.cashNote));
      const row = (state, n, title, sub, extra) =>
        '<div class="pc-row">' +
        dot(state, n) +
        '<div class="pc-row-main"><b>' +
        title +
        '</b><div class="pc-sub">' +
        sub +
        '</div></div>' +
        (extra || '') +
        '</div>';
      const per = ownByPerson();
      const sign = (label, who, when, waitText, n, verb) =>
        row(
          who ? 'done' : 'wait',
          n,
          label,
          who ? esc(who) + (when ? ', ' + verb + ' ' + stamp(when) : '') : waitText,
        );
      const owedLine = per.length
        ? ' and <b>' +
          money(d.balances.owedToStaff) +
          '</b> to reimburse ' +
          esc(per.map(([n, a]) => n + ' (' + money(a) + ')').join(' and '))
        : '';
      const buttons = [];
      if (status === 'submitted' && d.can.check)
        buttons.push(
          '<button type="button" class="pc-btn pc-btn-primary" data-pcc-step="check">Check voucher</button>',
        );
      if (status === 'checked' && d.can.approve)
        buttons.push(
          '<button type="button" class="pc-btn pc-btn-primary" data-pcc-step="approve">Approve voucher</button>',
        );
      if (status === 'approved' && d.can.release)
        buttons.push(
          '<button type="button" class="pc-btn pc-btn-primary" data-pcc-step="release">Release funds (Accounts)</button>',
        );
      const canReopen =
        ['submitted', 'checked', 'approved'].includes(status) && (d.can.check || d.can.approve);
      return (
        '<div class="pc-grid pc-grid-close"><div class="pc-panel"><div class="pc-lbl">Month-end checklist</div>' +
        row(
          okReceipts ? 'done' : 'wait',
          1,
          'Every entry has its receipt',
          d.expenses.length
            ? d.expenses.length - d.totals.missingReceipt + ' of ' + d.expenses.length + ' attached'
            : 'No expenses yet',
        ) +
        row(
          d.expenses.length ? 'done' : 'wait',
          2,
          'TRN entered, or marked No TRN',
          d.expenses.length -
            d.totals.noTrn +
            ' with TRN, ' +
            d.totals.noTrn +
            ' No TRN (no VAT claim, 0.00)',
        ) +
        row(
          okCash ? 'done' : 'now',
          3,
          'Count the cash in the box',
          'Book balance ' + money(book) + '. Enter what you counted.',
          draft && d.can.write
            ? '<input class="pc-in pc-in-s" data-pcc-counted inputmode="decimal" value="' +
                (counted === null ? '' : counted.toFixed(2)) +
                '" aria-label="Counted cash"><span class="' +
                (diff === null || diff === 0 ? 'pc-pos' : 'pc-neg') +
                '" data-pcc-diff>' +
                (diff === null ? '' : 'Difference ' + money(diff)) +
                '</span>'
            : '<span class="pc-sub">' +
                (counted === null ? 'Not counted' : 'Counted ' + money(counted)) +
                '</span>',
        ) +
        (draft && d.can.write
          ? '<div class="pc-notebox" data-pcc-notebox' +
            (diff === null || diff === 0 ? ' hidden' : '') +
            '><label class="pc-f"><span class="pc-lbl">Why is the count different? (required)</span><input class="pc-in" data-pcc-cashnote maxlength="500" value="' +
            esc((v && v.cashNote) || '') +
            '"></label></div>'
          : v && v.cashNote
            ? '<p class="pc-sub pc-pad">Note: ' + esc(v.cashNote) + '</p>'
            : '') +
        row(
          status === 'draft' ? 'wait' : 'done',
          4,
          'Prepare the voucher and submit',
          status === 'draft'
            ? 'Entries lock. Print, sign, upload the signed scan.'
            : 'Submitted' +
                (v && v.submittedByName
                  ? ' by ' + esc(v.submittedByName) + ', ' + stamp(v.submittedAt)
                  : ''),
          draft && d.can.write
            ? '<button type="button" class="pc-btn pc-btn-primary" data-pcc-step="submit"' +
                (d.expenses.length && okReceipts ? '' : ' disabled') +
                '>Prepare voucher</button>'
            : '',
        ) +
        '<div class="pc-info">Ask Accounts to release <b>' +
        money(
          d.balances.cashInHand < d.settings.floatAmount
            ? d.settings.floatAmount - d.balances.cashInHand
            : 0,
        ) +
        '</b> to bring the float back to ' +
        money(d.settings.floatAmount) +
        owedLine +
        '.</div>' +
        (v && v.reopenReason && draft
          ? '<p class="pc-sub pc-pad">Reopened: ' + esc(v.reopenReason) + '</p>'
          : '') +
        '<p class="pc-msg" data-pcc-closemsg hidden></p>' +
        '<div class="pc-actions"><button type="button" class="pc-btn" data-pcc-print>Print voucher</button>' +
        (v && !draft && (d.can.write || d.can.approve || d.can.release)
          ? '<label class="pc-btn pc-filebtn">Upload signed scan<input type="file" data-pcc-scan accept="image/*,application/pdf" hidden></label>'
          : '') +
        (v && v.scanUrl
          ? '<a class="pc-link" target="_blank" rel="noopener" href="' +
            esc(v.scanUrl) +
            '">Signed copy: ' +
            esc(v.scanFileName) +
            '</a>'
          : '') +
        buttons.join('') +
        '</div>' +
        (canReopen
          ? '<div class="pc-reopen"><input class="pc-in" data-pcc-reopen-reason maxlength="500" placeholder="Reason to reopen (required)"><button type="button" class="pc-btn" data-pcc-step="reopen">Reopen voucher</button></div>'
          : '') +
        '</div><div class="pc-col"><div class="pc-panel"><div class="pc-lbl">Who signs</div>' +
        sign(
          'Dept. Head',
          v && v.checkedByName,
          v && v.checkedAt,
          'Service Head, waiting',
          1,
          'checked',
        ) +
        sign(
          'Receiver',
          v && v.submittedByName,
          v && v.submittedAt,
          'Custodian, waiting',
          2,
          'submitted',
        ) +
        sign('Accounts', v && v.releasedByName, v && v.releasedAt, 'Waiting', 3, 'released') +
        sign('Management', v && v.approvedByName, v && v.approvedAt, 'Waiting', 4, 'approved') +
        '</div><div class="pc-panel"><div class="pc-flex"><div class="pc-lbl">Admin settings</div>' +
        (d.can.manage
          ? '<button type="button" class="pc-link" data-pcc-settings>Edit</button>'
          : '') +
        '</div><div class="pc-kv"><span>Float</span><b>' +
        money(d.settings.floatAmount) +
        '</b><span>Low cash alert below</span><b>' +
        money(d.settings.lowCashAlert) +
        '</b><span>Custodian</span><b>' +
        esc(d.settings.custodianName || 'Chosen by Admin') +
        '</b><span>Categories and A/c. Head</span><b>' +
        d.categories.filter((c) => c.active && c.acHead).length +
        ' of ' +
        d.categories.filter((c) => c.active).length +
        ' set</b><span>Largest single expense</span><b>' +
        money(d.settings.largeExpenseLimit) +
        '</b></div></div></div></div>'
      );
    }

    // ------------------------------------------------------------------ wiring
    function wire() {
      const root = st.root;
      const note = root.querySelector('[data-pcc-note]');
      root.querySelectorAll('[data-pcc-month]').forEach((b) =>
        b.addEventListener('click', () => {
          st.month = shiftMonth(st.month, Number(b.dataset.pccMonth));
          render(root);
        }),
      );
      root.querySelectorAll('[data-pcc-view]').forEach((b) =>
        b.addEventListener('click', () => {
          st.view = b.dataset.pccView;
          if (st.view !== 'close') {
            try {
              localStorage.setItem('pc-layout', st.view);
            } catch {
              /* a remembered view is a convenience only */
            }
          }
          draw();
        }),
      );
      root.querySelectorAll('[data-pcc-filter]').forEach((b) =>
        b.addEventListener('click', () => {
          st.filter = b.dataset.pccFilter;
          draw();
        }),
      );
      root.querySelectorAll('[data-pcc-open]').forEach((b) =>
        b.addEventListener('click', () => {
          const e = st.data.expenses.find((x) => x.id === b.dataset.pccOpen);
          if (e) openExpense(e, false);
        }),
      );
      const add = root.querySelector('[data-pcc-add]');
      if (add) add.addEventListener('click', () => openExpense(null, false));
      const snap = root.querySelector('[data-pcc-snap]');
      if (snap) snap.addEventListener('click', () => openExpense(null, true));
      root.querySelector('[data-pcc-xlsx]').addEventListener('click', async () => {
        try {
          deps.download(
            await deps.apiBlob('/api/petty-cash/export.xlsx?month=' + st.month),
            'Petty_cash_' + st.month + '.xlsx',
          );
        } catch (error) {
          say(note, error.message || 'Could not download.', true);
        }
      });
      const settings = root.querySelector('[data-pcc-settings]');
      if (settings) settings.addEventListener('click', () => deps.openSettings());
      const print = root.querySelector('[data-pcc-print]');
      if (print) print.addEventListener('click', () => printVoucher());
      wireClose(root);
    }

    async function stepCall(body) {
      const msg = st.root.querySelector('[data-pcc-closemsg]');
      try {
        st.data = await deps.apiRequest('/api/petty-cash/vouchers/' + st.month, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        draw();
      } catch (error) {
        say(
          st.root.querySelector('[data-pcc-closemsg]') || msg,
          error.message || 'Could not save.',
          true,
        );
      }
    }
    function wireClose(root) {
      const counted = root.querySelector('[data-pcc-counted]');
      const noteBox = root.querySelector('[data-pcc-notebox]');
      const diffEl = root.querySelector('[data-pcc-diff]');
      const noteIn = root.querySelector('[data-pcc-cashnote]');
      const saveCount = () =>
        stepCall({
          action: 'count',
          countedCash: counted.value === '' ? null : Number(counted.value.replace(/,/g, '')),
          cashNote: noteIn ? noteIn.value : null,
        });
      if (counted) {
        counted.addEventListener('input', () => {
          const value = Number(counted.value.replace(/,/g, ''));
          const book = st.data.balances.cashInHand;
          const diff = Math.round((value - book) * 100) / 100;
          if (counted.value === '' || Number.isNaN(value)) {
            diffEl.textContent = '';
            noteBox.hidden = true;
            return;
          }
          diffEl.textContent = 'Difference ' + money(diff);
          diffEl.className = diff === 0 ? 'pc-pos' : 'pc-neg';
          noteBox.hidden = diff === 0;
        });
        counted.addEventListener('change', saveCount);
        if (noteIn) noteIn.addEventListener('change', saveCount);
      }
      root.querySelectorAll('[data-pcc-step]').forEach((b) =>
        b.addEventListener('click', async () => {
          const action = b.dataset.pccStep;
          if (action === 'submit' && counted) await saveCountQuiet(counted, noteIn);
          if (action === 'reopen') {
            const reason = root.querySelector('[data-pcc-reopen-reason]').value;
            return stepCall({ action, reason });
          }
          return stepCall({ action });
        }),
      );
      const scan = root.querySelector('[data-pcc-scan]');
      if (scan)
        scan.addEventListener('change', async () => {
          if (!scan.files[0]) return;
          const fd = new FormData();
          fd.append('file', scan.files[0]);
          try {
            st.data = await deps.upload(
              '/api/petty-cash/vouchers/' + st.month + '/scan',
              fd,
              'POST',
            );
            draw();
          } catch (error) {
            say(
              root.querySelector('[data-pcc-closemsg]'),
              error.message || 'Could not upload.',
              true,
            );
          }
        });
    }
    async function saveCountQuiet(counted, noteIn) {
      try {
        st.data = await deps.apiRequest('/api/petty-cash/vouchers/' + st.month, {
          method: 'POST',
          body: JSON.stringify({
            action: 'count',
            countedCash: counted.value === '' ? null : Number(counted.value.replace(/,/g, '')),
            cashNote: noteIn ? noteIn.value : null,
          }),
        });
      } catch {
        /* the submit call reports the problem */
      }
    }

    // ------------------------------------------------------------------ add / change expense (3 steps)
    function openExpense(expense, snap) {
      const dd = st.data;
      const editable = dd.can.write && !dd.locked;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
      const defaultDay = today.slice(0, 7) === st.month ? today : st.month + '-01';
      const x = {
        spentOn: expense ? expense.spentOn : defaultDay,
        categoryId: expense ? expense.categoryId : dd.categories[0] ? dd.categories[0].id : '',
        description: expense ? expense.description : '',
        supplier: expense ? expense.supplier : '',
        supplierTrn: expense ? expense.supplierTrn || '' : '',
        invoiceNo: expense ? expense.invoiceNo || '' : '',
        jobCardRef: expense ? expense.jobCardRef || '' : '',
        totalAmount: expense ? String(expense.totalAmount.toFixed(2)) : '',
        paidFrom: expense ? expense.paidFrom : 'float',
        paidByName: expense ? expense.paidByName || '' : '',
        largeNote: expense ? expense.largeNote || '' : '',
        file: null,
        busy: false,
      };
      const existing = expense && expense.files[0] ? expense.files[0] : null;
      const mount = host();
      const dis = editable ? '' : ' disabled';
      const input = (key, label, extra, type) =>
        '<label class="pc-f"><span class="pc-lbl">' +
        label +
        '</span><input class="pc-in" data-x="' +
        key +
        '" type="' +
        (type || 'text') +
        '" value="' +
        esc(x[key]) +
        '"' +
        dis +
        (extra || '') +
        '></label>';
      mount.innerHTML =
        '<div class="pc-backdrop" data-pcc-close></div><div class="pc-modal pc-modal-wide pc-modal-3" role="dialog" aria-modal="true" aria-labelledby="pcAddTitle">' +
        '<div class="pc-mh"><h4 id="pcAddTitle">' +
        (expense ? (editable ? 'Change expense' : 'Expense') : 'Add expense in 3 easy steps') +
        '</h4><button type="button" class="pc-btn pc-btn-mini" data-pcc-close aria-label="Close">&times;</button></div>' +
        '<p class="pc-sub">Receipt first, then the details, then who paid. The Save button stays off until all three are done.</p>' +
        '<div class="pc-steps">' +
        '<div class="pc-step" data-step="1"><div class="pc-step-h"><span class="pc-dot" data-dot="1">1</span><b>Attach the receipt</b></div>' +
        '<div class="pc-drop" data-drop><div class="pc-drop-name" data-file-name>' +
        (existing ? esc(existing.fileName) : 'No file yet') +
        '</div><div class="pc-sub" data-file-sub>' +
        (existing ? 'Attached' : 'Choose the bill or take a photo') +
        '</div>' +
        (editable
          ? '<label class="pc-btn pc-filebtn">' +
            (existing ? 'Replace file' : 'Choose file') +
            '<input type="file" data-x-file accept="image/*,application/pdf" hidden></label>'
          : existing
            ? '<a class="pc-link" target="_blank" rel="noopener" href="' +
              esc(existing.url) +
              '">Open receipt</a>'
            : '') +
        '</div><p class="pc-sub">PDF, JPG or PNG. A photo of the bill is fine. This is the proof for Accounts and for VAT.</p></div>' +
        '<div class="pc-step" data-step="2"><div class="pc-step-h"><span class="pc-dot" data-dot="2">2</span><b>What did you buy?</b></div><div class="pc-fields">' +
        input('spentOn', 'Date', '', 'date') +
        '<label class="pc-f"><span class="pc-lbl">Category</span><select class="pc-in" data-x="categoryId"' +
        dis +
        '>' +
        dd.categories
          .map(
            (c) =>
              '<option value="' +
              c.id +
              '"' +
              (c.id === x.categoryId ? ' selected' : '') +
              '>' +
              esc(c.name) +
              '</option>',
          )
          .join('') +
        '</select></label>' +
        input('description', 'Description', ' maxlength="300"') +
        input('supplier', 'Supplier', ' maxlength="160"') +
        input(
          'supplierTrn',
          'Supplier TRN (if on the bill)',
          ' inputmode="numeric" maxlength="15" placeholder="15 digits"',
        ) +
        '<div class="pc-hint" data-trn-hint></div>' +
        input('invoiceNo', 'Invoice no.', ' maxlength="60"') +
        input('totalAmount', 'Total on the bill (AED)', ' inputmode="decimal"') +
        '<div class="pc-hint" data-vat-hint></div></div></div>' +
        '<div class="pc-step" data-step="3"><div class="pc-step-h"><span class="pc-dot" data-dot="3">3</span><b>Who paid?</b></div>' +
        '<label class="pc-opt" data-opt="float"><input type="radio" name="pcfrom" value="float" hidden' +
        dis +
        '><b>Petty cash float</b><span class="pc-sub" data-float-after></span></label>' +
        '<label class="pc-opt" data-opt="own"><input type="radio" name="pcfrom" value="own" hidden' +
        dis +
        '><b>My own money</b><span class="pc-sub">Cash or card. Reimbursed on the voucher.</span></label>' +
        '<div data-own-box hidden>' +
        input('paidByName', 'Who paid (name)', ' maxlength="120"') +
        '</div>' +
        input('jobCardRef', 'Job card (optional)', ' maxlength="60"') +
        '<div data-large-box hidden>' +
        input('largeNote', 'Note for Management (needed above the limit)', ' maxlength="500"') +
        '</div>' +
        '<p class="pc-msg pc-msg-error" data-pcc-err hidden></p>' +
        (editable
          ? '<button type="button" class="pc-btn pc-btn-primary pc-wide" data-pcc-save>Save expense</button>'
          : '') +
        '<div class="pc-actions pc-actions-end">' +
        (expense && editable
          ? '<button type="button" class="pc-btn pc-btn-danger-outline" data-pcc-delete>Delete</button>'
          : '') +
        '<span class="pc-grow"></span><button type="button" class="pc-btn" data-pcc-close>' +
        (editable ? 'Cancel' : 'Close') +
        '</button></div></div></div></div>';
      const modal = mount.querySelector('.pc-modal');
      mount
        .querySelectorAll('[data-pcc-close]')
        .forEach((el) => el.addEventListener('click', closeModal));
      const err = modal.querySelector('[data-pcc-err]');
      const saveBtn = modal.querySelector('[data-pcc-save]');
      const q = (sel) => modal.querySelector(sel);
      const limit = dd.settings.largeExpenseLimit;
      function status() {
        const total = Number(String(x.totalAmount).replace(/,/g, ''));
        const trnOk = x.supplierTrn === '' || /^\d{15}$/.test(x.supplierTrn);
        const s1 = Boolean(x.file || existing);
        const s2 = Boolean(
          x.categoryId &&
          x.description.trim() &&
          x.supplier.trim() &&
          total > 0 &&
          trnOk &&
          x.spentOn,
        );
        const needNote = total > limit;
        const s3 =
          (x.paidFrom === 'float' || x.paidByName.trim()) && (!needNote || x.largeNote.trim());
        // A step shows its tick only when it and every step before it are done; the first
        // step still to do is the active (blue) one, as on the approved board.
        let earlier = true;
        let activeSet = false;
        [s1, s2, s3].forEach((ok, i) => {
          const done = ok && earlier;
          earlier = earlier && ok;
          const active = !done && !activeSet;
          if (active) activeSet = true;
          const dot = q('[data-dot="' + (i + 1) + '"]');
          dot.className = 'pc-dot ' + (done ? 'done' : active ? 'now' : '');
          dot.innerHTML = done ? '&#10003;' : String(i + 1);
          q('[data-step="' + (i + 1) + '"]').className =
            'pc-step' + (done ? ' pc-step-done' : active ? ' pc-step-active' : '');
        });
        q('[data-trn-hint]').innerHTML =
          x.supplierTrn === ''
            ? 'No TRN: saved as No TRN, no input VAT is claimed.'
            : trnOk
              ? '<span class="pc-pos">15 digits. Input VAT can be claimed.</span>'
              : '<span class="pc-neg">A TRN has 15 digits.</span>';
        q('[data-vat-hint]').innerHTML =
          total > 0
            ? x.supplierTrn && trnOk
              ? '<span class="pc-pos">Includes VAT ' +
                money(total / 21) +
                '. Input VAT can be claimed.</span>'
              : 'No input VAT is claimed on this entry.'
            : '';
        q('[data-opt="float"]').className = 'pc-opt' + (x.paidFrom === 'float' ? ' on' : '');
        q('[data-opt="own"]').className = 'pc-opt' + (x.paidFrom === 'own' ? ' on' : '');
        q('[data-own-box]').hidden = x.paidFrom !== 'own';
        q('[data-large-box]').hidden = !needNote;
        const after =
          dd.balances.cashInHand -
          (expense && expense.paidFrom === 'float' ? -expense.totalAmount : 0) -
          (total > 0 ? total : 0);
        q('[data-float-after]').textContent = 'Cash in hand after this: ' + money(after);
        if (saveBtn) saveBtn.disabled = !(s1 && s2 && s3) || x.busy;
      }
      modal.querySelectorAll('[data-x]').forEach((el) =>
        el.addEventListener('input', () => {
          x[el.dataset.x] = el.value;
          status();
        }),
      );
      modal.querySelectorAll('input[name="pcfrom"]').forEach((el) =>
        el.addEventListener('change', () => {
          x.paidFrom = el.value;
          status();
        }),
      );
      modal.querySelectorAll('[data-opt]').forEach((label) =>
        label.addEventListener('click', () => {
          if (!editable) return;
          x.paidFrom = label.dataset.opt;
          status();
        }),
      );
      const fileIn = q('[data-x-file]');
      if (fileIn) {
        if (snap) fileIn.setAttribute('capture', 'environment');
        fileIn.addEventListener('change', () => {
          x.file = fileIn.files[0] || null;
          q('[data-file-name]').textContent = x.file
            ? x.file.name
            : existing
              ? existing.fileName
              : 'No file yet';
          q('[data-file-sub]').textContent = x.file
            ? Math.max(1, Math.round(x.file.size / 1024)) + ' KB, ready'
            : 'Attached';
          status();
        });
        if (snap) setTimeout(() => fileIn.click(), 50);
      }
      if (saveBtn)
        saveBtn.addEventListener('click', async () => {
          x.busy = true;
          status();
          say(err, '');
          const fd = new FormData();
          fd.append(
            'data',
            JSON.stringify({
              spentOn: x.spentOn,
              categoryId: x.categoryId,
              description: x.description,
              supplier: x.supplier,
              supplierTrn: x.supplierTrn,
              invoiceNo: x.invoiceNo,
              jobCardRef: x.jobCardRef,
              totalAmount: Number(String(x.totalAmount).replace(/,/g, '')),
              paidFrom: x.paidFrom,
              paidByName: x.paidFrom === 'own' ? x.paidByName : null,
              largeNote: x.largeNote,
            }),
          );
          if (x.file) fd.append('file', x.file);
          try {
            await deps.upload(
              expense ? '/api/petty-cash/expenses/' + expense.id : '/api/petty-cash/expenses',
              fd,
              expense ? 'PUT' : 'POST',
            );
            closeModal();
            await render(st.root);
          } catch (error) {
            say(err, error.message || 'Could not save.', true);
            x.busy = false;
            status();
          }
        });
      const del = q('[data-pcc-delete]');
      if (del)
        del.addEventListener('click', async () => {
          if (del.dataset.sure !== '1') {
            del.dataset.sure = '1';
            del.textContent = 'Click again to delete';
            return;
          }
          try {
            await deps.apiRequest('/api/petty-cash/expenses/' + expense.id, { method: 'DELETE' });
            closeModal();
            await render(st.root);
          } catch (error) {
            say(err, error.message || 'Could not delete.', true);
          }
        });
      const radio = q('input[name="pcfrom"][value="' + x.paidFrom + '"]');
      if (radio) radio.checked = true;
      status();
    }

    // ------------------------------------------------------------------ voucher print (portal print style)
    function printVoucher() {
      const d = st.data;
      const v = d.voucher;
      const list = [...d.expenses].reverse();
      const rows = list
        .map((e, i) => {
          const dh = Math.floor(e.totalAmount);
          const fils = String(Math.round((e.totalAmount - dh) * 100)).padStart(2, '0');
          return (
            '<tr><td>' +
            (i + 1) +
            '</td><td>' +
            esc(shortDate(e.spentOn)) +
            '</td><td>' +
            esc(
              e.categoryName +
                ', ' +
                e.supplier +
                (e.invoiceNo ? ', inv ' + e.invoiceNo : '') +
                (e.jobCardRef ? ', ' + e.jobCardRef : ''),
            ) +
            '</td><td>' +
            (e.supplierTrn ? esc(e.supplierTrn) : 'No TRN') +
            '</td><td>' +
            (e.paidFrom === 'float' ? 'Float' : 'Own: ' + esc(e.paidByName || '')) +
            '</td><td class="num">' +
            dh +
            '</td><td class="num">' +
            fils +
            '</td></tr>'
          );
        })
        .join('');
      const total = d.totals.month;
      const sign = (label, who, when, verb) =>
        '<div class="sign-box">' +
        label +
        '<br><span class="pc-p-small">' +
        (who ? esc(verb) + ' on screen, ' + esc(stamp(when)) : 'name / signature / date') +
        '</span></div>';
      const per = ownByPerson();
      const topUp = Math.max(0, d.settings.floatAmount - d.balances.cashInHand);
      const images = list.flatMap((e) =>
        e.files.filter((f) => /^image\//.test(f.contentType)).map((f) => ({ e, f })),
      );
      const others = list.flatMap((e) =>
        e.files.filter((f) => !/^image\//.test(f.contentType)).map((f) => ({ e, f })),
      );
      const body =
        '<style>.pc-p-small{font-size:10px;color:#666}.pc-p-img{page-break-before:always;page-break-inside:avoid;margin:0 0 10px;text-align:center}.pc-p-img img{max-width:100%;max-height:235mm;border:1px solid #ccc}.pc-p-th{width:32px}.pc-p-page{display:flex;flex-direction:column;min-height:262mm}.pc-p-foot{margin-top:auto;display:flex;justify-content:space-between;font-size:10px;color:#888}.pc-p-acc{display:grid;grid-template-columns:1fr 1fr 1fr 120px;gap:16px;align-items:end;margin-top:10px}.pc-p-acc span{border-bottom:1px solid #444;padding-bottom:3px;font-size:12px}.pc-p-stamp{border:1px dashed #888;height:62px;display:flex;align-items:center;justify-content:center;color:#888;font-size:11px}</style><div class="pc-p-page"><div>' +
        '<div class="doc-head quote-head"><img class="logo logo-big" src="' +
        deps.logo +
        '" alt="Jacky\'s Distribution LLC" /><div class="qh-service"><span>Jacky\'s Service Center</span></div><div class="qh-title">PETTY CASH VOUCHER</div><div class="qh-ref">Voucher No: <strong>' +
        esc(v ? v.voucherNo : 'PCV-' + d.month.replace('-', '-') + ' (draft)') +
        '</strong></div></div>' +
        '<h2>Voucher details</h2><div class="grid"><div class="item"><span class="label">Paid to Mr./Ms.</span><span class="value">' +
        esc(d.settings.custodianName || '') +
        '</span></div><div class="item"><span class="label">Date</span><span class="value">' +
        esc(longDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) +
        '</span></div><div class="item"><span class="label">Dept.</span><span class="value">Service</span></div><div class="item"><span class="label">Period</span><span class="value">' +
        esc(monthLabel(d.month)) +
        ' · Float AED ' +
        money(d.settings.floatAmount) +
        '</span></div></div>' +
        '<h2>Expense details</h2><table><thead><tr><th class="pc-p-th">#</th><th>Date</th><th>Details (supplier, invoice)</th><th>TRN</th><th>Paid from</th><th class="num">DHS</th><th class="num">FILS</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="7">No expenses</td></tr>') +
        '</tbody></table>' +
        '<table class="totals"><tr><td>Input VAT (entries with TRN)</td><td class="num">' +
        money(d.totals.inputVat) +
        '</td></tr><tr class="grand"><td>TOTAL (AED)</td><td class="num">' +
        money(total) +
        '</td></tr></table>' +
        '<div class="block-label">TOTAL: Dirhams</div><div class="block">' +
        esc(amountInWords(total)) +
        '</div>' +
        '<h2>Settlement</h2><table><tbody><tr><td>Spent from float, to be topped up by Accounts</td><td class="num">' +
        money(topUp) +
        '</td></tr><tr><td>Reimburse staff who paid from their own money' +
        (per.length ? ' (' + esc(per.map(([n, a]) => n + ' ' + money(a)).join(', ')) + ')' : '') +
        '</td><td class="num">' +
        money(d.balances.owedToStaff) +
        '</td></tr><tr><td>Attachments (invoices and receipts, in entry order)</td><td class="num">' +
        list.reduce((s, e) => s + e.files.length, 0) +
        ' files</td></tr></tbody></table>' +
        '<div class="sign-row" style="grid-template-columns:repeat(4,1fr);gap:16px;margin-top:40px">' +
        sign('Dept. Head', v && v.checkedByName, v && v.checkedAt, 'Checked') +
        sign('Receiver', v && v.submittedByName, v && v.submittedAt, 'Submitted') +
        sign('Accounts', v && v.releasedByName, v && v.releasedAt, 'Released') +
        sign('Management', v && v.approvedByName, v && v.approvedAt, 'Approved') +
        '</div>' +
        '<h2 style="margin-top:26px">For accounts use only</h2><div class="pc-p-acc"><span>A/c. Head :</span><span>Dept. :</span><span>Amount :</span><div class="pc-p-stamp">(STAMP)</div></div></div>' +
        '<div class="pc-p-foot"><span>Printed ' +
        esc(longDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) +
        '</span><span>Page 1 of ' +
        (1 + images.length) +
        (images.length ? ', then the ' + images.length + ' attached invoices and receipts' : '') +
        '</span></div></div>' +
        (images.length || others.length
          ? images
              .map(
                ({ e, f }) =>
                  '<div class="pc-p-img"><div style="font-size:11px;margin-bottom:4px">' +
                  esc(
                    shortDate(e.spentOn) + ' · ' + e.supplier + ' · AED ' + money(e.totalAmount),
                  ) +
                  '</div><img src="' +
                  esc(location.origin + f.url) +
                  '" alt="' +
                  esc(f.fileName) +
                  '"></div>',
              )
              .join('') +
            (others.length
              ? '<p style="font-size:11px">PDF files kept in the portal: ' +
                others.map(({ e, f }) => esc(f.fileName + ' (' + e.supplier + ')')).join(', ') +
                '</p>'
              : '')
          : '');
      deps.openPrint(deps.printShell('Petty cash voucher ' + (v ? v.voucherNo : d.month), body));
    }

    // ------------------------------------------------------------------ settings (Admin > Masters)
    async function renderSettings(root) {
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      let data;
      try {
        data = await deps.apiRequest('/api/petty-cash/settings');
      } catch (error) {
        root.innerHTML = '<p class="form-note">' + esc(error.message || 'Could not load.') + '</p>';
        return;
      }
      const s = data.settings;
      const cats = data.categories.map((c) => ({ ...c }));
      const catRows = () =>
        cats
          .map(
            (c, i) =>
              '<tr><td><input class="pc-in" data-cat-name="' +
              i +
              '" maxlength="80" value="' +
              esc(c.name) +
              '"></td><td><input class="pc-in" data-cat-head="' +
              i +
              '" maxlength="80" placeholder="From Accounts" value="' +
              esc(c.acHead || '') +
              '"></td><td><label class="pc-check"><input type="checkbox" data-cat-active="' +
              i +
              '"' +
              (c.active ? ' checked' : '') +
              '> Active</label></td></tr>',
          )
          .join('');
      root.innerHTML =
        '<div class="pc"><div class="pc-panel pc-narrow"><h3>Petty cash settings</h3><p class="pc-sub">Admin &gt; Masters &gt; Petty cash. Only users given the Petty cash permissions see this and the Records page.</p>' +
        '<div class="pc-fields pc-fields-2"><label class="pc-f"><span class="pc-lbl">Float amount (AED)</span><input class="pc-in" data-set="floatAmount" inputmode="decimal" value="' +
        money(s.floatAmount) +
        '"><span class="pc-sub">Management may confirm 2,000 or 3,000. Change here any time.</span></label>' +
        '<label class="pc-f"><span class="pc-lbl">Low cash alert below (AED)</span><input class="pc-in" data-set="lowCashAlert" inputmode="decimal" value="' +
        money(s.lowCashAlert) +
        '"></label>' +
        '<label class="pc-f"><span class="pc-lbl">Custodian (enters expenses)</span><select class="pc-in" data-set="custodianProfileId"><option value="">Choose a user</option>' +
        data.logins
          .map(
            (l) =>
              '<option value="' +
              l.id +
              '"' +
              (l.id === s.custodianProfileId ? ' selected' : '') +
              '>' +
              esc(l.name) +
              '</option>',
          )
          .join('') +
        '</select></label>' +
        '<label class="pc-f"><span class="pc-lbl">Largest single expense (AED)</span><input class="pc-in" data-set="largeExpenseLimit" inputmode="decimal" value="' +
        money(s.largeExpenseLimit) +
        '"><span class="pc-sub">Above this needs a note for Management.</span></label></div>' +
        '<div class="pc-lbl pc-pad">Categories and A/c. Head</div><table class="pc-table"><thead><tr><th>Category</th><th>A/c. Head (from Accounts)</th><th></th></tr></thead><tbody data-cats>' +
        catRows() +
        '</tbody></table>' +
        '<p class="pc-sub pc-pad">Permissions in Roles and Permissions: see petty cash, add expenses (custodian), check (Service Head), approve, manage settings.</p><div class="pc-actions"><button type="button" class="pc-btn" data-cat-add>+ Add category</button><span class="pc-grow"></span><button type="button" class="pc-btn pc-btn-primary" data-set-save>Save settings</button></div><p class="pc-msg" data-set-msg hidden></p></div></div>';
      const msg = root.querySelector('[data-set-msg]');
      const sync = () => {
        root
          .querySelectorAll('[data-cat-name]')
          .forEach((el) => (cats[el.dataset.catName].name = el.value));
        root
          .querySelectorAll('[data-cat-head]')
          .forEach((el) => (cats[el.dataset.catHead].acHead = el.value));
        root
          .querySelectorAll('[data-cat-active]')
          .forEach((el) => (cats[el.dataset.catActive].active = el.checked));
      };
      root.querySelector('[data-cat-add]').addEventListener('click', () => {
        sync();
        cats.push({ id: null, name: '', acHead: '', active: true });
        root.querySelector('[data-cats]').innerHTML = catRows();
      });
      root.querySelector('[data-set-save]').addEventListener('click', async () => {
        sync();
        const get = (k) => root.querySelector('[data-set="' + k + '"]').value;
        try {
          await deps.apiRequest('/api/petty-cash/settings', {
            method: 'PUT',
            body: JSON.stringify({
              floatAmount: Number(get('floatAmount').replace(/,/g, '')),
              lowCashAlert: Number(get('lowCashAlert').replace(/,/g, '')),
              largeExpenseLimit: Number(get('largeExpenseLimit').replace(/,/g, '')),
              custodianProfileId: get('custodianProfileId') || null,
              categories: cats
                .filter((c) => c.name.trim())
                .map((c) => ({ id: c.id, name: c.name, acHead: c.acHead, active: c.active })),
            }),
          });
          say(msg, 'Saved.');
        } catch (error) {
          say(msg, error.message || 'Could not save.', true);
        }
      });
    }

    return { render, renderSettings };
  }

  window.JdPettyCash = { create };
})();
