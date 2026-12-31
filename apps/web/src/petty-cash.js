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
  const STEPS = ['draft', 'submitted', 'checked', 'verified', 'approved', 'released', 'received'];
  const STEP_LABELS = [
    'Draft',
    'Submitted',
    'Checked',
    'Verified',
    'Approved',
    'Released',
    'Received',
  ];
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
    PortalDate.date(day).slice(0, 5);
  const longDate = (day) =>
    PortalDate.date(day);
  const stamp = (value) =>
    value
      ? PortalDate.dateTime(value)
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

  const MAX_FILES = 5;

  function create(deps) {
    const esc = deps.escapeHtml;
    const st = {
      month: null,
      view: 'cards', // cards | table | close
      filter: 'all',
      data: null,
      root: null,
      voucherId: '',
      preparing: false,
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

    // Closed: cash received and nothing left to review. Everything else is still open.
    const isClosed = (v) => v.status === 'received' && v.differenceStatus !== 'open';
    const LOCK =
      '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
    const voucherPill = (v) => {
      if (!v || v.status === 'draft') return chip('Open', 'blue');
      if (v.status === 'released') return chip('Waiting for cash', 'amber');
      if (v.status === 'received')
        return v.differenceStatus === 'open'
          ? chip('Difference to review', 'red')
          : chip('Received', 'green');
      return chip(STEP_LABELS[STEPS.indexOf(v.status)], 'blue');
    };

    function host() {
      let mount = document.querySelector('.pc-modal-host');
      if (!mount) {
        mount = document.createElement('div');
        mount.className = 'pc-modal-host';
        document.body.appendChild(mount);
      }
      return mount;
    }
    let layoutCtl = null;
    function closeModal() {
      layoutCtl?.destroy();
      layoutCtl = null;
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
        const qs = [];
        if (st.month) qs.push('month=' + st.month);
        if (st.voucherId) qs.push('voucher=' + st.voucherId);
        st.data = await deps.apiRequest('/api/petty-cash' + (qs.length ? '?' + qs.join('&') : ''));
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
        ? monthName + ' month close'
        : table
          ? 'Petty cash book'
          : 'Petty cash';
      const status = voucherPill(st.preparing ? null : d.voucher);
      const arrows = (inner) =>
        '<button type="button" class="pc-btn pc-btn-mini" data-pcc-month="-1" aria-label="Previous month">&#9664;</button>' +
        inner +
        '<button type="button" class="pc-btn pc-btn-mini" data-pcc-month="1" aria-label="Next month">&#9654;</button>';
      const canAdd = d.can.write;
      return (
        (table ? '<div class="pc-crumb">Operations &gt; Petty cash</div>' : '') +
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
          ? '<button type="button" class="pc-btn pc-btn-top pc-btn-snap" data-pcc-snap>Snap a receipt</button>' +
            tip(
              'A shortcut for when you are holding the bill. On a phone it opens the camera so you can photograph the receipt; on a computer it opens the file picker. The photo is attached to a new expense and you then fill in the details. It is the same as + Add expense with the receipt step done first.',
            )
          : '') +
        (canAdd && !close
          ? '<button type="button" class="pc-btn pc-btn-top pc-btn-add" data-pcc-add>+ Add expense</button>'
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
      // Six steps. A step is done once the voucher has passed it; the next one is outlined.
      const passed = {
        submitted: 1,
        checked: 2,
        verified: 3,
        approved: 4,
        released: 5,
        received: 6,
      }[voucher.status];
      const labels = ['Submitted', 'Checked', 'Verified', 'Approved', 'Released', 'Received'];
      return (
        '<div class="pc-stepper">' +
        labels
          .map((label, i) => {
            const done = i < passed;
            const on = i === passed;
            return (
              (i ? '<i class="pc-bar' + (i <= passed ? ' on' : '') + '"></i>' : '') +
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

    const monthName = () => MONTHS[Number(st.month.slice(5, 7)) - 1];
    const nextSeq = () => {
      const d = st.data;
      const draft = d.monthVouchers.find((v) => v.status === 'draft');
      return draft ? draft.seq : d.monthVouchers.length + 1;
    };
    const voucherSentence = (v) => {
      const by = (name, when) => (name ? ' by ' + esc(name) : '') + ', ' + stamp(when);
      if (v.status === 'submitted')
        return (
          'Submitted' +
          by(v.submittedByName, v.submittedAt) +
          '. Waiting for the Dept. Head to check it.'
        );
      if (v.status === 'checked')
        return (
          'Checked' + by(v.checkedByName, v.checkedAt) + '. Waiting for Accounts to verify it.'
        );
      if (v.status === 'verified')
        return (
          'Verified' +
          by(v.verifiedByName, v.verifiedAt) +
          '. Waiting for Management to approve it.'
        );
      if (v.status === 'approved')
        return (
          'Approved' +
          by(v.approvedByName, v.approvedAt) +
          '. Waiting for Accounts to release the funds.'
        );
      if (v.status === 'released')
        return (
          'Accounts released this voucher on ' +
          stamp(v.releasedAt) +
          '. When the cash reaches the service center, count it and confirm.'
        );
      if (v.differenceStatus === 'open')
        return (
          'Received ' +
          esc(shortDate(v.receivedOn)) +
          ' with a difference of ' +
          money(v.difference) +
          '. Accounts and Admin will review it.'
        );
      const settledBy =
        v.differenceStatus === 'accepted' || v.differenceStatus === 'carried'
          ? ' Difference of ' +
            money(v.difference) +
            (v.differenceStatus === 'accepted' ? ' accepted' : ' added to the next release') +
            (v.differenceByName ? ' by ' + esc(v.differenceByName) : '') +
            (v.differenceAt ? ' on ' + stamp(v.differenceAt) : '') +
            '.' +
            (v.differenceStatus === 'accepted' && v.shortFloat > 0
              ? ' The float stays short by ' + money(v.shortFloat) + '.'
              : '')
          : '';
      return (
        'Cash received on ' +
        esc(shortDate(v.receivedOn)) +
        (v.receivedByName ? ' by ' + esc(v.receivedByName) : '') +
        '.' +
        settledBy +
        ' This voucher is closed.'
      );
    };
    // Differences from earlier vouchers that this voucher's money includes (#475).
    const carriedOf = (v) => {
      if (!v) return st.data.pendingCarry || [];
      if (v.carried && v.carried.length) return v.carried;
      // Received before the link was kept: the amount is known, the earlier voucher is not.
      return v.status === 'received' && (v.carryInFloat || v.carryInOwn)
        ? [{ float: v.carryInFloat, own: v.carryInOwn }]
        : [];
    };
    const carryName = (c) => (c.seq ? 'voucher ' + c.seq : 'an earlier voucher');
    const carryTitle = (c, amount) =>
      (c.kind === 'held' ? 'Held back on ' : amount < 0 ? 'Received extra on ' : 'Not settled from ') +
      carryName(c);
    const carryStory = (c, amount) =>
      c.kind === 'held'
        ? 'Released short by ' +
          esc(c.byName || 'Accounts') +
          (c.note ? ': ' + esc(c.note) : '') +
          '.'
        : c.receivedOn
        ? 'Cash received ' +
          (amount < 0 ? 'over' : 'short') +
          ' on ' +
          esc(longDate(c.receivedOn)) +
          '. Added to the next release' +
          (c.byName ? ' by ' + esc(c.byName) : '') +
          (c.at ? ' on ' + esc(longDate(new Date(c.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) : '') +
          '.'
        : '';
    // Lines under "Top up the float" and "Reimburse" in the cash received pop-up.
    const carryLines = (v, part) => {
      const list = carriedOf(v).filter((c) => c[part]);
      if (!list.length) return '';
      const carried = list.reduce((sum, c) => sum + c[part], 0);
      return (
        '<div class="pc-carry"><div><span>This voucher&#39;s expenses (voucher ' +
        v.seq +
        ')</span><b>' +
        money(v.expected[part] - carried) +
        '</b></div>' +
        list
          .map(
            (c) =>
              '<div class="prev"><span>' +
              carryTitle(c, c[part]) +
              '<small>' +
              carryStory(c, c[part]) +
              '</small></span><b>' +
              money(c[part]) +
              '</b></div>',
          )
          .join('') +
        '</div>'
      );
    };
    const carryTotalOf = (list) => list.reduce((sum, c) => sum + c.float + c.own, 0);
    // The amount to hand over, shown to whoever verifies, approves or releases.
    const carryBox = (v, always) => {
      const list = carriedOf(v);
      if (!list.length && !always) return '';
      return (
        '<div class="pc-rec"><div class="pc-rec-h">Amount to give the custodian</div>' +
        '<div class="pc-rec-r"><span>This voucher&#39;s expenses (voucher ' +
        v.seq +
        ')</span><b>' +
        money(v.expected.total - carryTotalOf(list)) +
        '</b></div>' +
        list
          .map(
            (c) =>
              '<div class="pc-rec-r prev"><span>' +
              carryTitle(c, c.float + c.own) +
              '<small>' +
              carryStory(c, c.float + c.own) +
              '</small></span><b>' +
              money(c.float + c.own) +
              '</b></div>',
          )
          .join('') +
        '<div class="pc-rec-r tot"><b>Total due</b><b>' +
        money(v.expected.total) +
        '</b></div></div>'
      );
    };
    // Accounts enters what is handed over; less than the amount due needs a reason.
    const releaseForm = (v, action) => {
      const due = v.expected;
      const now = v.released || due;
      const box = (part, label) =>
        due[part] > 0
          ? '<label class="pc-f"><span class="pc-lbl">' +
            label +
            '</span><input class="pc-in" inputmode="decimal" data-rel="' +
            part +
            '" data-due="' +
            due[part].toFixed(2) +
            '" value="' +
            now[part].toFixed(2) +
            '"></label>'
          : '';
      const two = due.float > 0 && due.own > 0;
      return (
        '<div data-rel-form data-rel-action="' +
        action +
        '" data-rel-vid="' +
        v.id +
        '"><div class="pc-fields" style="margin-top:0.8rem">' +
        box('float', two ? 'Releasing now: float top-up' : 'Amount you are releasing now') +
        box('own', two ? 'Releasing now: to staff' : 'Amount you are releasing now') +
        '<label class="pc-f" data-rel-why hidden><span class="pc-lbl">Reason for releasing less (required)</span><input class="pc-in" maxlength="500" data-rel="note" value="' +
        esc(v.releaseNote || '') +
        '"></label></div><div class="pc-info" data-rel-info></div></div>'
      );
    };
    function inTransitHtml() {
      const list = st.data.inTransit;
      if (!list.length) return '';
      const parts = list.map((t) => {
        const bits = [];
        if (t.float > 0) bits.push('<b>' + money(t.float) + '</b> to top up the float');
        if (t.own > 0)
          bits.push(
            '<b>' +
              money(t.own) +
              '</b> to reimburse ' +
              esc(t.payees.filter(Boolean).join(' and ') || 'staff'),
          );
        return bits.join(' and ');
      });
      return (
        '<div class="pc-info pc-transit"><b>On the way from Accounts:</b> ' +
        parts.join('; ') +
        '. It is added to the book only after you confirm you received it.</div>'
      );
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
      const group = (label, side, tone) =>
        '<div class="pc-grp' +
        (tone ? ' ' + tone : '') +
        '"><span>' +
        label +
        '</span><span>' +
        side +
        '</span></div>';
      let entries = '';
      for (const v of d.monthVouchers) {
        const mine = list.filter((e) => e.voucherId === v.id);
        if (!mine.length) continue;
        entries +=
          group(
            'On voucher ' +
              v.seq +
              ' of ' +
              d.voucherLimit +
              (isClosed(v)
                ? ' &middot; closed'
                : v.status === 'draft'
                  ? ' &middot; reopened'
                  : ' &middot; in progress'),
            v.submittedAt ? 'Submitted ' + esc(shortDate(String(v.submittedAt).slice(0, 10))) : '',
            isClosed(v) ? 'closed' : 'open',
          ) + mine.map(expenseCard).join('');
      }
      const open = list.filter((e) => !e.voucherId);
      if (open.length) {
        const k = nextSeq();
        entries +=
          group(
            k > d.voucherLimit
              ? "Open &middot; waits for next month's voucher"
              : 'Open &middot; goes on voucher ' + k,
            'Can still be added and changed',
            'open',
          ) + open.map(expenseCard).join('');
      }
      const openAll = d.expenses.filter((e) => !e.voucherId);
      const openSum = openAll.reduce((sum, e) => sum + e.totalAmount, 0);
      const vcard = (v) =>
        '<div class="pc-panel ' +
        (isClosed(v) ? 'pc-v-closed' : 'pc-v-live') +
        '"><div class="pc-flex"><div class="pc-lbl">' +
        esc(monthName()) +
        ' voucher ' +
        v.seq +
        ' of ' +
        d.voucherLimit +
        '</div>' +
        (isClosed(v)
          ? '<span class="pc-chip pc-chip-closed">' + LOCK + ' Received</span>'
          : voucherPill(v)) +
        '</div>' +
        (v.status === 'draft'
          ? '<p class="pc-sub pc-pad">' +
            v.entryCount +
            ' entries on it. Open it to count the cash and submit.</p>'
          : stepperHtml(v) + '<p class="pc-sub pc-pad">' + voucherSentence(v) + '</p>') +
        (v.status === 'released' && d.can.write
          ? '<button type="button" class="pc-btn pc-btn-primary pc-wide" data-pcc-receive="' +
            v.id +
            '">Confirm cash received</button>'
          : '<button type="button" class="pc-btn pc-wide" data-pcc-voucher="' +
            v.id +
            '">Open the voucher</button>') +
        '</div>';
      const nextCard = () =>
        '<div class="pc-panel pc-v-live"><div class="pc-flex"><div class="pc-lbl">' +
        esc(monthName()) +
        ' voucher ' +
        (d.monthVouchers.length + 1) +
        ' of ' +
        d.voucherLimit +
        '</div>' +
        chip('Open', 'blue') +
        '</div><p class="pc-sub pc-pad">' +
        (openAll.length
          ? openAll.length +
            (openAll.length === 1 ? ' entry, AED ' : ' entries, AED ') +
            money(openSum) +
            '. The next voucher is made from the open entries.'
          : 'No open entries yet. The next voucher is made from the open entries.') +
        ' This month allows ' +
        d.voucherLimit +
        (d.voucherLimit === 1 ? ' voucher.' : ' vouchers.') +
        '</p><button type="button" class="pc-btn ' +
        (d.monthVouchers.length ? '' : 'pc-btn-primary ') +
        'pc-wide" data-pcc-voucher="new">' +
        (d.monthVouchers.length ? 'Open the voucher' : 'Prepare ' + esc(monthName()) + ' voucher') +
        '</button></div>';
      const draftCard = d.monthVouchers.find((v) => v.status === 'draft');
      const blockText = d.prepareBlockedBy
        ? 'Voucher ' +
          esc(d.prepareBlockedBy) +
          ' has a cash difference waiting for Accounts.<br>The next voucher can be prepared after Accounts accepts it or adds it to the next release. New expenses can still be entered.'
        : '';
      const cardsRight =
        d.monthVouchers.map((v) => vcard(v)).join('') +
        (blockText ? '<div class="pc-info warn">' + blockText + '</div>' : '') +
        (!draftCard && d.canPrepareNext ? nextCard() : '') +
        (!draftCard && !d.canPrepareNext && !d.prepareBlockedBy && openAll.length
          ? '<div class="pc-panel"><p class="pc-sub">This month allows ' +
            d.voucherLimit +
            (d.voucherLimit === 1 ? ' voucher' : ' vouchers') +
            ' and all are used. The ' +
            openAll.length +
            " open entries wait for next month's voucher.</p></div>"
          : '');
      return (
        '<div class="pc-grid"><div class="pc-col">' +
        '<div class="pc-panel"><div class="pc-flex"><div><div class="pc-lbl">Cash in hand (book) ' +
        tip(
          'What the cash box should hold according to the book: the float, minus expenses Accounts has not yet topped up, minus any shortfall you confirmed when the cash arrived. It goes back up only after you confirm the cash received.',
        ) +
        '</div><div class="pc-big' +
        (d.balances.low ? ' pc-neg' : ' pc-pos') +
        '">' +
        money(d.balances.cashInHand) +
        '</div></div><div class="pc-right pc-sub">of the ' +
        money(d.settings.floatAmount) +
        ' float<br>Spent ' +
        money(
          Math.max(
            0,
            d.settings.floatAmount -
              d.balances.cashInHand -
              (d.balances.shortFloat || 0) -
              (d.balances.heldFloat || 0),
          ),
        ) +
        ((d.balances.shortFloat || 0) !== 0
          ? ' · <b class="pc-neg">Short ' + money(d.balances.shortFloat) + '</b>'
          : '') +
        ((d.balances.heldFloat || 0) !== 0
          ? ' · <b class="pc-neg">Held by Accounts ' + money(d.balances.heldFloat) + '</b>'
          : '') +
        ' · Owed to staff ' +
        money(d.balances.owedToStaff) +
        '</div></div><div class="pc-meter"><i style="width:' +
        pct.toFixed(1) +
        '%"></i></div>' +
        inTransitHtml() +
        '</div>' +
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
        (entries
          ? entries
          : '<p class="pc-empty">' +
            (d.expenses.length ? 'Nothing matches this filter.' : 'No expenses this month yet.') +
            '</p>') +
        '</div></div><div class="pc-col">' +
        cardsRight +
        '<div class="pc-panel"><div class="pc-lbl">How it works</div><ol class="pc-how"><li>Buy what the job needs.</li><li>Add the expense and attach the receipt.</li><li>Pick Float or Own money.</li><li>Prepare a voucher, sign, send to Accounts.</li><li>When the cash arrives, count it and confirm.</li></ol></div>' +
        '</div></div>'
      );
    }

    // ------------------------------------------------------------------ table view (Option A)
    function tableHtml() {
      const d = st.data;
      const tile = (label, value, sub, tone, help) =>
        '<div class="pc-tile"><div class="pc-lbl">' +
        label +
        (help ? ' ' + tip(help) : '') +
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
        tile(
          'Spent from float',
          money(d.totals.fromFloat),
          d.totals.floatCount + ' entries',
          '',
          'Expenses paid from the cash box this month, before Accounts tops the float up.',
        ) +
        tile(
          'Cash in hand',
          money(d.balances.cashInHand),
          'Alert below ' +
            money(d.settings.lowCashAlert) +
            ((d.balances.shortFloat || 0) !== 0
              ? ' · includes a short of ' + money(d.balances.shortFloat)
              : '') +
            ((d.balances.heldFloat || 0) !== 0
              ? ' · ' + money(d.balances.heldFloat) + ' held by Accounts'
              : ''),
          d.balances.low ? 'pc-neg' : 'pc-pos',
          'The book balance of the cash box: float minus expenses not yet topped up, minus any shortfall confirmed at receipt.',
        ) +
        tile(
          'Owed to staff',
          money(d.balances.owedToStaff),
          d.totals.ownCount + ' entries paid from own money',
          'pc-amber',
          'Staff paid these from their own pocket. They are reimbursed on the voucher.',
        ) +
        tile(
          'Input VAT claimable',
          money(d.totals.inputVat),
          'Entries with a TRN',
          '',
          'VAT you can claim back, worked out as the total divided by 21, only for entries that carry a 15-digit supplier TRN.',
        ) +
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
        '</tbody></table></div><p class="pc-sub pc-pad">Entries without a TRN are marked No TRN and carry no input VAT. Each entry needs its invoice or receipt attached. Once a voucher is submitted its entries lock. Staff who paid from their own money are reimbursed on the same voucher.</p>'
      );
    }

    // ------------------------------------------------------------------ month close (what each role sees, #468)
    const tip = (text) =>
      '<span class="tooltip" tabindex="0"><span class="tooltip-icon" aria-hidden="true">i</span><span class="tooltip-bubble" role="tooltip">' +
      text +
      '</span></span>';
    // Entries that belong on a voucher: its own once submitted, otherwise its own plus every open entry.
    function mineOf(v) {
      const all = st.data.expenses;
      if (v && v.status !== 'draft') return all.filter((e) => e.voucherId === v.id);
      return all.filter((e) => !e.voucherId || (v && e.voucherId === v.id));
    }
    function ownByPerson(list) {
      const totals = {};
      for (const e of list || st.data.expenses)
        if (e.paidFrom === 'own')
          totals[e.paidByName] = (totals[e.paidByName] || 0) + e.totalAmount;
      return Object.entries(totals);
    }
    function closeHtml() {
      const d = st.data;
      const v = st.preparing && d.canPrepareNext ? null : d.voucher;
      const status = v ? v.status : 'draft';
      const draft = status === 'draft';
      const vno = v ? v.seq : d.monthVouchers.length + 1;
      const mine = mineOf(v);
      const missing = mine.filter((e) => !e.files.length).length;
      const noTrn = mine.filter((e) => !e.supplierTrn).length;
      const dot = (state, n) =>
        '<span class="pc-dot ' + state + '">' + (state === 'done' ? '&#10003;' : n) + '</span>';
      const book = d.balances.cashInHand;
      const counted = v && v.countedCash !== null ? v.countedCash : null;
      const diff = counted === null ? null : Math.round((counted - book) * 100) / 100;
      const okReceipts = mine.length > 0 && missing === 0;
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
      const per = ownByPerson(mine);
      const sumOf = (from) =>
        mine.filter((e) => e.paidFrom === from).reduce((sum, e) => sum + e.totalAmount, 0);
      const owedLine = per.length
        ? ' and <b>' +
          money(sumOf('own')) +
          '</b> to reimburse ' +
          esc(per.map(([n, a]) => n + ' (' + money(a) + ')').join(' and '))
        : '';
      const vid = v ? ' data-pcc-vid="' + v.id + '"' : '';
      const paperButtons = () =>
        '<button type="button" class="pc-btn" data-pcc-print>Print voucher</button>' +
        (v && !draft && (d.can.write || d.can.approve || d.can.release)
          ? '<label class="pc-btn pc-filebtn">Upload signed scan<input type="file" data-pcc-scan' +
            vid +
            ' accept="image/*,application/pdf" hidden></label>'
          : '') +
        (v && v.scanUrl
          ? '<a class="pc-link" target="_blank" rel="noopener" href="' +
            esc(v.scanUrl) +
            '">Signed copy: ' +
            esc(v.scanFileName) +
            '</a>'
          : '');
      // Only the custodian prepares vouchers and sees the checklist.
      const custodian = d.can.write;
      const turns = {
        submitted: ['check', d.can.check, 'Check voucher', 'check'],
        checked: ['verify', d.can.release, 'Verify voucher (Accounts)', 'verify'],
        verified: ['approve', d.can.approve, 'Approve voucher', 'approve'],
        approved: ['release', d.can.release, 'Release funds (Accounts)', 'release the funds for'],
      };
      const turn = v && turns[status] && turns[status][1] ? turns[status] : null;
      const canReopen =
        (['submitted', 'checked', 'verified', 'approved'].includes(status) &&
          (d.can.check || d.can.approve)) ||
        (status === 'checked' && d.can.release);
      // ---- vouchers this month
      const nextMonth = MONTHS[Number(shiftMonth(st.month, 1).slice(5, 7)) - 1];
      const openAll = d.expenses.filter((e) => !e.voucherId);
      const vrow = (v2) => {
        const view = (label) =>
          '<button type="button" class="pc-btn" data-pcc-voucher="' + v2.id + '">' + label + '</button>';
        const act =
          v2.status === 'released' && custodian
            ? view('View expenses') +
              '<button type="button" class="pc-btn pc-btn-primary" data-pcc-receive="' +
              v2.id +
              '">Confirm cash received</button>'
            : view(v2.status === 'draft' && custodian ? 'Prepare voucher ' + v2.seq : 'View expenses');
        return (
          '<div class="pc-vrow' +
          (v && v2.id === v.id ? ' sel' : '') +
          '"><div class="pc-row-main"><b>Voucher ' +
          v2.seq +
          ' &middot; ' +
          esc(v2.voucherNo) +
          '</b><div class="pc-sub">' +
          v2.entryCount +
          (v2.entryCount === 1 ? ' entry' : ' entries') +
          ' &middot; ' +
          (v2.status === 'draft'
            ? money(v2.entryTotal) + ' &middot; not submitted yet'
            : (v2.released
                ? money(v2.released.total) +
                  ' released' +
                  (v2.held.total > 0 ? ' &middot; ' + money(v2.held.total) + ' held back' : '')
                : money(v2.expected.total) + ' to release') +
              ' &middot; submitted ' +
              stamp(v2.submittedAt)) +
          '</div></div>' +
          voucherPill(v2) +
          act +
          '</div>'
        );
      };
      const nextRow = () =>
        '<div class="pc-vrow' +
        (!v ? ' sel' : '') +
        '"><div class="pc-row-main"><b>Voucher ' +
        (d.monthVouchers.length + 1) +
        ' &middot; PCV-' +
        d.month +
        '-' +
        (d.monthVouchers.length + 1) +
        '</b><div class="pc-sub">' +
        (openAll.length
          ? openAll.length +
            (openAll.length === 1 ? ' open entry' : ' open entries') +
            ' &middot; ' +
            money(openAll.reduce((sum, e) => sum + e.totalAmount, 0)) +
            ' &middot; not submitted yet'
          : 'No new expenses yet. You can prepare it after adding one.') +
        '</div></div>' +
        chip('Open', 'blue') +
        '<button type="button" class="pc-btn" data-pcc-voucher="new"' +
        (openAll.length ? '' : ' disabled') +
        '>Prepare voucher ' +
        (d.monthVouchers.length + 1) +
        '</button></div>';
      const hasDraft = d.monthVouchers.some((x) => x.status === 'draft');
      const vouchersPanel =
        '<div class="pc-panel"><div class="pc-flex"><div class="pc-lbl">Vouchers this month ' +
        tip(
          'Each voucher takes the entries that were open when it was prepared. Admin sets how many vouchers a month may have.',
        ) +
        '</div><span class="pc-sub">' +
        d.monthVouchers.length +
        ' of up to ' +
        d.voucherLimit +
        ' used &middot; set by Admin</span></div>' +
        d.monthVouchers
          .filter((x) => custodian || x.status !== 'draft' || x.reopenReason)
          .map(vrow)
          .join('') +
        (custodian && !hasDraft && d.canPrepareNext ? nextRow() : '') +
        (d.prepareBlockedBy
          ? '<div class="pc-info warn"><b>Cash difference waiting for Accounts on ' +
            esc(d.prepareBlockedBy) +
            '.</b><br>The next voucher can be prepared after Accounts accepts it or adds it to the next release.</div>'
          : '') +
        (custodian && !hasDraft && !d.canPrepareNext && !d.prepareBlockedBy
          ? '<div class="pc-notebox">No more vouchers can be started in ' +
            esc(monthName()) +
            ': the limit of ' +
            d.voucherLimit +
            ' is used. New entries wait for ' +
            esc(nextMonth) +
            '.</div>'
          : '') +
        '</div>';

      // ---- difference review (Accounts and Admin)
      const reviewer = d.can.release || d.can.manage;
      const diffPanels = reviewer
        ? d.monthVouchers
            .filter((x) => x.differenceStatus === 'open')
            .map(
              (x) =>
                '<div class="pc-diffbox"><div class="pc-flex"><div class="pc-lbl pc-warn-lbl">Voucher ' +
                x.seq +
                ': difference to review (Accounts and Admin) ' +
                tip(
                  'Accept difference: the money is treated as lost or short, the book keeps what was really received and the voucher closes. Add to next release: Accounts pays the difference with the next voucher and it clears when that voucher is received. The next voucher cannot be prepared until you choose.',
                ) +
                '</div>' +
                chip(money(x.difference), 'red') +
                '</div>' +
                '<div class="pc-stats"><div><span class="pc-sub">Released by Accounts</span><b>' +
                money((x.released || x.expected).total) +
                '</b></div>' +
                '<div><span class="pc-sub">Received, ' +
                esc(shortDate(x.receivedOn)) +
                (x.receivedByName ? ' by ' + esc(x.receivedByName) : '') +
                '</span><b>' +
                money(x.receivedTotal) +
                '</b></div><div class="bad"><span class="pc-sub">Difference</span><b>' +
                money(x.difference) +
                '</b></div></div>' +
                '<p class="pc-sub pc-pad"><b>Note from custodian:</b> ' +
                esc(x.receivedNote || '') +
                '</p>' +
                '<div class="pc-actions"><button type="button" class="pc-btn pc-btn-primary" data-pcc-diff-act="accept_difference" data-pcc-vid="' +
                x.id +
                '">Accept difference</button><button type="button" class="pc-btn" data-pcc-diff-act="carry_difference" data-pcc-vid="' +
                x.id +
                '">Add to next release</button></div></div>',
            )
            .join('')
        : '';
      // An accepted difference can be changed to "add to next release" if it was a mistake.
      const acceptedPanels = reviewer
        ? d.monthVouchers
            .filter((x) => x.differenceStatus === 'accepted')
            .map(
              (x) =>
                '<div class="pc-panel"><div class="pc-flex"><div class="pc-lbl">Voucher ' +
                x.seq +
                ': difference accepted ' +
                tip(
                  'Use this if the difference was accepted by mistake. It changes to Add to next release: Accounts pays it with the next voucher and it clears when that voucher is received.',
                ) +
                '</div>' +
                chip(money(x.difference), 'amber') +
                '</div><p class="pc-sub pc-pad">Accepted' +
                (x.differenceByName ? ' by ' + esc(x.differenceByName) : '') +
                (x.differenceAt ? ' on ' + esc(stamp(x.differenceAt)) : '') +
                '. The float stays short by ' +
                money(x.shortFloat + x.shortOwn) +
                '.</p><div class="pc-actions"><button type="button" class="pc-btn" data-pcc-diff-act="reopen_difference" data-pcc-vid="' +
                x.id +
                '">Change to add to next release</button></div></div>',
            )
            .join('')
        : '';

      // ---- checklist for the voucher being prepared or opened
      const checklist =
        '<div class="pc-panel"><div class="pc-lbl">Month-end checklist &middot; voucher ' +
        vno +
        '</div>' +
        row(
          okReceipts ? 'done' : 'wait',
          1,
          'Every entry has its receipt',
          mine.length
            ? mine.length - missing + ' of ' + mine.length + ' attached'
            : 'No expenses yet',
        ) +
        row(
          mine.length ? 'done' : 'wait',
          2,
          'TRN entered, or marked No TRN',
          mine.length - noTrn + ' with TRN, ' + noTrn + ' No TRN (no VAT claim, 0.00)',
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
                (mine.length && okReceipts ? '' : ' disabled') +
                '>Prepare voucher</button>'
            : '',
        ) +
        (v && v.released && v.held.total > 0
          ? '<div class="pc-info">Accounts released <b>' +
            money(v.released.total) +
            '</b> of ' +
            money(v.expected.total) +
            '. The ' +
            money(v.held.total) +
            ' held back comes with a later voucher.</div>'
          : '') +
        '<div class="pc-info"' +
        (v && v.released && v.held.total > 0 ? ' hidden' : '') +
        '>Ask Accounts to release <b>' +
        money(sumOf('float')) +
        '</b> to bring the float back to ' +
        money(d.settings.floatAmount) +
        owedLine +
        carriedOf(v)
          .map(
            (c) =>
              (c.float + c.own < 0 ? ', less <b>' : ', plus <b>') +
              money(Math.abs(c.float + c.own)) +
              '</b> ' +
              (c.kind === 'held'
                ? 'held back on '
                : c.float + c.own < 0
                  ? 'received extra on '
                  : 'not settled from ') +
              carryName(c),
          )
          .join('') +
        '.</div>' +
        (v && v.reopenReason && draft
          ? '<p class="pc-sub pc-pad">Reopened: ' + esc(v.reopenReason) + '</p>'
          : '') +
        (custodian ? '<p class="pc-msg" data-pcc-closemsg hidden></p>' : '') +
        '<div class="pc-actions">' +
        paperButtons() +
        '</div></div>';

      // ---- the step of the person looking, or who has the voucher now
      const holder = {
        draft: 'the custodian',
        submitted: 'the Dept. Head',
        checked: 'Accounts',
        verified: 'Management',
        approved: 'Accounts',
        released: 'the custodian, to confirm the cash',
      };
      const total = money(mine.reduce((sum, e) => sum + e.totalAmount, 0));
      const entries = mine.length + (mine.length === 1 ? ' entry' : ' entries') + ', AED ' + total;
      let turnPanel = '';
      // Until the custodian confirms, Accounts may correct the amount released.
      const changing = v && status === 'released' && d.can.release && v.expected.total > 0;
      if (turn || canReopen || changing || !custodian) {
        const title = !v
          ? 'No voucher submitted yet'
          : turn
            ? 'Your step: ' + turn[3] + ' voucher ' + vno
            : status === 'received'
              ? 'Voucher ' + vno + ' is complete'
              : 'Voucher ' + vno + ' is with ' + holder[status];
        const text = turn
          ? 'Check the expenses and receipts below. ' +
            entries +
            '. ' +
            (v.cashNote
              ? 'Counted cash differed from the book: ' + esc(v.cashNote)
              : 'Cash counted by the custodian matched the book.')
          : 'Nothing for you to do now.' +
            (status === 'verified' && d.can.release
              ? ' You will be notified when Management approves it, to release ' +
                money(v.expected.total) +
                '.'
              : '');
        turnPanel =
          '<div class="pc-panel pc-turn"><div class="pc-lbl">' +
          esc(title) +
          '</div><p class="pc-turn-text">' +
          text +
          '</p>' +
          (turn ? carryBox(v, turn[0] === 'release') : '') +
          (turn && turn[0] === 'release' && v.expected.total > 0 ? releaseForm(v, 'release') : '') +
          (changing ? '<div data-rel-box hidden>' + releaseForm(v, 'change_release') + '</div>' : '') +
          (v && v.reopenReason && draft
            ? '<p class="pc-turn-text">Sent back: ' + esc(v.reopenReason) + '</p>'
            : '') +
          '<div class="pc-actions">' +
          (changing
            ? '<button type="button" class="pc-btn" data-rel-open>Change released amount</button><button type="button" class="pc-btn pc-btn-primary" data-pcc-step="change_release" data-pcc-vid="' +
              v.id +
              '" hidden>Save amount</button>'
            : '') +
          (turn
            ? '<button type="button" class="pc-btn pc-btn-primary" data-pcc-step="' +
              turn[0] +
              '"' +
              vid +
              '>' +
              (turn[0] === 'release' ? 'Release AED ' + money(v.expected.total) : turn[2]) +
              '</button>'
            : '') +
          (canReopen
            ? '<button type="button" class="pc-btn" data-pcc-sendback>Send back with a reason</button>'
            : '') +
          (!custodian && v && !draft ? paperButtons() : '') +
          '</div>' +
          (canReopen
            ? '<div class="pc-reopen" data-pcc-sendbox hidden><input class="pc-in" data-pcc-reopen-reason maxlength="500" placeholder="Reason for sending back (required)"><button type="button" class="pc-btn" data-pcc-step="reopen"' +
              vid +
              '>Send back</button></div>'
            : '') +
          '<p class="pc-msg" data-pcc-turnmsg hidden></p></div>';
      }

      // ---- the expenses on this voucher, with their receipts
      const expensePanel =
        '<div class="pc-panel" data-pcc-exp><div class="pc-flex"><div class="pc-lbl">Expenses in voucher ' +
        vno +
        (v ? ' &middot; ' + esc(v.voucherNo) : '') +
        '</div><span class="pc-sub">' +
        mine.length +
        (mine.length === 1 ? ' entry' : ' entries') +
        '</span></div>' +
        (mine.length
          ? '<div class="pc-exp-wrap"><table class="pc-exp"><thead><tr><th>Date</th><th>Supplier and details</th><th>Receipt</th><th class="r">Amount (AED)</th></tr></thead><tbody>' +
            [...mine]
              .reverse()
              .map(
                (e) =>
                  '<tr><td class="nw">' +
                  esc(longDate(e.spentOn)) +
                  '</td><td><b>' +
                  esc(e.supplier) +
                  '</b><div class="pc-sub">' +
                  esc(
                    [
                      e.description,
                      e.categoryName,
                      e.paidFrom === 'own' ? 'Own money, ' + e.paidByName : 'Float',
                      e.supplierTrn ? 'TRN ' + e.supplierTrn : 'No TRN',
                      e.invoiceNo ? 'Invoice ' + e.invoiceNo : '',
                      e.jobCardRef,
                      e.largeNote ? 'Note: ' + e.largeNote : '',
                    ]
                      .filter(Boolean)
                      .join(' \u00b7 '),
                  ) +
                  '</div></td><td>' +
                  (e.files.length
                    ? e.files
                        .map(
                          (f) =>
                            '<a class="pc-link" target="_blank" rel="noopener" href="' +
                            esc(f.url) +
                            '">' +
                            esc(f.fileName) +
                            '</a>',
                        )
                        .join('<br>')
                    : chip('Missing', 'red')) +
                  '</td><td class="r nw">' +
                  money(e.totalAmount) +
                  '</td></tr>',
              )
              .join('') +
            '<tr class="tot"><td colspan="3">Total</td><td class="r">' +
            total +
            '</td></tr></tbody></table></div>'
          : '<p class="pc-sub pc-pad">No expenses yet.</p>') +
        '</div>';

      // ---- who signs, in the real order
      const sign = (n, label, who, when, waitText, verb) =>
        row(
          who ? 'done' : 'wait',
          n,
          label,
          who ? esc(who) + (when ? ', ' + verb + ' ' + stamp(when) : '') : waitText,
        );
      const receivedRow =
        v && v.status === 'received'
          ? row(
              v.differenceStatus === 'open' ? 'warn' : 'done',
              6,
              'Cash received (custodian)',
              'Received ' +
                esc(shortDate(v.receivedOn)) +
                (v.receivedByName ? ' by ' + esc(v.receivedByName) : '') +
                (v.difference ? ' with a difference of ' + money(v.difference) : ''),
            )
          : row('wait', 6, 'Cash received (custodian)', 'Custodian, waiting for the cash');
      const vpm = d.can.manage
        ? '<input class="pc-in pc-in-s" style="width:5.5rem" type="number" min="1" max="10" step="1" data-pcc-vpm aria-label="Vouchers per month" value="' +
          d.voucherLimit +
          '">'
        : '<b>' + d.voucherLimit + '</b>';
      return (
        '<div class="pc-grid pc-grid-close"><div class="pc-col">' +
        turnPanel +
        vouchersPanel +
        diffPanels +
        acceptedPanels +
        expensePanel +
        (custodian ? checklist : '') +
        '</div><div class="pc-col"><div class="pc-panel"><div class="pc-lbl">Who signs, voucher ' +
        vno +
        ' (in this order)</div>' +
        sign(
          1,
          'Receiver (custodian)',
          v && v.submittedByName,
          v && v.submittedAt,
          'Custodian, waiting',
          'submitted',
        ) +
        sign(
          2,
          'Dept. Head',
          v && v.checkedByName,
          v && v.checkedAt,
          'Service Head, waiting',
          'checked',
        ) +
        sign(
          3,
          'Accounts (verifies)',
          v && v.verifiedByName,
          v && v.verifiedAt,
          'Accounts, waiting',
          'verified',
        ) +
        sign(
          4,
          'Management (approves)',
          v && v.approvedByName,
          v && v.approvedAt,
          'Waiting',
          'approved',
        ) +
        sign(
          5,
          'Accounts (releases funds)',
          v && v.releasedByName,
          v && v.releasedAt,
          'Accounts, waiting',
          'released',
        ) +
        receivedRow +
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
        '</b><span>Vouchers per month ' +
        tip('A limit from 1 to 10. Changing it never affects vouchers already submitted.') +
        '</span>' +
        vpm +
        '<span>Categories and A/c. Head</span><b>' +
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
          st.voucherId = '';
          st.preparing = false;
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
      root.querySelectorAll('[data-pcc-voucher]').forEach((b) =>
        b.addEventListener('click', async () => {
          const id = b.dataset.pccVoucher;
          st.view = 'close';
          st.preparing = id === 'new';
          st.voucherId = id === 'new' ? '' : id;
          await render(root);
          if (b.textContent === 'View expenses')
            root.querySelector('[data-pcc-exp]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }),
      );
      root.querySelectorAll('[data-pcc-receive]').forEach((b) =>
        b.addEventListener('click', () => {
          const v = st.data.monthVouchers.find((x) => x.id === b.dataset.pccReceive);
          if (v) openReceive(v);
        }),
      );
      root
        .querySelectorAll('[data-pcc-diff-act]')
        .forEach((b) =>
          b.addEventListener('click', () =>
            stepCall({ action: b.dataset.pccDiffAct, voucherId: b.dataset.pccVid }),
          ),
        );
      const vpmSel = root.querySelector('[data-pcc-vpm]');
      if (vpmSel)
        vpmSel.addEventListener('change', async () => {
          const d = st.data;
          try {
            await deps.apiRequest('/api/petty-cash/settings', {
              method: 'PUT',
              body: JSON.stringify({
                floatAmount: d.settings.floatAmount,
                lowCashAlert: d.settings.lowCashAlert,
                largeExpenseLimit: d.settings.largeExpenseLimit,
                custodianProfileId: d.settings.custodianProfileId,
                vouchersPerMonth: Number(vpmSel.value),
                categories: d.categories.map((c) => ({
                  id: c.id,
                  name: c.name,
                  acHead: c.acHead,
                  active: c.active,
                })),
              }),
            });
            await render(root);
          } catch (error) {
            say(
              root.querySelector('[data-pcc-closemsg]') || note,
              error.message || 'Could not save.',
              true,
            );
          }
        });
      const xlsxBtn = root.querySelector('[data-pcc-xlsx]');
      if (xlsxBtn)
        xlsxBtn.addEventListener('click', async () => {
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

    async function stepCall(body, at) {
      const msg =
        at || st.root.querySelector('[data-pcc-turnmsg], [data-pcc-closemsg]');
      try {
        st.data = await deps.apiRequest('/api/petty-cash/vouchers/' + st.month, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        st.preparing = false;
        st.voucherId = st.data.voucher ? st.data.voucher.id : '';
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
      const msgBeside = (b) =>
        b.closest('.pc-panel')?.querySelector('[data-pcc-turnmsg], [data-pcc-closemsg]');
      const sendBack = root.querySelector('[data-pcc-sendback]');
      if (sendBack)
        sendBack.addEventListener('click', () => {
          const box = root.querySelector('[data-pcc-sendbox]');
          box.hidden = false;
          box.querySelector('input').focus();
        });
      root.querySelectorAll('[data-pcc-step]').forEach((b) =>
        b.addEventListener('click', async () => {
          const action = b.dataset.pccStep;
          if (action === 'submit' && counted) await saveCountQuiet(counted, noteIn);
          if (action === 'reopen') {
            const reason = root.querySelector('[data-pcc-reopen-reason]').value;
            return stepCall({ action, reason, voucherId: b.dataset.pccVid }, msgBeside(b));
          }
          const extra = {};
          if (action === 'release' || action === 'change_release') {
            const form = root.querySelector('[data-rel-form]');
            if (form) {
              const read = (part) => {
                const el = form.querySelector('[data-rel="' + part + '"]');
                return el ? Number(el.value.replace(/,/g, '')) || 0 : null;
              };
              extra.releaseFloat = read('float');
              extra.releaseOwn = read('own');
              extra.releaseNote = form.querySelector('[data-rel="note"]').value;
            }
          }
          return stepCall({ action, voucherId: b.dataset.pccVid, ...extra }, msgBeside(b));
        }),
      );
      const relForm = root.querySelector('[data-rel-form]');
      if (relForm) {
        const change = relForm.dataset.relAction === 'change_release';
        const button = root.querySelector('[data-pcc-step="' + relForm.dataset.relAction + '"]');
        const why = relForm.querySelector('[data-rel-why]');
        const check = () => {
          let due = 0;
          let now = 0;
          let bad = false;
          relForm.querySelectorAll('[data-due]').forEach((el) => {
            const value = Number(el.value.replace(/,/g, ''));
            if (!(value >= 0) || el.value.trim() === '' || value > Number(el.dataset.due) + 0.004)
              bad = true;
            due += Number(el.dataset.due);
            now += value || 0;
          });
          if (!(now > 0)) bad = true;
          const held = Math.round((due - now) * 100) / 100;
          const less = !bad && held > 0.004;
          why.hidden = !less;
          const info = relForm.querySelector('[data-rel-info]');
          info.className = 'pc-info' + (bad || less ? ' warn' : '');
          info.innerHTML = bad
            ? 'Enter an amount above 0 and not more than the amount due.'
            : less
              ? '<b>' +
                money(held) +
                ' is held back</b> and added to a later voucher automatically. The custodian is told he will receive ' +
                money(now) +
                '.'
              : 'Full amount. Nothing is carried to a later voucher.';
          if (button) {
            button.disabled =
              bad || (less && why.querySelector('input').value.trim().length < 3);
            if (!change) button.textContent = 'Release AED ' + (bad ? '-' : money(now));
          }
        };
        relForm.addEventListener('input', check);
        check();
        const open = root.querySelector('[data-rel-open]');
        if (open)
          open.addEventListener('click', () => {
            root.querySelector('[data-rel-box]').hidden = false;
            button.hidden = false;
            open.hidden = true;
          });
      }
      const scan = root.querySelector('[data-pcc-scan]');
      if (scan)
        scan.addEventListener('change', async () => {
          if (!scan.files[0]) return;
          const fd = new FormData();
          fd.append('file', scan.files[0]);
          try {
            st.data = await deps.upload(
              '/api/petty-cash/vouchers/' +
                st.month +
                '/scan?voucher=' +
                (scan.dataset.pccVid || ''),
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

    // ------------------------------------------------------------------ confirm cash received
    function openReceive(v) {
      const d = st.data;
      const mount = host();
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
      const payee = v.payees.filter(Boolean);
      const ownLabel = payee.length === 1 ? 'Paid to ' + esc(payee[0]) : 'Paid to staff';
      const num = (value) => Number(String(value).replace(/,/g, '')) || 0;
      const released = v.released || v.expected;
      const held = v.held ? v.held.total : 0;
      const shortRelease =
        '<div class="pc-rec-r"><span>Voucher amount</span><b>' +
        money(v.expected.total) +
        '</b></div>' +
        carriedOf(v)
          .map(
            (c) =>
              '<div class="pc-rec-r prev"><span>Includes: ' +
              carryTitle(c, c.float + c.own).toLowerCase() +
              '<small>' +
              carryStory(c, c.float + c.own) +
              '</small></span><b>' +
              money(c.float + c.own) +
              '</b></div>',
          )
          .join('') +
        '<div class="pc-rec-r prev"><span>Held back by Accounts, comes with a later voucher<small>Reason: ' +
        esc(v.releaseNote || '') +
        '</small></span><b>- ' +
        money(held) +
        '</b></div><div class="pc-rec-r tot"><b>Released to you</b><b>' +
        money(released.total) +
        '</b></div></div>';
      mount.innerHTML =
        '<div class="pc-backdrop" data-pcc-close></div><div class="pc-modal" role="dialog" aria-modal="true" aria-labelledby="pcRecTitle">' +
        '<div class="pc-mh"><div><h4 id="pcRecTitle">Confirm cash received</h4><p class="pc-sub">' +
        esc(monthName()) +
        ' voucher ' +
        v.seq +
        ' of ' +
        d.voucherLimit +
        ' &middot; released by Accounts, ' +
        stamp(v.releasedAt) +
        '</p></div><button type="button" class="pc-btn pc-btn-mini" data-pcc-close aria-label="Close">&times;</button></div>' +
        '<div class="pc-rec"><div class="pc-rec-h">What Accounts released</div>' +
        (held > 0 ? shortRelease : '<div class="pc-rec-r"><span>Top up the float</span><b>' +
        money(v.expected.float) +
        '</b></div>' +
        carryLines(v, 'float') +
        '<div class="pc-rec-r"><span>' +
        (payee.length
          ? 'Reimburse ' + esc(payee.join(' and ')) + ' (paid from own money)'
          : 'Reimburse staff') +
        '</span><b>' +
        money(v.expected.own) +
        '</b></div>' +
        carryLines(v, 'own') +
        '<div class="pc-rec-r tot"><b>Total released' +
        (carriedOf(v).length
          ? '<small>' +
            money(v.expected.total - carryTotalOf(carriedOf(v))) +
            ' this voucher' +
            carriedOf(v)
              .map((c) => {
                const amount = c.float + c.own;
                return (
                  (amount < 0 ? ' less ' : ' + ') + money(Math.abs(amount)) + ' from ' + carryName(c)
                );
              })
              .join('') +
            '</small>'
          : '') +
        '</b><b>' +
        money(v.expected.total) +
        '</b></div></div>') +
        '<div class="pc-lbl pc-pad">What you counted</div><div class="pc-fields pc-fields-3">' +
        '<label class="pc-f"><span class="pc-lbl">Date received</span><input class="pc-in" type="date" data-r="on" value="' +
        today +
        '"></label>' +
        '<label class="pc-f"><span class="pc-lbl">Float top-up received</span><input class="pc-in" inputmode="decimal" data-r="float" value="' +
        released.float.toFixed(2) +
        '"></label>' +
        '<label class="pc-f"><span class="pc-lbl">' +
        ownLabel +
        '</span><input class="pc-in" inputmode="decimal" data-r="own" value="' +
        released.own.toFixed(2) +
        '"></label></div>' +
        '<div class="pc-flex pc-pad"><span>Total received <b data-r-total></b></span><span data-r-diff></span></div>' +
        '<label class="pc-f"><span class="pc-lbl" data-r-notelbl>Note (optional)</span><textarea class="pc-in" rows="2" style="min-height:3.2rem;height:3.2rem" maxlength="500" data-r="note"></textarea></label>' +
        '<div class="pc-info" data-r-info></div><p class="pc-msg" data-r-msg hidden></p>' +
        '<div class="pc-actions"><span class="pc-grow"></span><button type="button" class="pc-btn" data-pcc-close>Cancel</button>' +
        '<button type="button" class="pc-btn pc-btn-primary" data-r-save>Confirm received</button></div></div>';
      const q = (sel) => mount.querySelector(sel);
      const field = (k) => q('[data-r="' + k + '"]');
      mount
        .querySelectorAll('[data-pcc-close]')
        .forEach((b) => b.addEventListener('click', closeModal));
      const refresh = () => {
        const f = num(field('float').value);
        const o = num(field('own').value);
        const total = Math.round((f + o) * 100) / 100;
        const diff = Math.round((total - released.total) * 100) / 100;
        const differ =
          Math.abs(diff) > 0.004 ||
          Math.abs(f - released.float) > 0.004 ||
          Math.abs(o - released.own) > 0.004;
        q('[data-r-total]').textContent = money(total);
        q('[data-r-diff]').innerHTML = chip('Difference ' + money(diff), differ ? 'red' : 'green');
        q('[data-r-notelbl]').textContent = differ
          ? 'Note (required when the amounts differ)'
          : 'Note (optional)';
        const after = Math.round((d.balances.cashInHand + f) * 100) / 100;
        const info = q('[data-r-info]');
        info.className = 'pc-info' + (differ ? ' warn' : '');
        info.innerHTML = differ
          ? 'After you confirm, <b>Cash in hand becomes ' +
            money(after) +
            '</b> (what you really received). Accounts and Admin see the difference on the voucher.'
          : 'After you confirm, <b>Cash in hand becomes ' +
            money(after) +
            '</b> and the voucher is closed as Received.' +
            (held > 0 ? ' The ' + money(held) + ' held back comes with a later voucher.' : '');
      };
      mount.querySelectorAll('[data-r]').forEach((el) => el.addEventListener('input', refresh));
      refresh();
      q('[data-r-save]').addEventListener('click', async () => {
        try {
          st.data = await deps.apiRequest('/api/petty-cash/vouchers/' + st.month, {
            method: 'POST',
            body: JSON.stringify({
              action: 'receive',
              voucherId: v.id,
              receivedOn: field('on').value,
              receivedFloat: num(field('float').value),
              receivedOwn: num(field('own').value),
              cashNote: field('note').value,
            }),
          });
          st.voucherId = v.id;
          closeModal();
          draw();
        } catch (error) {
          say(q('[data-r-msg]'), error.message || 'Could not save.', true);
        }
      });
    }

    // ------------------------------------------------------------------ add / change expense (3 steps)
    function openExpense(expense, snap) {
      const dd = st.data;
      const editable = dd.can.write && !(expense && expense.locked);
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
        files: [],
        removed: [],
        busy: false,
      };
      const saved = expense ? expense.files : [];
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
        '<div class="pc-drop" data-drop><div class="pc-drop-name" data-file-name></div><div class="pc-sub" data-file-sub></div><div class="pc-files" data-files></div>' +
        (editable
          ? '<label class="pc-btn pc-filebtn"><span data-file-btn></span><input type="file" data-x-file accept="image/*,application/pdf" multiple hidden></label>'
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
        '</button></div><p class="pc-msg pc-msg-error" data-float-warn hidden></p></div></div></div>';
      const modal = mount.querySelector('.pc-modal');
      mount
        .querySelectorAll('[data-pcc-close]')
        .forEach((el) => el.addEventListener('click', closeModal));
      const err = modal.querySelector('[data-pcc-err]');
      const saveBtn = modal.querySelector('[data-pcc-save]');
      const q = (sel) => modal.querySelector(sel);
      const limit = dd.settings.largeExpenseLimit;
      const size = (bytes) => (bytes ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : '');
      const attached = () => [
        ...saved.filter((f) => !x.removed.includes(f.id)),
        ...x.files.map((file, index) => ({ fileName: file.name, size: file.size, index })),
      ];
      function drawFiles() {
        const list = attached();
        q('[data-file-name]').textContent = list.length
          ? list.length + (list.length === 1 ? ' file attached' : ' files attached')
          : 'No file yet';
        q('[data-file-sub]').textContent = list.length
          ? 'At least one is required, up to ' + MAX_FILES
          : 'Choose the bill or take a photo';
        q('[data-files]').innerHTML = list
          .map(
            (f) =>
              '<div class="pc-file"><span>' +
              (f.url
                ? '<a class="pc-link" target="_blank" rel="noopener" href="' +
                  esc(f.url) +
                  '">' +
                  esc(f.fileName) +
                  '</a>'
                : esc(f.fileName) + ' <span class="pc-sub">' + size(f.size) + '</span>') +
              '</span>' +
              (editable
                ? '<button type="button" class="pc-file-x" aria-label="Remove ' +
                  esc(f.fileName) +
                  '" ' +
                  (f.id ? 'data-drop-saved="' + f.id : 'data-drop-new="' + f.index) +
                  '">&times;</button>'
                : '') +
              '</div>',
          )
          .join('');
        const btn = q('[data-file-btn]');
        if (btn) {
          btn.textContent = list.length ? '+ Add more files' : 'Choose file';
          btn.parentElement.hidden = list.length >= MAX_FILES;
        }
        modal.querySelectorAll('[data-drop-saved]').forEach((b) =>
          b.addEventListener('click', () => {
            x.removed.push(b.dataset.dropSaved);
            drawFiles();
            status();
          }),
        );
        modal.querySelectorAll('[data-drop-new]').forEach((b) =>
          b.addEventListener('click', () => {
            x.files.splice(Number(b.dataset.dropNew), 1);
            drawFiles();
            status();
          }),
        );
      }
      function status() {
        const total = Number(String(x.totalAmount).replace(/,/g, ''));
        const trnOk = x.supplierTrn === '' || /^\d{15}$/.test(x.supplierTrn);
        const s1 = attached().length > 0;
        const s2 = Boolean(
          x.categoryId &&
          x.description.trim() &&
          x.supplier.trim() &&
          total > 0 &&
          trnOk &&
          x.spentOn,
        );
        const needNote = total > limit;
        const short =
          editable &&
          x.paidFrom === 'float' &&
          total > 0 &&
          total >
            dd.balances.cashInHand +
              (expense && expense.paidFrom === 'float' ? expense.totalAmount : 0) +
              0.004;
        const s3 =
          !short &&
          (x.paidFrom === 'float' || x.paidByName.trim()) &&
          (!needNote || x.largeNote.trim());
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
          const box = q('[data-step="' + (i + 1) + '"]');
          box.classList.toggle('pc-step-done', done);
          box.classList.toggle('pc-step-active', !done && active);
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
        const inHand = after + (total > 0 ? total : 0);
        const over = short;
        const floatLine = q('[data-float-after]');
        floatLine.textContent = over
          ? 'Not enough cash: only AED ' + money(Math.max(0, inHand)) + ' in hand'
          : 'Cash in hand after this: ' + money(after);
        floatLine.classList.toggle('pc-neg', over);
        const warn = q('[data-float-warn]');
        warn.hidden = !over;
        warn.textContent = over
          ? 'This expense is AED ' +
            money(total - Math.max(0, inHand)) +
            ' more than the cash in the float, so it cannot be saved as Float. Choose Own money, or wait for the float top-up.'
          : '';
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
          const room = MAX_FILES - attached().length;
          const picked = [...fileIn.files];
          x.files.push(...picked.slice(0, room));
          fileIn.value = '';
          say(err, picked.length > room ? 'Up to ' + MAX_FILES + ' files per expense.' : '', true);
          drawFiles();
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
              removeFileIds: x.removed,
            }),
          );
          x.files.forEach((file) => fd.append('file', file));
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
      drawFiles();
      status();
      attachLayout();

      function attachLayout() {
        layoutCtl?.destroy();
        if (!editable) return; // a locked expense is only read: keep the plain pop-up
        const steps = [...modal.querySelectorAll('.pc-step')];
        // Names and values for the review step and the "still missing" box.
        modal.querySelectorAll('.pc-f [data-x]').forEach((el) => {
          el.dataset.wfLabel = el.closest('.pc-f').querySelector('.pc-lbl').textContent.trim();
        });
        const total = () => Number(String(x.totalAmount).replace(/,/g, ''));
        const rule = (label, test) => ({ label, test });
        layoutCtl = deps.formLayout({
          host: q('.pc-steps'),
          heading: expense ? 'Expense' : 'Add expense',
          draftKey: '',
          draftButton: false,
          finalButtons: [], // Save is already held off by status() above
          summaryTitle: 'EXPENSE SUMMARY',
          summaryHtml: () =>
            '<div class="wf-sum-name">' +
            (esc(x.supplier) || '<span class="wf-sum-sub">Supplier not entered</span>') +
            '</div><div class="wf-sum-sub">' +
            esc(x.description) +
            '</div><div style="margin-top:6px">Total <b>AED ' +
            money(total() || 0) +
            '</b></div><div>Files <b>' +
            attached().length +
            '</b></div>',
          steps: [
            {
              key: 'receipt',
              title: 'Receipt',
              el: steps[0],
              rules: [rule('Receipt', () => attached().length > 0)],
              reviewRows: () => [
                { label: 'Files', value: attached().map((f) => f.fileName).join(', ') },
              ],
            },
            {
              key: 'bought',
              title: 'What you bought',
              el: steps[1],
              rules: [
                rule('Date', () => Boolean(x.spentOn)),
                rule('Category', () => Boolean(x.categoryId)),
                rule('Description', () => Boolean(x.description.trim())),
                rule('Supplier', () => Boolean(x.supplier.trim())),
                rule('Total on the bill', () => total() > 0),
                rule('TRN of 15 digits', () => x.supplierTrn === '' || /^\d{15}$/.test(x.supplierTrn)),
              ],
            },
            {
              key: 'paid',
              title: 'Who paid',
              el: steps[2],
              rules: [
                rule('Enough cash in the float', () => q('[data-float-warn]').hidden),
                rule('Who paid', () => x.paidFrom === 'float' || Boolean(x.paidByName.trim())),
                rule('Note for Management', () => total() <= limit || Boolean(x.largeNote.trim())),
              ],
              reviewRows: () => [
                {
                  label: 'Paid from',
                  value: x.paidFrom === 'float' ? 'Petty cash float' : 'Own money',
                },
              ],
            },
          ],
        });
        if (layoutCtl) {
          modal.classList.remove('pc-modal-3');
          modal.classList.add('pc-modal-wf');
          // Save and Cancel stay under the steps, so they are there on every step and on Review.
          [err, saveBtn, q('.pc-actions-end')].forEach((el) => el && modal.appendChild(el));
        }
      }
    }

    // ------------------------------------------------------------------ voucher print (portal print style)
    function printVoucher() {
      const d = st.data;
      const v = st.preparing && d.canPrepareNext ? null : d.voucher;
      const list = mineOf(v).slice().reverse();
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
      const total = Math.round(list.reduce((sum, e) => sum + e.totalAmount, 0) * 100) / 100;
      const inputVat = Math.round(list.reduce((sum, e) => sum + e.vatAmount, 0) * 100) / 100;
      const creator = (v && v.createdByName) || d.userName || '';
      // "Checked by", the name, then the role and when it was done on screen (#469)
      const sign = (label, role, who, when) =>
        '<div class="sign-box">' +
        label +
        '<br><span style="font-size:12px;font-weight:600">' +
        (who ? esc(who) : '&nbsp;') +
        '</span><br><span class="pc-p-small">' +
        role +
        '<br>' +
        (who ? 'on screen, ' + esc(stamp(when)) : 'signature / date') +
        '</span></div>';
      const per = ownByPerson(list);
      const sumOwn = list
        .filter((e) => e.paidFrom === 'own')
        .reduce((sum, e) => sum + e.totalAmount, 0);
      const topUp = list
        .filter((e) => e.paidFrom === 'float')
        .reduce((sum, e) => sum + e.totalAmount, 0);
      const body =
        '<style>.pc-p-small{font-size:10px;color:#666}.pc-p-img{page-break-before:always;page-break-inside:avoid;margin:0 0 10px;text-align:center}.pc-p-img img{max-width:100%;max-height:235mm;border:1px solid #ccc}.pc-p-th{width:32px}.pc-p-page{display:flex;flex-direction:column;min-height:262mm}.pc-p-foot{margin-top:auto;display:flex;justify-content:space-between;font-size:10px;color:#888}.pc-p-acc{display:grid;grid-template-columns:1fr 1fr 1fr 120px;gap:16px;align-items:end;margin-top:10px}.pc-p-acc span{border-bottom:1px solid #444;padding-bottom:3px;font-size:12px}.pc-p-stamp{border:1px dashed #888;height:62px;display:flex;align-items:center;justify-content:center;color:#888;font-size:11px}</style><div class="pc-p-page"><div>' +
        '<div class="doc-head quote-head"><img class="logo logo-big" src="' +
        deps.logo +
        '" alt="Jacky\'s Distribution LLC" /><div class="qh-service"><span>Jacky\'s Service Center</span></div><div class="qh-title">PETTY CASH VOUCHER</div><div class="qh-ref">Voucher No: <strong>' +
        esc(v ? v.voucherNo : 'PCV-' + d.month + '-' + (d.monthVouchers.length + 1) + ' (draft)') +
        '</strong></div></div>' +
        '<h2>Voucher details</h2><div class="grid"><div class="item"><span class="label">Paid to Mr./Ms.</span><span class="value">' +
        esc(d.settings.custodianName || '') +
        '</span></div><div class="item"><span class="label">Date</span><span class="value">' +
        esc(longDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) +
        '</span></div><div class="item"><span class="label">Dept.</span><span class="value">Jacky&#39;s Service Center</span></div><div class="item"><span class="label">Period</span><span class="value">' +
        esc(monthLabel(d.month)) +
        ' · Float AED ' +
        money(d.settings.floatAmount) +
        '</span></div></div>' +
        '<h2>Expense details</h2><table><thead><tr><th class="pc-p-th">#</th><th>Date</th><th>Details (supplier, invoice)</th><th>TRN</th><th>Paid from</th><th class="num">DHS</th><th class="num">FILS</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="7">No expenses</td></tr>') +
        '</tbody></table>' +
        '<table class="totals"><tr><td>Input VAT (entries with TRN)</td><td class="num">' +
        money(inputVat) +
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
        money(sumOwn) +
        '</td></tr>' +
        (carriedOf(v).length
          ? carriedOf(v)
              .map(
                (c) =>
                  '<tr style="background:#fff6e0"><td>' +
                  carryTitle(c, c.float + c.own) +
                  (c.voucherNo ? ' (' + esc(c.voucherNo) + ')' : '') +
                  ', added to this release' +
                  (c.byName ? ' by ' + esc(c.byName) : '') +
                  (c.at ? ' on ' + esc(longDate(new Date(c.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) : '') +
                  '</td><td class="num">' +
                  money(c.float + c.own) +
                  '</td></tr>',
              )
              .join('') +
            (v.held && v.held.total > 0
              ? ''
              : '<tr><td><strong>Total to be released (AED)</strong></td><td class="num"><strong>' +
                money(total + carryTotalOf(carriedOf(v))) +
                '</strong></td></tr>')
          : '') +
        (v && v.held && v.held.total > 0
          ? '<tr><td><strong>Total due (AED)</strong></td><td class="num"><strong>' +
            money(v.expected.total) +
            '</strong></td></tr><tr style="background:#fff6e0"><td>Held back by ' +
            esc(v.releasedByName || 'Accounts') +
            ', to come with a later voucher: ' +
            esc(v.releaseNote || '') +
            '</td><td class="num">- ' +
            money(v.held.total) +
            '</td></tr><tr><td><strong>Released (AED)</strong></td><td class="num"><strong>' +
            money(v.released.total) +
            '</strong></td></tr>'
          : '') +
        '<tr><td>Attachments (invoices and receipts, in entry order)</td><td class="num">' +
        list.reduce((s, e) => s + e.files.length, 0) +
        ' files</td></tr></tbody></table>' +
        '<div class="sign-row" style="grid-template-columns:repeat(5,1fr);gap:10px;margin-top:40px">' +
        '<div class="sign-box">Created by<br><span style="font-size:12px;font-weight:600">' +
        esc(creator) +
        '</span><br><span class="pc-p-small">signature / date</span></div>' +
        sign('Submitted by', 'Receiver', v && v.submittedByName, v && v.submittedAt) +
        sign('Checked by', 'Dept. Head', v && v.checkedByName, v && v.checkedAt) +
        sign('Verified by', 'Accounts', v && v.verifiedByName, v && v.verifiedAt) +
        sign('Approved by', 'Management', v && v.approvedByName, v && v.approvedAt) +
        '</div>' +
        '<h2 style="margin-top:26px">For accounts use only</h2><div class="pc-p-acc"><span>A/c. Head :</span><span>Dept. :</span><span>Amount :</span><div class="pc-p-stamp">(STAMP)</div></div></div>' +
        '<div class="pc-p-foot"><span>Printed ' +
        esc(longDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))) +
        '</span><span>' +
        (list.some((e) => e.files.length)
          ? 'Originals of the invoices and receipts go to Accounts with this voucher'
          : '') +
        '</span></div></div>';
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
        '<div class="pc"><div class="pc-panel pc-narrow"><h3>Petty cash settings</h3><p class="pc-sub">Admin &gt; Masters &gt; Petty cash. Only users given the Petty cash permissions see this and the Operations page.</p>' +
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
        '<label class="pc-f"><span class="pc-lbl">Vouchers per month ' +
        tip(
          'The most vouchers that can be prepared in one month. Entries not yet on a voucher stay open for the next one. Changing it never affects vouchers already submitted.',
        ) +
        '</span><input class="pc-in" data-set="vouchersPerMonth" type="number" min="1" max="10" step="1" value="' +
        s.vouchersPerMonth +
        '"><span class="pc-sub">Default 4. A limit only: you can prepare fewer. Allowed 1 to 10.</span></label>' +
        '<label class="pc-f"><span class="pc-lbl">Largest single expense (AED)</span><input class="pc-in" data-set="largeExpenseLimit" inputmode="decimal" value="' +
        money(s.largeExpenseLimit) +
        '"><span class="pc-sub">Above this needs a note for Management.</span></label></div>' +
        '<div class="pc-lbl pc-pad">Categories and A/c. Head</div><table class="pc-table"><thead><tr><th>Category</th><th>A/c. Head (from Accounts)</th><th></th></tr></thead><tbody data-cats>' +
        catRows() +
        '</tbody></table>' +
        '<p class="pc-sub pc-pad">Permissions in Roles and Permissions: see petty cash, add expenses (custodian), check (Service Head), approve, manage settings.</p><div class="pc-actions"><button type="button" class="pc-btn" data-cat-add>+ Add category</button><span class="pc-grow"></span><button type="button" class="pc-btn pc-btn-primary" data-set-save>Save settings</button></div><p class="pc-msg" data-set-msg hidden></p></div></div>';
      const msg = root.querySelector('[data-set-msg]');
      const checks = [
        ['floatAmount', (n) => n > 0, 'Float must be more than zero.'],
        ['lowCashAlert', (n) => n >= 0, 'This cannot be negative.'],
        ['largeExpenseLimit', (n) => n >= 0, 'This cannot be negative.'],
        [
          'vouchersPerMonth',
          (n) => Number.isInteger(n) && n >= 1 && n <= 10,
          'Choose a number from 1 to 10.',
        ],
      ];
      const validate = () => {
        let good = true;
        checks.forEach(([key, ok, text]) => {
          const box = root.querySelector('[data-set="' + key + '"]');
          const raw = box.value.replace(/,/g, '').trim();
          const valid = raw !== '' && ok(Number(raw));
          let note = box.parentElement.querySelector('[data-set-err]');
          if (!note) {
            note = document.createElement('span');
            note.className = 'pc-msg pc-msg-error';
            note.dataset.setErr = '';
            box.after(note);
          }
          note.textContent = valid ? '' : text;
          note.hidden = valid;
          box.style.borderColor = valid ? '' : '#d92d20';
          good = good && valid;
        });
        root.querySelector('[data-set-save]').disabled = !good;
      };
      checks.forEach(([key]) =>
        root.querySelector('[data-set="' + key + '"]').addEventListener('input', validate),
      );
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
              vouchersPerMonth: Number(get('vouchersPerMonth')),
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
