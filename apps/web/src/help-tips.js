/* Plain-language help on the Operations pages (Fleet, Petty cash, Leave planner, Tasks).
   A few headings and form fields get an (i) that opens on hover, focus or tap. It looks like every other tooltip in the portal
   (styles in index.html). All the wording lives here. The pages are
   redrawn often, so new content is picked up as it appears. */
(() => {
  // Only where someone could be unsure. Obvious fields, buttons, tabs, menu items and column
  // headings get none, as on the quotation form.
  const PAGES = [
    {
      scope: '.fl, .fl-modal, #fleetWorkspace',
      pageHeading: [
        [
          '.fl [data-fl-back]',
          'Everything about one vehicle: what maintenance is due, past services, weekly checks and documents. Use Add service after each garage visit.',
        ],
      ],
      headings: {
        'Fleet overview':
          'The whole fleet at a glance. Overview shows what needs action. Vehicles is the list of vehicles. Drivers records who drives what. Fines records traffic fines. Weekly check is the short form a driver fills on the phone.',
        Maintenance:
          'Worked out from the services you enter. Each item is due by km or by date, whichever comes first.',
        'Change driver for a period':
          'Use when someone else drives for a day or a month. The vehicle goes back to the main driver after the end date.',
        'Add service':
          'Record a garage visit. Tick what was done so the next due date is worked out.',
      },
      labels: {
        'Service overdue / due soon':
          'Number of vehicles past a service, then number due within 500 km or 14 days.',
        'Body type': 'For example Pickup 3 tonne or Single cab.',
        'Main driver': 'Who normally drives it. Add the person on the Drivers page first.',
        'Vehicle is in use':
          'Untick for a sold or parked vehicle. It stays on record but stops giving reminders.',
        'Portal login (for the weekly check)':
          'The login this driver uses on his phone. Create it first in Team logins with the role Fleet driver.',
      },
    },
    {
      scope: '.pc, .pc-modal',
      pageHeading: [
        [
          '.pc-head',
          'Small office cash. Record each expense with its receipt, then send a voucher for checking and approval. Cards is the simple view, Table lists every entry, Month close prepares the voucher.',
        ],
      ],
      headings: {
        'Confirm cash received':
          'Record the money actually received from Accounts, so the cash balance stays right.',
      },
      labels: {
        'Largest single expense (AED)': 'A bigger bill needs a note for Management.',
        'Supplier TRN (if on the bill)': 'The 15-digit tax number. Without it no VAT is claimed.',
        'Who paid (name)': 'The person to be paid back.',
      },
    },
    {
      scope: '.lv, .lv-modal',
      headings: {
        'Annual leave planner':
          'Who is on leave across the year. Click an empty space to add leave; click a bar to change it. Planned is not yet approved, Approved is agreed, Taken is already over.',
        'Role limits': 'How many people of one team role may be away at the same time.',
      },
      labels: {},
    },
    {
      scope: '.tk, .tk-modal, .tkl, [data-calc-root="tasks"]',
      headings: {
        Tasks:
          'Your own work list. List, Board and Timeline show the same tasks in different ways. Send ROI emails the weekly report.',
      },
      labels: {
        'Remarks / next action': 'Shown in the ROI email.',
        'Private notes': 'Only kept here. Not emailed.',
      },
    },
  ];

  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  // "Cost per vehicle, 2026" and "Remarks / next action shown in the ROI" match their start.
  const find = (words, text) => {
    if (!words || !text) return '';
    if (words[text]) return words[text];
    const key = Object.keys(words).find(
      (k) =>
        text.startsWith(`${k},`) ||
        text.startsWith(`${k}:`) ||
        (k.length > 12 && text.startsWith(k)),
    );
    return key ? words[key] : '';
  };
  const ownText = (el) =>
    clean(
      [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(' '),
    );

  const icon = (help) => {
    const i = document.createElement('span');
    i.className = 'help-i';
    i.tabIndex = 0;
    i.dataset.help = help;
    return i;
  };
  // An element that already explains itself is left alone.
  const explained = (el) =>
    el.querySelector('.help-i, .tooltip') || el.nextElementSibling?.matches('.tooltip');

  function addToLabel(label, help) {
    const inner = label.querySelector(':scope > .pc-lbl, :scope > .lv-lbl');
    if (inner) {
      if (!explained(inner)) inner.append(icon(help));
      return;
    }
    if (explained(label)) return;
    const text = [...label.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!text || !label.querySelector('input, select, textarea')) {
      label.append(icon(help));
      return;
    }
    if (label.querySelector('input[type="checkbox"]')) {
      label.append(icon(help));
      return;
    }
    // Keep the (i) on the same line as the words, above the field.
    const line = document.createElement('span');
    text.before(line);
    line.append(text, icon(help));
  }
  const labelText = (label) => {
    const inner = label.querySelector(
      ':scope > .pc-lbl, :scope > .lv-lbl, :scope > span:not(.help-i)',
    );
    return ownText(label) || (inner ? ownText(inner) : '');
  };

  function decorate() {
    for (const page of PAGES) {
      for (const root of document.querySelectorAll(page.scope)) {
        for (const [selector, help] of page.pageHeading || []) {
          const marker = document.querySelector(selector);
          if (!marker) continue;
          const box = marker.matches('[data-fl-back]') ? marker.closest('.fl') : marker;
          const title = box.querySelector('h3');
          if (title && !explained(title)) title.append(icon(help));
        }
        for (const title of root.querySelectorAll('h3, h4')) {
          const help = find(page.headings, ownText(title));
          if (help && !explained(title)) title.append(icon(help));
        }
        for (const label of root.querySelectorAll('label, .tk-field > label')) {
          const help = find(page.labels, labelText(label));
          if (help) addToLabel(label, help);
        }
        for (const box of root.querySelectorAll('.fl-kpi > .fl-mu:first-child')) {
          const help = find(page.labels, ownText(box));
          if (help && !explained(box)) {
            // The last word and the (i) stay together, so the (i) never sits alone on a line.
            const words = ownText(box).split(' ');
            const tail = document.createElement('span');
            tail.style.whiteSpace = 'nowrap';
            tail.append(words.pop(), icon(help));
            box.replaceChildren(words.length ? `${words.join(' ')} ` : '', tail);
          }
        }
        for (const box of root.querySelectorAll('.tk-kpi-label')) {
          const help = find(page.labels, ownText(box));
          if (help && !explained(box)) box.append(icon(help));
        }
      }
    }
  }

  // One floating bubble, so it is never cut off by a card, dialog or screen edge.
  let bubble = null;
  const hide = () => {
    bubble?.remove();
    bubble = null;
  };
  function show(target, source) {
    hide();
    bubble = document.createElement('div');
    bubble.className = 'tooltip-bubble help-pop';
    bubble.id = 'helpPop';
    bubble.setAttribute('role', 'tooltip');
    if (source) bubble.innerHTML = source.innerHTML;
    else bubble.textContent = target.dataset.help;
    // Inside an open dialog it must be part of the dialog, or it would sit behind it.
    (target.closest('dialog[open]') || document.body).append(bubble);
    if (!source) target.setAttribute('aria-describedby', 'helpPop');
    const at = target.getBoundingClientRect();
    const size = bubble.getBoundingClientRect();
    // Above the thing it explains, as elsewhere in the portal; below only when there is no room.
    const middle = at.left + at.width / 2;
    const left = Math.max(8, Math.min(middle - size.width / 2, window.innerWidth - size.width - 8));
    const under = at.top - size.height - 8 < 0;
    bubble.classList.toggle('help-under', under);
    bubble.style.left = `${left}px`;
    bubble.style.top = `${under ? at.bottom + 8 : at.top - size.height - 8}px`;
    bubble.style.setProperty('--arrow', `${middle - left}px`);
  }
  // #457: an (i) bubble that a box or the screen edge would cut off is shown floating instead.
  function cutOff(tip) {
    const bit = tip.querySelector('.tooltip-bubble');
    if (!bit) return false;
    const at = tip.getBoundingClientRect();
    const w = bit.offsetWidth;
    const h = bit.offsetHeight;
    const below = tip.classList.contains('tooltip-below') || getComputedStyle(bit).top === `${tip.offsetHeight + 8}px`;
    const left = tip.classList.contains('tooltip-below') ? at.left : at.left + at.width / 2 - w / 2;
    const top = below ? at.bottom + 8 : at.top - h - 8;
    const box = { left, top, right: left + w, bottom: top + h };
    const outside = (r) =>
      box.left < r.left - 1 || box.right > r.right + 1 || box.top < r.top - 1 || box.bottom > r.bottom + 1;
    if (outside({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })) return true;
    for (let el = tip.parentElement; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (`${style.overflowX}${style.overflowY}` !== 'visiblevisible' && outside(el.getBoundingClientRect()))
        return true;
    }
    return false;
  }
  let floated = null;
  const unfloat = () => {
    if (!floated) return;
    floated.classList.remove('tip-floating');
    floated = null;
    hide();
  };
  function float(event) {
    const tip = event.target.closest?.('.tooltip');
    if (!tip || tip === floated) return;
    unfloat();
    if (!cutOff(tip)) return;
    const source = tip.querySelector('.tooltip-bubble');
    show(tip, source);
    floated = tip;
    tip.classList.add('tip-floating');
  }
  for (const type of ['mouseover', 'focusin']) document.addEventListener(type, float);
  for (const type of ['mouseout', 'focusout'])
    document.addEventListener(type, (event) => {
      if (floated && !floated.contains(event.relatedTarget)) unfloat();
    });
  window.addEventListener('scroll', unfloat, true);

  const helpAt = (event) => event.target.closest?.('[data-help]');
  for (const type of ['mouseover', 'focusin'])
    document.addEventListener(type, (event) => helpAt(event) && show(helpAt(event)));
  for (const type of ['mouseout', 'focusout'])
    document.addEventListener(type, (event) => helpAt(event) && hide());
  // A tap shows the help without also pressing whatever the (i) sits inside.
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target.closest?.('.help-i');
      if (!target) return hide();
      event.preventDefault();
      event.stopPropagation();
      show(target);
    },
    true,
  );
  document.addEventListener('keydown', (event) => event.key === 'Escape' && hide());
  window.addEventListener('scroll', hide, true);

  let waiting = false;
  new MutationObserver(() => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      decorate();
    });
  }).observe(document.body, { childList: true, subtree: true });
  decorate();
})();
