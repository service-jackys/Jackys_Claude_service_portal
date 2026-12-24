// Phone layout (modification #426): slide-out menu, one floating button for Live chat, Ask AI and
// My notes, and card lists. Everything here only acts at phone width; the desktop layout is untouched.
(function () {
  'use strict';
  const phone = window.matchMedia('(max-width: 900px)');
  const root = document.documentElement;
  const make = (tag, className, html) => {
    const node = document.createElement(tag);
    node.className = className;
    if (html) node.innerHTML = html;
    return node;
  };
  const icon = (path) =>
    `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

  const navInner = document.querySelector('.nav-inner');
  const drawer = document.querySelector('.dashboard-nav');
  const controls = document.querySelector('.nav-controls');
  if (!navInner || !drawer || !controls) return;

  // ---- menu drawer
  drawer.id = drawer.id || 'portalMenu';
  const menuButton = make('button', 'phone-menu-button', icon('M4 7h16M4 12h16M4 17h16'));
  menuButton.type = 'button';
  menuButton.setAttribute('aria-label', 'Open menu');
  menuButton.setAttribute('aria-controls', drawer.id);
  menuButton.setAttribute('aria-expanded', 'false');
  navInner.prepend(menuButton);
  const dim = make('div', 'phone-dim');
  document.body.appendChild(dim);

  const tools = make('div', 'phone-tools');
  const themeRow = make('button', 'phone-tool-row', 'Theme and colours');
  themeRow.type = 'button';
  themeRow.setAttribute('aria-expanded', 'false');
  const themeBox = make('div', 'phone-theme-box');
  themeBox.hidden = true;
  tools.append(themeRow, themeBox);
  drawer.appendChild(tools);
  themeRow.addEventListener('click', () => {
    themeBox.hidden = !themeBox.hidden;
    themeRow.setAttribute('aria-expanded', String(!themeBox.hidden));
  });

  const setMenu = (open) => {
    if (!open && drawer.contains(document.activeElement)) menuButton.focus();
    root.classList.toggle('phone-menu-open', open);
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) drawer.querySelector('.dashboard-link:not([hidden])')?.focus();
  };
  menuButton.addEventListener('click', () => setMenu(!root.classList.contains('phone-menu-open')));
  dim.addEventListener('click', () => setMenu(false));
  drawer.addEventListener('click', (event) => {
    if (event.target.closest('.dashboard-link, #fleetSubnav button, #scanLookupButton')) setMenu(false);
  });

  // The theme, palette and scan buttons are the real header buttons, moved into the drawer.
  const movable = ['#themeToggleButton', '.palette-popover-wrap', '#scanLookupButton']
    .map((selector) => controls.querySelector(selector))
    .filter(Boolean)
    .map((node) => {
      const home = document.createComment('phone-home');
      node.before(home);
      return { node, home };
    });

  // ---- one floating button
  const fab = make(
    'button',
    'phone-fab',
    icon('M4 5h16v11H9l-5 4z') + '<span class="phone-fab-badge" hidden></span>',
  );
  fab.type = 'button';
  fab.hidden = true;
  fab.setAttribute('aria-label', 'Chat, Ask AI and notes');
  fab.setAttribute('aria-haspopup', 'dialog');
  const sheet = make('div', 'phone-sheet');
  sheet.hidden = true;
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Chat, Ask AI and notes');
  document.body.append(fab, sheet);

  const sources = [
    ['Live chat', 'Messages with your team', () => document.querySelector('.ch-bubble-btn')],
    [
      'Ask AI',
      'Ask about portal records',
      () =>
        document.querySelector(
          '[data-ai-launch]:not([hidden]), [data-tq-chat-launch]:not([hidden])',
        ),
    ],
    ['My notes', 'Your private notes', () => document.querySelector('#mnTab')],
  ];
  const setSheet = (open) => {
    sheet.hidden = !open;
    root.classList.toggle('phone-sheet-open', open);
    if (!open) return;
    sheet.textContent = '';
    for (const [title, text, find] of sources) {
      const target = find();
      if (!target) continue;
      const row = make(
        'button',
        'phone-sheet-row',
        `<strong>${title}</strong><small>${text}</small>`,
      );
      row.type = 'button';
      row.addEventListener('click', (event) => {
        event.stopPropagation();
        setSheet(false);
        find()?.click();
      });
      sheet.appendChild(row);
    }
    const close = make('button', 'phone-sheet-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => setSheet(false));
    sheet.appendChild(close);
    sheet.querySelector('button').focus();
  };
  fab.addEventListener('click', () => setSheet(true));
  dim.addEventListener('click', () => setSheet(false));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    setMenu(false);
    setSheet(false);
  });

  // The button shows when at least one of the three is available, with the chat unread count.
  const syncFab = () => {
    const open = document.querySelector(
      '[data-ai-panel]:not([hidden]), [data-tq-chat]:not([hidden]), .mn-panel:not(.is-closed), .ch-panel:not([hidden])',
    );
    const show =
      phone.matches &&
      document.body.classList.contains('is-authenticated') &&
      !open &&
      sources.some(([, , find]) => find());
    if (fab.hidden === show) fab.hidden = !show;
    const unread = document.querySelector('.ch-bubble-badge:not([hidden])')?.textContent || '';
    const badge = fab.querySelector('.phone-fab-badge');
    if (badge.textContent !== unread) badge.textContent = unread;
    badge.hidden = !unread;
  };
  setInterval(syncFab, 500);

  // ---- phone or desktop
  const apply = () => {
    if (phone.matches) {
      // The icon-only sidebar is a desktop choice; the drawer always shows names.
      root.classList.remove('sidebar-collapsed');
      for (const { node } of movable) themeBox.appendChild(node);
      const scan = movable.find(({ node }) => node.id === 'scanLookupButton');
      if (scan) tools.appendChild(scan.node);
    } else {
      setMenu(false);
      setSheet(false);
      for (const { node, home } of movable) home.after(node);
      try {
        const saved = localStorage.getItem('jackys-service-portal:sidebarCollapsed');
        root.classList.toggle('sidebar-collapsed', saved === '1');
      } catch {
        // Non-fatal.
      }
    }
    syncFab();
  };
  phone.addEventListener('change', apply);
  apply();
})();
