// Modifications #444 and #446: opening a page from the sidebar shows it fresh and at the
// top without reloading the portal (a tab click stays where it is, #451), and leaving a screen with typing that is not saved asks first. The pop-up and its buttons
// are the portal's existing ones, so nothing new is styled here.
(() => {
  const FIELDS = 'input, select, textarea';
  // Calls that only calculate, look up or belong to chat and notes. Anything else that
  // changes data and succeeds counts as "saved".
  const NOT_A_SAVE =
    /preview|serial-check|\/di-jobs\/price|capacity\/recalculate|\/api\/(auth|chat|ai|user-notes|notifications)/;
  const TABS = [
    'data-schedules-tab',
    'data-tab',
    'data-di-tab',
    'data-th-tab',
    'data-vc-tab',
    'data-ac-tab',
    'data-v2-tab',
    'data-acc-tab',
    'data-masters-tab',
    'data-rd-tab',
    'data-rc-tab',
    'data-dash-tab',
    'data-tk-view',
    'data-st-view',
    'data-pcc-view',
  ];
  // Only the tab buttons themselves. Some pages also carry one of these names on the whole
  // screen (Quotations keeps data-tab there), so a click in a form must not count (#459).
  const TAB_SELECTOR =
    TABS.map((name) => `button[${name}], a[${name}], [role="tab"][${name}]`).join(', ') +
    ', .group-tabs button';

  let originals = new WeakMap();
  const touched = new Map(); // field -> the form or screen it sits in

  // ---- What counts as unsaved typing ----
  const valueOf = (field) => {
    if (field.type === 'checkbox' || field.type === 'radio') return String(field.checked);
    if (field.type === 'file') return String(field.files?.length || 0);
    return field.value;
  };
  const defaultOf = (field) => {
    if (field.type === 'checkbox' || field.type === 'radio') return String(field.defaultChecked);
    if (field.type === 'file') return '0';
    if (field.tagName === 'SELECT') {
      const options = [...field.options];
      return (options.find((option) => option.defaultSelected) || options[0])?.value ?? '';
    }
    return field.defaultValue;
  };

  // Search boxes and list filters are not work that can be lost.
  function isEntryField(field) {
    if (!field.matches?.(FIELDS)) return false;
    if (['hidden', 'search', 'button', 'submit'].includes(field.type) || field.readOnly) return false;
    if (!field.closest('#staff-workspace')) return false;
    if (field.closest('#chatWorkspace, [role="search"], dialog')) return false;
    if (field.closest('form')) return !/filter|sort/i.test(field.id);
    if (field.closest('#dailyListWorkspace, #activityLogWorkspace')) return false;
    const dateBoxId = field.classList.contains('dbox-text')
      ? field.parentElement?.querySelector('input[id]')?.id || ''
      : '';
    const key = `${field.id} ${field.name} ${field.className} ${dateBoxId}`.trim();
    if (!key) return field.tagName !== 'SELECT';
    return !/search|filter|sort|selectall|month|year|period|version|rmRoleSelect|lv-select|appointment(From|To)\b/i.test(
      key,
    );
  }

  const isShown = (element) => element.isConnected && element.getClientRects().length > 0;

  function isDirty() {
    for (const [field, home] of touched) {
      if (!isShown(home)) continue;
      if (!field.isConnected) {
        if (field.value) return true;
        continue;
      }
      if (field.disabled) continue;
      if (valueOf(field) !== (originals.get(field) ?? defaultOf(field))) return true;
    }
    return false;
  }

  function forget() {
    touched.clear();
    originals = new WeakMap();
  }

  ['focusin', 'pointerdown', 'keydown'].forEach((type) =>
    document.addEventListener(
      type,
      (event) => {
        const field = event.target;
        if (field.matches?.(FIELDS) && !originals.has(field)) originals.set(field, valueOf(field));
      },
      true,
    ),
  );
  ['input', 'change'].forEach((type) =>
    document.addEventListener(
      type,
      (event) => {
        const field = event.target;
        if (!event.isTrusted || !isEntryField(field)) return;
        const home = field.closest('form, [id$="Workspace"]') || field.closest('#staff-workspace');
        touched.set(field, home);
      },
      true,
    ),
  );

  const plainFetch = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const response = await plainFetch(input, options);
    const method = String(options?.method || input?.method || 'GET').toUpperCase();
    const url = String(input?.url || input);
    if (response.ok && method !== 'GET' && url.includes('/api/') && !NOT_A_SAVE.test(url)) forget();
    return response;
  };

  window.addEventListener('beforeunload', (event) => {
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  });

  // ---- Moving between pages ----
  const sidebarButtons = () =>
    [...document.querySelectorAll('#staff-workspace button[id$="Nav"]')];
  const currentNav = () =>
    sidebarButtons().find((button) => {
      const current = button.getAttribute('aria-current');
      return current && current !== 'false';
    });
  const labelOf = (button) =>
    (button?.querySelector('.nav-label') || button)?.textContent.trim() || 'This page';

  function screenName() {
    const tab = [...document.querySelectorAll('[data-schedules-tab][aria-selected="true"]')].find(
      isShown,
    );
    return tab ? tab.textContent.replace(/\d+$/, '').trim() : labelOf(currentNav());
  }

  const toTop = () => setTimeout(() => window.scrollTo({ top: 0, behavior: 'instant' }), 60);

  // Clears what the screens remember; the normal sidebar action then draws and loads the page.
  function openFresh() {
    forget();
    window.jdFreshScreens?.();
  }

  function ask(onContinue) {
    const dialog = document.createElement('dialog');
    dialog.className = 'pw-dialog ls-dialog ls-confirm';
    dialog.id = 'unsavedDialog';
    dialog.innerHTML =
      '<div class="ls-head"><div><h3>Leave without saving?</h3><p data-name></p></div><button type="button" class="ls-x" data-stay aria-label="Close">\u2715</button></div>' +
      '<div class="ls-body ls-confirm-body"><p style="margin:0">If you continue, everything you typed on this page will be cleared.</p></div>' +
      '<div class="ls-foot"><button type="button" class="button button-outline" data-stay>Stay on this page</button><button type="button" class="button button-primary" data-go-on>Clear and continue</button></div>';
    dialog.querySelector('[data-name]').textContent =
      `${screenName()} has details that are not saved.`;
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-stay]')) dialog.close();
      else if (event.target.closest('[data-go-on]')) {
        dialog.close();
        onContinue();
      }
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('.ls-foot [data-stay]').focus();
  }

  // Only real clicks by the user are handled; the portal's own shortcuts pass straight through.
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !event.target.closest) return;
      const nav = event.target.closest('#staff-workspace button[id$="Nav"]');
      const tab = nav ? null : event.target.closest(TAB_SELECTOR);
      if (!nav && !tab) return;
      if (
        tab &&
        (tab.getAttribute('aria-selected') === 'true' || tab.classList.contains('button-primary'))
      )
        return;
      if (isDirty()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const target = nav || tab;
        ask(() => {
          // A tab on a sidebar page: open the page again first, then the tab that was wanted.
          const page = nav ? null : currentNav();
          openFresh();
          if (nav) toTop();
          page?.click();
          if (nav) target.click();
          else openTab(target);
        });
      } else if (nav) {
        openFresh();
        toTop();
      }
    },
    true,
  );

  // Some pages draw their tabs again only after loading (Service Revenue Dashboard), and the new
  // ones start on the first tab. The wanted tab is clicked now, and once more when its new copy
  // appears, unless the user has clicked something else meanwhile (#473).
  function openTab(target) {
    const isOpen = (tab) =>
      tab.getAttribute('aria-selected') === 'true' ||
      tab.classList.contains('active') ||
      tab.classList.contains('button-primary');
    let clicked = null;
    let tries = 0;
    let userMoved = false;
    const moved = (event) => {
      if (event.isTrusted) userMoved = true;
    };
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener('pointerdown', moved, true);
      document.removeEventListener('keydown', moved, true);
    };
    const step = () => {
      if (userMoved || ++tries > 100) return stop();
      const now = target.isConnected ? target : findAgain(target);
      if (!now || now === clicked) return;
      const done = now !== target;
      if (!(clicked && isOpen(now))) now.click();
      clicked = now;
      // The redrawn copy has been dealt with.
      if (done) stop();
    };
    const timer = setInterval(step, 100);
    document.addEventListener('pointerdown', moved, true);
    document.addEventListener('keydown', moved, true);
    step();
  }

  // Some tab strips are drawn again with their page, so the same tab is looked up.
  function findAgain(tab) {
    const name = TABS.find((attribute) => tab.hasAttribute(attribute));
    return [...document.querySelectorAll(TAB_SELECTOR)].find(
      (other) =>
        isShown(other) &&
        (name
          ? other.getAttribute(name) === tab.getAttribute(name)
          : other.textContent === tab.textContent),
    );
  }
})();
