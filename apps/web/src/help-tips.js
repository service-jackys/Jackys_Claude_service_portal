/* Plain-language help on the Operations pages (Fleet, Petty cash, Leave planner, Tasks).
   Headings and form fields get an (i) that opens on hover, focus or tap; tabs, buttons and
   column headings show the same bubble on hover. It looks like every other tooltip in the portal
   (styles in index.html). All the wording lives here. The pages are
   redrawn often, so new content is picked up as it appears. */
(() => {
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
        Vehicles: 'One row per vehicle. Click the plate number to open that vehicle.',
        'Cost per vehicle': 'What each vehicle has cost this year: service invoices plus fines.',
        'Do next':
          'The jobs waiting now, taken from service dates, expiry dates and weekly checks. Click a line to open the vehicle.',
        Maintenance:
          'Worked out from the services you enter. Each item is due by km or by date, whichever comes first.',
        'Service history':
          'Every garage visit entered for this vehicle. The newest one sets when each item is next due.',
        'Weekly checks': 'What the driver or office reported each week.',
        Documents: 'Registration, insurance and inspection dates, with the photos or files.',
        Drivers:
          'Add each driver once. Set the main driver on the vehicle page. Use this page for licence dates and for cover when someone else drives.',
        'Driver list':
          'Click a name to change the details or link the login used for the weekly check.',
        'Change driver for a period':
          'Use when someone else drives for a day or a month. The vehicle goes back to the main driver after the end date.',
        'Driver changes': 'Past and current cover, so a fine can be traced to the right person.',
        Fines:
          'Enter each fine from the message HR sends. The portal shows who was driving that day.',
        'Add fine':
          'Choose the vehicle and date first; the driver on that date is filled in for you.',
        'Fine list':
          'Open means not yet confirmed. Confirm driver records who it was. Mark paid closes it.',
        'Weekly check':
          'Enter the km and the condition of the vehicle once a week. Anything not good appears in Do next for the office.',
        'Add vehicle': 'Only the plate number is required. The other details can be added later.',
        'Edit vehicle':
          'Change the vehicle details and the registration, insurance and inspection dates.',
        'Add service':
          'Record a garage visit. Tick what was done so the next due date is worked out.',
        'Edit service': 'Correct a garage visit. Ticked items set the next due date.',
        'Upload document': 'Attach a photo or PDF, such as the Mulkiya, insurance or an invoice.',
        'Add driver':
          'Name is required. The login is only needed if the driver will fill the weekly check himself.',
        'Edit driver': 'Change the driver details or the linked login.',
      },
      labels: {
        'Service overdue / due soon':
          'Number of vehicles past a service, then number due within 500 km or 14 days.',
        'Documents expiring in 60 days':
          'Registration and insurance dates that need renewing soon.',
        'Open fines': 'Fines not yet confirmed or paid.',
        'Service cost this year': 'Total of the service invoices entered for this year.',
        'Plate number (required)': 'As on the number plate, for example J 21025.',
        'Make and model': 'Maker and model, for example Mitsubishi Canter.',
        'Body type': 'For example Pickup 3 tonne or Single cab.',
        'Model year': 'Year of manufacture, as on the Mulkiya.',
        'Main driver': 'Who normally drives it. Add the person on the Drivers page first.',
        'Current km': 'Odometer reading today. Weekly checks keep it up to date.',
        'Registration expires': 'Expiry date on the Mulkiya. A reminder starts 60 days before.',
        'Insurance expires': 'End date of the insurance policy. A reminder starts 60 days before.',
        'Last inspection': 'Date of the last vehicle inspection test.',
        'Inspection result': 'Whether that test was passed or failed.',
        Notes: 'Anything else worth remembering about this vehicle.',
        'Vehicle is in use':
          'Untick for a sold or parked vehicle. It stays on record but stops giving reminders.',
        'Date and time': 'When the violation happened, as written in the fine message.',
        'Black points': 'Points on the licence for this fine. Enter 0 if none.',
        'Temporary driver': 'The person covering for the main driver.',
        'Odometer (km)': 'The reading on the dashboard now. It cannot be lower than the last one.',
        'Oil and coolant level': 'Check with the engine off.',
        'Fault or comment': 'Anything unusual: a noise, a warning light, damage.',
        'Portal login (for the weekly check)':
          'The login this driver uses on his phone. Create it first in Team logins with the role Fleet driver.',
      },
      columns: {
        'Main driver': 'Who normally drives it',
        'Current km': 'Latest odometer reading entered',
        'Next service': 'The item that is due first',
        Registration: 'Mulkiya expiry date',
        Insurance: 'Insurance end date',
        Status: 'Most urgent thing about this row',
        Interval: 'How often it should be done',
        'Last done': 'Taken from the service history',
        'Next due': 'By km or date, whichever comes first',
        Points: 'Black points on the licence',
        'Recorded by': 'Portal user who entered it',
      },
      buttons: {
        'Export to Excel': 'Download vehicles, service history, fines, drivers and weekly checks',
        'Add vehicle': 'Add a new company vehicle',
        'Edit vehicle': 'Change details and expiry dates',
        'Add service': 'Record a garage visit',
        'Upload document': 'Attach a photo or PDF',
        'Add driver': 'Add a person to the driver list',
        'Add fine': 'Enter a new fine',
        'Save change': 'Record who drives for these dates',
        'Confirm driver': 'Record who was driving when the fine happened',
        'Mark paid': 'Close this fine as paid',
        'Attach HR message': 'Add the screenshot or file of the fine message',
        'Add photo': 'Take or choose a photo of a fault',
        'Submit check': 'Send this week’s check to the office',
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
        'Petty cash settings': 'The float amount, who holds the cash, and the expense categories.',
        'Add expense': 'Enter one bill: amount, what it was for, and who paid.',
        'Edit expense': 'Correct an entry that is not yet on a submitted voucher.',
        'Confirm cash received':
          'Record the money actually received from Accounts, so the cash balance stays right.',
      },
      labels: {
        Category: 'The type of expense. It decides the accounts head.',
        'Float amount (AED)': 'The fixed cash amount the office keeps.',
        'Low cash alert below (AED)': 'A warning shows when cash in hand falls below this.',
        'Custodian (enters expenses)': 'The person who holds the cash.',
        'Largest single expense (AED)': 'A bigger bill needs a note for Management.',
        'Date received': 'The day the money reached you.',
        'Float top-up received': 'Money received to refill the cash box.',
        Date: 'The date on the bill.',
        Description: 'What was bought.',
        Supplier: 'The shop or company on the bill.',
        'Supplier TRN (if on the bill)': 'The 15-digit tax number. Without it no VAT is claimed.',
        'Invoice no.': 'The bill number.',
        'Total on the bill (AED)': 'The full amount paid, including VAT.',
        'Who paid (name)': 'The person to be paid back.',
        'Job card (optional)': 'The job this was bought for, if any.',
      },
      columns: {
        TRN: 'Supplier tax registration number on the bill',
        VAT: 'VAT shown on the bill',
        'Paid from': 'Office cash, or a person’s own money to be paid back',
        'A/c. Head (from Accounts)': 'Accounts code for this category',
      },
      buttons: {
        Cards: 'Simple view with cash in hand and recent entries',
        Table: 'Every entry of the month in one list',
        'Month close': 'Count the cash and prepare the voucher',
        'Month voucher': 'Go to Month close',
        'Download .xlsx': 'Download this month as an Excel file',
        '+ Add expense': 'Record a new bill',
        'Check voucher': 'Service Head checks the voucher',
        'Verify voucher (Accounts)': 'Accounts verifies the voucher',
        'Approve voucher': 'Final approval',
        'Release funds (Accounts)': 'Accounts records that the money is released',
        'Print voucher': 'Print for signature',
        'Upload signed scan': 'Attach the signed paper voucher',
      },
    },
    {
      scope: '.lv, .lv-modal',
      headings: {
        'Annual leave planner':
          'Who is on leave across the year. Click an empty space to add leave; click a bar to change it. Planned is not yet approved, Approved is agreed, Taken is already over.',
        'Service staff': 'The people shown on the leave planner.',
        'Role limits': 'How many people of one team role may be away at the same time.',
      },
      labels: {
        Staff: 'Who is taking the leave.',
        From: 'First day of leave.',
        To: 'Last day of leave. Calendar days are counted.',
        'Note (optional)': 'A short reason or reminder.',
        'Team role': 'Used to check the limit for that role.',
        'Leave days a year': 'Yearly leave entitlement.',
        'Portal login (optional)': 'Lets the person see and add their own leave.',
        'Technician record (optional)': 'Links this person to the technician used on job cards.',
      },
      columns: {
        'Leave days': 'Yearly leave entitlement',
        Entitled: 'Leave days allowed in the year',
        Planned: 'Days already planned or approved',
        Left: 'Days still to plan',
        'Team role': 'Used for the role limit',
        'Portal login': 'Login this person uses',
      },
      buttons: {
        'Download .xlsx': 'Download the year’s leave as an Excel file',
        '+ Add staff': 'Add a person to the planner',
        'Approve past the limit':
          'Approve even though too many of this role are away. A reason is saved.',
        'Cancel this leave': 'Remove this leave from the plan',
      },
    },
    {
      scope: '.tk, .tk-modal, .tkl, [data-calc-root="tasks"]',
      headings: {
        Tasks:
          'Your own work list. List, Board and Timeline show the same tasks in different ways. Send ROI emails the weekly report.',
        'My tasks': 'Your open tasks. Change status or progress here.',
        'Send weekly ROI':
          'Choose what goes in the weekly report, check the preview, then copy it or open it in Outlook.',
        'Add a task from a record':
          'Create a follow-up linked to a quotation, inspection or job card.',
        'Import from your weekly tracker': 'Bring tasks in from your Excel tracker.',
        'Task completed': 'Add the closing remark that will appear in the ROI.',
      },
      labels: {
        Title: 'What needs to be done, in one line.',
        Status: 'Where the task stands.',
        Priority: 'How urgent it is.',
        'Start date': 'When the work starts.',
        'End date': 'The date it should be finished.',
        'Remarks / next action': 'Shown in the ROI email.',
        'Private notes': 'Only kept here. Not emailed.',
        'Open tasks': 'Tasks not yet completed.',
        'Done this week': 'Tasks completed this week.',
        'Due this week': 'Open tasks due by the end of this week.',
        Overdue: 'Open tasks past their end date.',
        'Issues / ideas': 'Open items logged as an issue or idea.',
      },
      columns: {},
      buttons: {
        List: 'Tasks as a table, grouped by status',
        Board: 'Tasks as cards you drag between columns',
        Timeline: 'Tasks as bars across the dates',
        Days: 'Show the timeline by day',
        Weeks: 'Show the timeline by week',
        'Send ROI': 'Prepare the weekly report email',
        Import: 'Bring tasks in from your Excel tracker',
        'Add from a record': 'Follow up a quotation, inspection or job card',
        'New task': 'Add a task',
        'Flow look': 'Switch the dark glass look on or off',
      },
    },
  ];

  // Sidebar items, by id or by sub-page.
  const MENU = {
    '#pettyCashNav': 'Office petty cash: expenses, receipts and vouchers',
    '#leaveNav': 'Who is on leave and when',
    '#tasksNav': 'Your task list and weekly ROI report',
    '#fleetNav': 'Company vehicles: service, documents, drivers and fines',
    '#fleetSubnav [data-fl-page="overview"]': 'What needs action across all vehicles',
    '#fleetSubnav [data-fl-page="vehicles"]':
      'List of vehicles; open one to add services and documents',
    '#fleetSubnav [data-fl-page="drivers"]':
      'Driver list, licence dates and temporary driver changes',
    '#fleetSubnav [data-fl-page="fines"]': 'Traffic fines and who was driving',
    '#fleetSubnav [data-fl-page="check"]': 'Weekly km and condition form, made for a phone',
  };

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
    for (const [selector, help] of Object.entries(MENU)) {
      const el = document.querySelector(selector);
      if (el && !el.dataset.help) el.dataset.help = help;
    }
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
        for (const cell of root.querySelectorAll('th, .lv-hcell')) {
          const help = find(page.columns, clean(cell.textContent));
          if (help && !cell.title && !cell.dataset.help) cell.dataset.help = help;
        }
        for (const button of root.querySelectorAll('button, label.button, label.pc-btn')) {
          if (button.title || button.dataset.help) continue;
          const help = find(page.buttons, clean(button.textContent));
          if (help) button.dataset.help = help;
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
  function show(target) {
    hide();
    bubble = document.createElement('div');
    bubble.className = 'tooltip-bubble help-pop';
    bubble.id = 'helpPop';
    bubble.setAttribute('role', 'tooltip');
    bubble.textContent = target.dataset.help;
    document.body.append(bubble);
    target.setAttribute('aria-describedby', 'helpPop');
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
  // The (i), and any tab, button, menu item or column heading with help.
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
