/* One date box for the whole portal: always dd/mm/yyyy, whatever the computer's country setting.

   The browser's own <input type="date"> stays in the page, unseen, and still holds the value as
   yyyy-mm-dd, so every screen keeps reading and writing it as before. What the user sees and types
   into is a text box beside it. A red warning shows only while an entry is wrong, and saving is
   blocked until it is corrected.

   Also the portal's one way of writing a date: PortalDate.date() and PortalDate.dateTime(). */
(() => {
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
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const FIRST_YEAR = 2000;
  const LAST_YEAR = 2100;
  const pad = (n) => String(n).padStart(2, '0');

  /* ---- writing dates ------------------------------------------------------------------------ */

  // A stored date (2026-12-24) is taken as it is, with no time-zone shift. Anything with a time is
  // a moment, shown in Dubai time.
  const dubai = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  function parts(value) {
    if (value === null || value === undefined || value === '') return null;
    const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (plain) return { day: plain[3], month: plain[2], year: plain[1], hour: '00', minute: '00' };
    const moment = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(moment.getTime())) return null;
    return Object.fromEntries(dubai.formatToParts(moment).map((p) => [p.type, p.value]));
  }
  function date(value, empty = '—') {
    const p = parts(value);
    if (!p) return value ? String(value) : empty;
    return `${p.day}/${p.month}/${p.year}`;
  }
  function dateTime(value, empty = '—') {
    const p = parts(value);
    if (!p) return value ? String(value) : empty;
    return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
  }
  // For a Date object built from calendar numbers (not a moment in time).
  const local = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const withDay = (d) => `${DAYS[d.getDay()].slice(0, 3)} ${local(d)}`;
  // Stored dates left in running text (2026-12-24, or with a time) rewritten day first.
  const STORED = /(?<![\w/.=-])(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w-]|\.\d)/g;
  const tidy = (s) =>
    String(s)
      .replace(
        /(?<![\w/.=-])20\d\d-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)/g,
        (moment) => dateTime(moment),
      )
      .replace(STORED, '$3/$2/$1');
  window.PortalDate = { date, dateTime, local, withDay, tidy };

  /* ---- reading what was typed --------------------------------------------------------------- */

  const KINDS = {
    date: { groups: [2, 2, 4], seps: ['/', '/'], hint: 'dd/mm/yyyy' },
    month: { groups: [2, 4], seps: ['/'], hint: 'mm/yyyy' },
    'datetime-local': {
      groups: [2, 2, 4, 2, 2],
      seps: ['/', '/', ' ', ':'],
      hint: 'dd/mm/yyyy hh:mm',
    },
  };

  function mask(kind, text) {
    const { groups, seps } = KINDS[kind];
    const digits = text.replace(/\D/g, '');
    let out = '';
    let at = 0;
    for (let i = 0; i < groups.length && at < digits.length; i += 1) {
      out += digits.slice(at, at + groups[i]);
      at += groups[i];
      if (seps[i] && digits.length >= at) out += seps[i];
    }
    return out;
  }

  function fromIso(kind, iso) {
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2}))?/.exec(iso || '');
    if (!m) return '';
    if (kind === 'month') return `${m[2]}/${m[1]}`;
    if (!m[3]) return '';
    const day = `${m[3]}/${m[2]}/${m[1]}`;
    return kind === 'date' ? day : `${day} ${m[4] || '00'}:${m[5] || '00'}`;
  }

  // { iso, words } when right, { error } when wrong.
  function read(kind, text) {
    const full = `Enter the full ${kind === 'month' ? 'month' : 'date'}: ${KINDS[kind].hint}`;
    const pattern = {
      date: /^(\d{2})\/(\d{2})\/(\d{4})$/,
      month: /^(\d{2})\/(\d{4})$/,
      'datetime-local': /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/,
    }[kind];
    const m = pattern.exec(text);
    if (!m) return { error: full };
    const day = kind === 'month' ? 1 : Number(m[1]);
    const month = Number(kind === 'month' ? m[1] : m[2]);
    const year = Number(kind === 'month' ? m[2] : m[3]);
    if (year < FIRST_YEAR || year > LAST_YEAR)
      return { error: `Year must be ${FIRST_YEAR} to ${LAST_YEAR}` };
    if (month < 1 || month > 12) return { error: 'Month must be 01 to 12 (day comes first)' };
    const last = new Date(year, month, 0).getDate();
    if (day < 1 || day > last)
      return { error: `${MONTHS[month - 1]} ${year} has only ${last} days` };
    if (kind === 'month')
      return { iso: `${year}-${pad(month)}`, words: `${MONTHS[month - 1]} ${year}` };
    let iso = `${year}-${pad(month)}-${pad(day)}`;
    let words = `${DAYS[new Date(year, month - 1, day).getDay()]}, ${day} ${MONTHS[month - 1]} ${year}`;
    if (kind === 'datetime-local') {
      if (Number(m[4]) > 23 || Number(m[5]) > 59) return { error: 'Time must be 00:00 to 23:59' };
      iso += `T${m[4]}:${m[5]}`;
      words += `, ${m[4]}:${m[5]}`;
    }
    return { iso, words };
  }

  /* ---- the box ------------------------------------------------------------------------------ */

  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const boxes = new WeakMap();
  const ICON =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

  function upgrade(input) {
    const kind = input.getAttribute('type');
    if (!KINDS[kind] || boxes.has(input) || !input.parentNode) return;
    const wrap = document.createElement('span');
    wrap.className = `dbox dbox-${kind}`;
    const text = document.createElement('input');
    text.className = `${input.className} dbox-text`.trim();
    text.inputMode = 'numeric';
    text.autocomplete = 'off';
    text.placeholder = KINDS[kind].hint;
    text.maxLength = KINDS[kind].hint.length;
    text.size = KINDS[kind].hint.length + 2;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dbox-btn';
    button.tabIndex = -1;
    button.setAttribute('aria-label', 'Open calendar');
    button.innerHTML = ICON;
    const note = document.createElement('span');
    note.className = 'dbox-note';
    note.setAttribute('aria-live', 'polite');

    const focused = document.activeElement === input;
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input, text, button, note);
    input.classList.add('dbox-native');
    input.tabIndex = -1;
    const box = { input, kind, wrap, text, button, note, error: '', writing: false };
    boxes.set(input, box);

    // Screens set the value from script; the visible box follows.
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => proto.get.call(input),
      set: (value) => {
        proto.set.call(input, value);
        if (!box.writing) show(box);
      },
    });
    input.addEventListener('input', () => !box.writing && show(box));
    input.addEventListener('change', () => !box.writing && show(box));
    input.addEventListener('focus', () => text.focus());
    input.addEventListener('click', () => text.focus());

    text.addEventListener('input', (event) => typed(box, event));
    text.addEventListener('blur', () => finish(box));
    // The screen hears about the date through the hidden box, not through this one.
    text.addEventListener('change', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (calendar && calendar.box === box) closeCalendar();
      else openCalendar(box);
    });
    follow(box);
    show(box);
    if (focused) text.focus();
  }

  // disabled, required, hidden and the label are copied from the hidden box to the visible one.
  function follow(box) {
    const { input, text, button, wrap } = box;
    text.disabled = input.disabled;
    text.readOnly = input.readOnly;
    text.required = input.required;
    button.disabled = input.disabled || input.readOnly;
    wrap.hidden = input.hidden;
    const label =
      input.getAttribute('aria-label') ||
      [...(input.labels || [])]
        .map((l) => l.textContent.replace(/\s+/g, ' ').trim())
        .find(Boolean) ||
      input.title ||
      'Date';
    text.setAttribute('aria-label', `${label.slice(0, 80)} (${KINDS[box.kind].hint})`);
  }

  function mark(box, error, words = '') {
    box.error = error;
    box.wrap.classList.toggle('is-bad', !!error);
    box.note.textContent = error || words;
    box.input.setCustomValidity(error);
    box.text.setAttribute('aria-invalid', String(!!error));
  }

  // The hidden box changed (the screen filled it, or cleared the form).
  function show(box) {
    box.text.value = fromIso(box.kind, proto.get.call(box.input));
    mark(box, '');
  }

  function write(box, iso) {
    if (proto.get.call(box.input) === iso) return;
    box.writing = true;
    proto.set.call(box.input, iso);
    box.input.dispatchEvent(new Event('input', { bubbles: true }));
    box.input.dispatchEvent(new Event('change', { bubbles: true }));
    box.writing = false;
  }

  // Outside the dates the screen allows (its min and max).
  function limit(box, iso) {
    const { min, max } = box.input;
    if (min && iso < min)
      return box.input.dataset.minMessage || `Cannot be before ${fromIso(box.kind, min)}`;
    if (max && iso > max.slice(0, iso.length)) return `Cannot be after ${fromIso(box.kind, max)}`;
    return '';
  }

  function take(box, result) {
    const error = result.error || limit(box, result.iso);
    mark(box, error, result.words);
    write(box, error ? '' : result.iso);
  }

  function typed(box, event) {
    event.stopPropagation();
    const { text, kind } = box;
    const pasted = /^\s*\d{4}-\d{2}(-\d{2})?([T ]\d{2}:\d{2})?/.test(text.value);
    if (pasted) text.value = fromIso(kind, text.value.trim());
    else if (!String(event.inputType || '').startsWith('delete'))
      text.value = mask(kind, text.value);
    if (!text.value) {
      mark(box, '');
      write(box, '');
      return;
    }
    if (text.value.length === KINDS[kind].hint.length) take(box, read(kind, text.value));
    // Still typing: say nothing new, and leave an earlier warning until the entry is right.
    else if (!box.error) box.note.textContent = '';
  }

  function finish(box) {
    const { text, kind } = box;
    if (!text.value) return mark(box, '');
    if (text.value.length !== KINDS[kind].hint.length) take(box, read(kind, text.value));
  }

  /* ---- calendar ----------------------------------------------------------------------------- */

  let calendar = null;

  function closeCalendar() {
    calendar?.node.remove();
    calendar = null;
  }

  function openCalendar(box) {
    closeCalendar();
    const node = document.createElement('div');
    node.className = 'dbox-cal';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', 'Choose a date');
    const now = new Date();
    const iso = proto.get.call(box.input);
    const view = iso
      ? new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, 1)
      : new Date(now.getFullYear(), now.getMonth(), 1);
    calendar = { box, node, view };
    box.wrap.append(node);
    draw();
    place();
    node.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const data = event.target.closest('button')?.dataset;
      if (!data) return;
      if (data.step) {
        const step = Number(data.step) * (box.kind === 'month' ? 12 : 1);
        calendar.view = new Date(calendar.view.getFullYear(), calendar.view.getMonth() + step, 1);
        draw();
      } else if (data.pick) choose(data.pick);
    });
    node.addEventListener('change', (event) => {
      event.stopPropagation();
      const month = node.querySelector('[data-month]');
      calendar.view = new Date(
        Number(node.querySelector('[data-year]').value),
        month ? Number(month.value) : 0,
        1,
      );
      draw();
    });
  }

  function choose(picked) {
    const { box } = calendar;
    let text = fromIso(box.kind, picked);
    if (box.kind === 'datetime-local') {
      const now = new Date();
      const time =
        proto.get.call(box.input).slice(11, 16) ||
        `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      text = `${fromIso('date', picked)} ${time}`;
    }
    closeCalendar();
    box.text.value = text;
    take(box, read(box.kind, text));
  }

  function draw() {
    const { box, node, view } = calendar;
    const year = view.getFullYear();
    const month = view.getMonth();
    const chosen = proto.get.call(box.input);
    const day = (iso, label) => {
      const off = !!limit(box, box.kind === 'datetime-local' ? `${iso}T23:59` : iso);
      const on = chosen.startsWith(iso) ? ' class="on"' : '';
      return `<button type="button" data-pick="${iso}"${on}${off && box.kind !== 'datetime-local' ? ' disabled' : ''}>${label}</button>`;
    };
    let years = '';
    for (let y = FIRST_YEAR; y <= LAST_YEAR; y += 1)
      years += `<option${y === year ? ' selected' : ''}>${y}</option>`;
    const months = MONTHS.map(
      (name, i) => `<option value="${i}"${i === month ? ' selected' : ''}>${name}</option>`,
    ).join('');
    let grid = '';
    if (box.kind === 'month') {
      grid = `<div class="dbox-cal-m">${MONTHS.map((name, i) => day(`${year}-${pad(i + 1)}`, name.slice(0, 3))).join('')}</div>`;
    } else {
      grid = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => `<span>${d}</span>`).join('');
      grid += '<span></span>'.repeat((new Date(year, month, 1).getDay() + 6) % 7);
      for (let d = 1; d <= new Date(year, month + 1, 0).getDate(); d += 1)
        grid += day(`${year}-${pad(month + 1)}-${pad(d)}`, d);
      grid = `<div class="dbox-cal-d">${grid}</div>`;
    }
    node.innerHTML = `<div class="dbox-cal-h">
      <button type="button" data-step="-1" aria-label="Previous">‹</button>
      ${box.kind === 'month' ? '' : `<select data-month aria-label="Month">${months}</select>`}
      <select data-year aria-label="Year">${years}</select>
      <button type="button" data-step="1" aria-label="Next">›</button></div>${grid}`;
  }

  // Fixed on the screen so a dialog or scrolling table does not cut it off.
  function place() {
    const { box, node } = calendar;
    const at = box.text.getBoundingClientRect();
    node.style.left = '0px';
    node.style.top = '0px';
    const origin = node.getBoundingClientRect();
    const left = Math.max(8, Math.min(at.left, window.innerWidth - origin.width - 8));
    const below = at.bottom + 4;
    const top =
      below + origin.height > window.innerHeight && at.top - origin.height - 4 > 0
        ? at.top - origin.height - 4
        : below;
    node.style.left = `${left - origin.left}px`;
    node.style.top = `${top - origin.top}px`;
  }

  document.addEventListener(
    'mousedown',
    (event) => {
      if (calendar && !calendar.box.wrap.contains(event.target)) closeCalendar();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !calendar) return;
      event.preventDefault();
      event.stopPropagation();
      closeCalendar();
    },
    true,
  );

  /* ---- no saving with a wrong date ---------------------------------------------------------- */

  const SAVES =
    /\b(save|add|create|submit|confirm|apply|update|send|issue|generate|record|book|approve|export|download|run|show|search|filter)\b/i;

  function firstBad(scope) {
    for (const wrap of scope.querySelectorAll('.dbox')) {
      const box = boxes.get(wrap.querySelector('.dbox-native'));
      if (!box || box.input.disabled || !wrap.getClientRects().length) continue;
      finish(box);
      if (box.error) return box;
    }
    return null;
  }

  function stop(event, box) {
    event.preventDefault();
    event.stopImmediatePropagation();
    box.text.focus();
    box.wrap.scrollIntoView({ block: 'nearest' });
  }

  window.addEventListener(
    'submit',
    (event) => {
      const box = firstBad(event.target);
      if (box) stop(event, box);
    },
    true,
  );
  // Many screens save from a plain button rather than a form.
  window.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button, [type="submit"]');
      if (!button || button.closest('.dbox')) return;
      const label = `${button.textContent} ${button.getAttribute('aria-label') || ''}`;
      if (button.type !== 'submit' && !SAVES.test(label)) return;
      if (/\b(cancel|close|clear|reset|back)\b/i.test(label)) return;
      const scope =
        button.closest('form, dialog, [role="dialog"], section, .card') || document.body;
      const box = firstBad(scope);
      if (box) stop(event, box);
    },
    true,
  );
  window.addEventListener('reset', (event) =>
    setTimeout(() => {
      for (const input of event.target.querySelectorAll('.dbox-native')) show(boxes.get(input));
    }),
  );

  /* ---- stored dates shown as they are (lists, tables, messages) -------------------------------- */

  // Not what the user can edit, and not example code.
  const LEAVE = 'script, style, textarea, input, code, pre, [contenteditable], option:not([value])';
  function tidyText(node) {
    if (!/20\d\d-\d\d-\d\d/.test(node.data) || node.parentElement?.closest(LEAVE)) return;
    const next = tidy(node.data);
    if (next !== node.data) node.data = next;
  }
  function tidyAll(root) {
    if (root.nodeType === 3) return tidyText(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) tidyText(walker.currentNode);
  }
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') tidyText(record.target);
      else for (const node of record.addedNodes) tidyAll(node);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  tidyAll(document.documentElement);

  /* ---- upgrade every date box, including ones drawn later ----------------------------------- */

  const SELECTOR = 'input[type="date"], input[type="month"], input[type="datetime-local"]';
  function scan(root) {
    if (root.matches?.(SELECTOR)) upgrade(root);
    for (const input of root.querySelectorAll?.(SELECTOR) || []) upgrade(input);
  }
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const box = boxes.get(record.target);
        if (box) follow(box);
        else scan(record.target);
      } else for (const node of record.addedNodes) if (node.nodeType === 1) scan(node);
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['type', 'disabled', 'readonly', 'required', 'hidden'],
  });
  scan(document.documentElement);
})();
