// Modification #444: opening a page from the sidebar shows it fresh and at the top, and
// leaving a screen with typing that is not saved asks first. The pop-up and its buttons
// are the portal's existing ones, so nothing new is styled here.
(() => {
  const RESUME_KEY = 'jackys-service-portal:openPage';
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
  const TAB_SELECTOR = TABS.map((name) => `[${name}]`).join(',') + ',.group-tabs button';

  const resume = readResume();
  let originals = new WeakMap();
  const touched = new Map(); // field -> the form or screen it sits in
  const visited = new Set();
  let reloading = false;

  function readResume() {
    try {
      const value = JSON.parse(sessionStorage.getItem(RESUME_KEY));
      sessionStorage.removeItem(RESUME_KEY);
      return value;
    } catch {
      return null;
    }
  }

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
    if (reloading || !isDirty()) return;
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

  const toTop = () => setTimeout(() => window.scrollTo({ top: 0 }), 60);

  // A full reload is what guarantees every list, open record and box starts clean.
  function openFresh(target) {
    reloading = true;
    forget();
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify(target));
    } catch {
      /* without storage the portal opens on its usual first page */
    }
    window.scrollTo({ top: 0 });
    window.location.reload();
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

  function tabTarget(tab) {
    const name = TABS.find((attribute) => tab.hasAttribute(attribute));
    return {
      nav: currentNav()?.id,
      tab: name ? `[${name}="${tab.getAttribute(name)}"]` : null,
      groupTab: name ? null : tab.textContent,
    };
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
      const stop = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      if (isDirty()) {
        stop();
        const target = nav ? { nav: nav.id } : tabTarget(tab);
        ask(() => openFresh(target));
      } else if (nav && (nav === currentNav() || visited.has(nav.id))) {
        stop();
        openFresh({ nav: nav.id });
      } else {
        forget();
        toTop();
      }
    },
    true,
  );

  // Every page shown since the last load may still hold an open record.
  new MutationObserver((changes) => {
    changes.forEach(({ target }) => {
      const current = target.getAttribute?.('aria-current');
      if (current && current !== 'false' && target.id?.endsWith('Nav')) visited.add(target.id);
    });
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });

  // ---- Coming back after a fresh load ----
  if (resume?.nav) {
    // The browser would otherwise return to where the page was scrolled before the reload.
    window.history.scrollRestoration = 'manual';
    const hide = document.createElement('style');
    hide.textContent = '#staff-workspace{visibility:hidden}';
    document.head.appendChild(hide);
    const started = Date.now();
    const timer = setInterval(() => {
      const nav = document.getElementById(resume.nav);
      // Signed in again and the usual first page already drawn.
      const ready = nav && document.body.classList.contains('is-authenticated');
      if (!ready && Date.now() - started < 8000) return;
      clearInterval(timer);
      if (ready) {
        nav.click();
        const tab = resume.tab
          ? [...document.querySelectorAll(resume.tab)].find(isShown)
          : [...document.querySelectorAll('.group-tabs button')].find(
              (button) => isShown(button) && button.textContent === resume.groupTab,
            );
        tab?.click();
        // Lists that arrive a moment later must not leave the screen half way down.
        [0, 300, 900].forEach((wait) => setTimeout(() => window.scrollTo({ top: 0 }), wait));
      }
      hide.remove();
    }, 60);
  }
})();
