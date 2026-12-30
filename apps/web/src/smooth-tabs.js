/* Modification #458: sliding highlight on the portal's tabs, and a soft appearance of what they open.
   It adds nothing to the page: the highlight is drawn by CSS from a few variables set here.
   The Revenue Dashboard's own tabs (#456) look after themselves. */
(() => {
  const STRIPS =
    '.ws-tabs, .dash-tabs, .rd-subtabs, .auth-tabs, .vc-tab-nav, .action-tab-nav, .tk-seg, .pc-seg';
  const ON = '.active, .is-active, .on, [aria-selected="true"], [aria-pressed="true"]';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Where the highlight last was, so a row of tabs that is drawn again can still slide.
  const last = new Map();

  const keyOf = (strip) =>
    `${strip.closest('[id]')?.id}|${strip.textContent.replace(/[\d\s,.()]+/g, '')}`;

  function set(strip, at) {
    for (const [name, value] of Object.entries(at)) {
      if (strip.style.getPropertyValue(name) !== value) strip.style.setProperty(name, value);
    }
  }

  function place(strip) {
    if (strip.querySelector(':scope > .rd-pill')) return;
    const on = strip.querySelector(ON);
    if (!on || !on.offsetWidth) return;
    if (!strip.classList.contains('jd-glide')) {
      // Take the chosen tab's own look before it is made see-through.
      const look = getComputedStyle(on);
      if (look.backgroundColor === 'rgba(0, 0, 0, 0)' && look.backgroundImage === 'none') return;
      set(strip, {
        '--st-bg': look.background,
        '--st-radius': look.borderRadius,
        '--st-shadow': look.boxShadow,
      });
      if (getComputedStyle(strip).position === 'static') strip.style.position = 'relative';
    }
    const at = {
      '--st-x': `${on.offsetLeft}px`,
      '--st-y': `${on.offsetTop}px`,
      '--st-w': `${on.offsetWidth}px`,
      '--st-h': `${on.offsetHeight}px`,
    };
    const key = keyOf(strip);
    if (!strip.classList.contains('jd-glide')) {
      set(strip, last.get(key) || at);
      strip.classList.add('jd-glide');
      void strip.offsetWidth;
      strip.classList.add('jd-glide-move');
    }
    set(strip, at);
    last.set(key, at);
  }

  // A theme or colour change: read the chosen tab's look again.
  function reset() {
    document.querySelectorAll('.jd-glide').forEach((strip) => {
      strip.classList.remove('jd-glide', 'jd-glide-move');
    });
    queue();
  }

  const sizes = window.ResizeObserver ? new ResizeObserver(() => queue()) : null;
  const watched = new WeakSet();
  let waiting = false;
  function queue() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      document.querySelectorAll(STRIPS).forEach((strip) => {
        if (sizes && !watched.has(strip)) {
          watched.add(strip);
          sizes.observe(strip);
        }
        place(strip);
      });
    });
  }

  const fadeIn = (el) => {
    if (!still.matches) el.animate?.([{ opacity: 0.15 }, { opacity: 1 }], { duration: 240, easing: 'ease' });
  };

  document.addEventListener('click', (event) => {
    // A screen picked in the sidebar: what sits beside the sidebar appears softly.
    const picked = event.target.closest?.('.dashboard-nav .dashboard-link');
    if (picked) {
      const side = picked.closest('.dashboard-nav');
      requestAnimationFrame(() => {
        for (let el = side.nextElementSibling; el; el = el.nextElementSibling) fadeIn(el);
      });
      return;
    }
    const strip = event.target.closest?.(STRIPS);
    const tab = event.target.closest?.('button, a');
    if (!strip || !tab || tab.matches(ON) || strip.closest('#revenueDashWorkspace')) return;
    // What the tabs open sits after them; climb until there is something after.
    let from = strip;
    while (from.parentElement && !from.nextElementSibling) from = from.parentElement;
    const host = from.parentElement;
    const index = [...host.children].indexOf(from);
    requestAnimationFrame(() => {
      [...host.children].slice(index + 1).forEach(fadeIn);
    });
  }, true);

  new MutationObserver(queue).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'aria-selected', 'aria-pressed', 'hidden'],
  });
  new MutationObserver(reset).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-accent', 'data-palette'],
  });
  queue();
})();
