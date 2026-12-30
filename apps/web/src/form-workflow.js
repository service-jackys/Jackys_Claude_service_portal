/* Step workflow for long forms (modification #385).
 *
 * One engine, three looks, chosen per form by the Admin:
 *   step-bar  (A)  numbered steps across the top
 *   side-rail (B)  progress ring and step list at the side, with a "still missing" box
 *   focus     (D)  progress bar, one step at a time, live summary card and a read-only review step
 * "classic" never reaches this file: the form is left exactly as it was.
 *
 * The engine does not rebuild a form. It takes the step elements that already exist, shows one at a
 * time and colours each step: green when every required field in it is filled, yellow while something
 * required is missing, grey when the step has nothing required and is still empty, purple for the step
 * on screen. Fields keep their ids, listeners and values, so nothing else in the portal has to know.
 *
 * Rules, the same on every form:
 *   - Save draft works at any time and keeps the values on this device.
 *   - The final Save/Create button stays off until every step is green.
 *   - A form whose fields are all locked (a Delivered job) opens read-only with the same steps.
 *
 * The pure helpers (stepState, progress, firstIncomplete) have no DOM and are unit tested in
 * tests/unit/form-workflow.test.ts.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.JdWorkflow = factory(root);
})(typeof self !== 'undefined' ? self : this, function (win) {
  'use strict';

  var LAYOUTS = ['classic', 'step-bar', 'side-rail', 'focus'];
  var LAYOUT_LABELS = {
    classic: 'Classic',
    'step-bar': 'A · Step bar',
    'side-rail': 'B · Side rail',
    focus: 'D · Focus',
  };

  // ---- pure logic ------------------------------------------------------------------------------

  function isFilled(value) {
    if (value === null || value === undefined) return false;
    if (typeof value === 'boolean') return value;
    return String(value).trim() !== '';
  }

  /* A step is { title, rules: [{ label, test: () => boolean }], hasValue: () => boolean }.
   * done    every rule passes (a step with rules)
   * partial a step with no rules but with something typed in it counts as done
   * optional a step with no rules and nothing in it
   */
  function stepState(step) {
    var rules = step.rules || [];
    var missing = [];
    for (var i = 0; i < rules.length; i++) {
      var ok = false;
      try {
        ok = !!rules[i].test();
      } catch (e) {
        ok = false;
      }
      if (!ok) missing.push(rules[i]);
    }
    if (rules.length === 0) {
      var any = false;
      try {
        any = !!(step.hasValue && step.hasValue());
      } catch (e) {
        any = false;
      }
      return { kind: any ? 'done' : 'optional', missing: [], required: 0 };
    }
    return {
      kind: missing.length === 0 ? 'done' : 'todo',
      missing: missing,
      required: rules.length,
    };
  }

  function progress(steps) {
    var states = steps.map(stepState);
    var requiredSteps = states.filter(function (s) {
      return s.required > 0;
    });
    var doneRequired = requiredSteps.filter(function (s) {
      return s.kind === 'done';
    }).length;
    var missing = [];
    states.forEach(function (s, i) {
      s.missing.forEach(function (rule) {
        missing.push({ step: i, title: steps[i].title, label: rule.label, focus: rule.focus });
      });
    });
    return {
      states: states,
      allDone: missing.length === 0,
      doneCount: states.filter(function (s) {
        return s.kind === 'done';
      }).length,
      total: steps.length,
      requiredSteps: requiredSteps.length,
      doneRequired: doneRequired,
      missing: missing,
      percent: steps.length
        ? Math.round(
            (states.filter(function (s) {
              return s.kind === 'done';
            }).length /
              steps.length) *
              100,
          )
        : 0,
    };
  }

  function firstIncomplete(steps) {
    for (var i = 0; i < steps.length; i++) {
      if (stepState(steps[i]).kind === 'todo') return i;
    }
    return -1;
  }

  function leftText(count) {
    return count === 1 ? '1 required left' : count + ' required left';
  }

  var pure = {
    LAYOUTS: LAYOUTS,
    LAYOUT_LABELS: LAYOUT_LABELS,
    isFilled: isFilled,
    stepState: stepState,
    progress: progress,
    firstIncomplete: firstIncomplete,
    leftText: leftText,
  };
  if (!win) return pure;

  // ---- DOM -------------------------------------------------------------------------------------

  var doc = win.document;
  function esc(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(tag, cls, html) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  }
  function controls(scope) {
    return Array.prototype.slice.call(scope.querySelectorAll('input, select, textarea')).filter(
      function (c) {
        return c.type !== 'hidden' && c.type !== 'file' && c.type !== 'button' && c.type !== 'submit';
      },
    );
  }
  function labelOf(control) {
    if (control.dataset.wfLabel !== undefined) return control.dataset.wfLabel;
    var field = control.closest('.field');
    var label = field && field.querySelector('label');
    if (!label) return control.id || '';
    var clone = label.cloneNode(true);
    Array.prototype.slice
      .call(clone.querySelectorAll('.tooltip, .required, .warranty-pill, input'))
      .forEach(function (n) {
        n.remove();
      });
    return clone.textContent.replace(/\(required\)/i, '').replace(/\*/g, '').trim();
  }
  function shownValue(control) {
    if (control.dataset.wfValue !== undefined) return control.dataset.wfValue;
    if (control.type === 'checkbox') return control.checked ? 'Yes' : '';
    if (control.tagName === 'SELECT') {
      var opt = control.options[control.selectedIndex];
      return control.value ? (opt ? opt.text : control.value) : '';
    }
    return control.value || '';
  }
  // Hidden by the portal (a field that does not apply) is not visible; hidden by this engine only
  // because another step is on screen does not count.
  function isVisible(node) {
    for (var n = node; n && n !== doc.body; n = n.parentElement) {
      if (n.hidden && !(n.classList && n.classList.contains('wf-step'))) return false;
    }
    return true;
  }

  var DRAFT_PREFIX = 'jd-wf-draft:';
  function readDraft(key) {
    try {
      var raw = win.localStorage.getItem(DRAFT_PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
  function writeDraft(key, data) {
    try {
      win.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }
  function removeDraft(key) {
    try {
      win.localStorage.removeItem(DRAFT_PREFIX + key);
    } catch (e) {
      /* storage can be blocked */
    }
  }

  /* attach(options) -> controller
   *   layout        'step-bar' | 'side-rail' | 'focus'
   *   host          element that contains the step elements (chrome is added around them)
   *   steps         [{ key, title, el, rules }]  el is an existing element
   *   heading       string or () => string, shown at the top of the step bar ("JBC-2026-00127 . new job card")
   *   finalButtons  [element] | () => [element]  held off until every step is green (a function when the page redraws its buttons)
   *   draftKey      string | () => string   where Save draft keeps the values on this device ('' = none)
   *   draftButton   false when the form already has its own draft button
   *   summaryHtml   () => html  the JOB SUMMARY card of the focus layout
   *   summaryTitle  its heading, when it is not a job
   *   (a step may also give reviewRows: () => [{ label, value }] for what has no form field)
   *   active        () => boolean  false while the form is not on screen (stops the refresh)
   *   onDestroy     () => void
   */
  function attach(options) {
    var layout = options.layout;
    var host = options.host;
    var steps = options.steps.map(function (s) {
      return {
        key: s.key,
        title: s.title,
        el: s.el,
        rules: s.rules || [],
        reviewRows: s.reviewRows,
        hasValue: function () {
          return controls(s.el).some(function (c) {
            return c.type === 'checkbox' ? c.checked : isFilled(c.value);
          });
        },
      };
    });
    if (!host || steps.length < 2) return null;

    function dk() {
      var k = typeof options.draftKey === 'function' ? options.draftKey() : options.draftKey;
      return k || '';
    }
    var current = 0;
    var destroyed = false;
    var savedAt = null;
    var wrap = el('div', 'wf wf-' + layout);
    var chrome = el('div', 'wf-chrome');
    var stage = el('div', 'wf-stage');
    var footer = el('div', 'wf-footer');
    var draftBanner = el('div', 'wf-draft-banner');
    draftBanner.hidden = true;
    var missBox = null;
    var summaryEl = null;
    var main = null;

    var first = steps[0].el;
    first.parentNode.insertBefore(wrap, first);
    steps.forEach(function (s, i) {
      s.el.classList.add('wf-step');
      s.el.dataset.wfIndex = String(i);
      var h = s.el.querySelector(':scope > .ds-head h5, :scope > h4, :scope > h5');
      s.head = h;
      s.headText = h ? h.textContent : '';
      stage.appendChild(s.el);
    });
    var reviewEl = null;
    if (layout === 'focus') {
      reviewEl = el('section', 'wf-step wf-review jc-sec');
      reviewEl.dataset.wfIndex = String(steps.length);
      stage.appendChild(reviewEl);
    }
    var totalViews = steps.length + (reviewEl ? 1 : 0);

    if (layout === 'side-rail') {
      main = el('div', 'wf-main');
      missBox = el('div', 'wf-miss');
      main.appendChild(draftBanner);
      main.appendChild(stage);
      main.appendChild(missBox);
      main.appendChild(footer);
      wrap.appendChild(chrome);
      wrap.appendChild(main);
    } else if (layout === 'focus') {
      summaryEl = el('aside', 'wf-summary');
      var body = el('div', 'wf-body');
      body.appendChild(stage);
      body.appendChild(summaryEl);
      wrap.appendChild(draftBanner);
      wrap.appendChild(chrome);
      wrap.appendChild(body);
      wrap.appendChild(footer);
    } else {
      wrap.appendChild(draftBanner);
      wrap.appendChild(chrome);
      wrap.appendChild(stage);
      wrap.appendChild(footer);
    }

    function readOnly() {
      var all = controls(host).filter(isVisible);
      if (!all.length) return false;
      return all.every(function (c) {
        return c.disabled || c.readOnly;
      });
    }
    function dot(st, i, big) {
      var cls = i === current ? 'is-current' : 'is-' + st.kind;
      var inner = st.kind === 'done' && i !== current ? '✓' : String(i + 1);
      return '<span class="wf-dot ' + cls + (big ? '' : ' wf-dot-sm') + '">' + inner + '</span>';
    }
    function status(st, ro) {
      if (ro) return '';
      if (st.kind === 'done') return 'done';
      if (st.kind === 'optional') return 'optional';
      return st.missing.length + ' required left';
    }
    function nextTitle() {
      if (current + 1 < steps.length) return steps[current + 1].title;
      return reviewEl && current + 1 === steps.length ? 'Review' : '';
    }
    function headingText() {
      var h = typeof options.heading === 'function' ? options.heading() : options.heading;
      return h || '';
    }
    function startedCount(p) {
      return steps.filter(function (s, i) {
        return p.states[i].kind === 'done' || s.hasValue();
      }).length;
    }

    function renderChrome(p, ro) {
      var onReview = reviewEl && current === steps.length;
      var html = '';
      if (layout === 'step-bar') {
        html =
          '<div class="wf-head"><b>' +
          esc(headingText()) +
          '</b><span>' +
          p.doneCount +
          ' of ' +
          p.total +
          ' steps done' +
          (ro ? '' : ' · ' + p.missing.length + ' required fields left') +
          '</span></div><div class="wf-bar" role="tablist">' +
          steps
            .map(function (s, i) {
              var st = p.states[i];
              return (
                (i
                  ? '<span class="wf-line' + (p.states[i - 1].kind === 'done' ? ' is-done' : '') + '"></span>'
                  : '') +
                '<button type="button" role="tab" class="wf-stp ' +
                (i === current ? 'is-current' : 'is-' + st.kind) +
                '" data-go="' +
                i +
                '">' +
                dot(st, i, true) +
                '<b>' +
                esc(s.title) +
                '</b><small>' +
                esc(status(st, ro)) +
                '</small></button>'
              );
            })
            .join('') +
          '</div><div class="wf-mobile-step">Step ' +
          (current + 1) +
          ' of ' +
          steps.length +
          ' · ' +
          esc(steps[Math.min(current, steps.length - 1)].title) +
          '</div><div class="wf-mini"><i style="width:' +
          Math.round(((current + 1) / steps.length) * 100) +
          '%"></i></div>';
      } else if (layout === 'side-rail') {
        var started = startedCount(p);
        var pct = Math.round((started / steps.length) * 100);
        html =
          '<div class="wf-rail-head"><div class="wf-ring" style="--wf-pct:' +
          pct +
          '"><span>' +
          pct +
          '%</span></div><div><b>' +
          started +
          ' of ' +
          steps.length +
          ' started</b><small>' +
          (ro ? 'Read only' : p.missing.length + ' required left') +
          '</small></div></div><div class="wf-list">' +
          steps
            .map(function (s, i) {
              var st = p.states[i];
              var left =
                st.kind === 'todo' ? st.missing.length + ' left' : st.kind === 'done' ? 'done' : 'optional';
              return (
                '<button type="button" class="wf-item ' +
                (i === current ? 'is-current' : 'is-' + st.kind) +
                '" data-go="' +
                i +
                '">' +
                dot(st, i, true) +
                '<span class="wf-item-title">' +
                esc(s.title) +
                '</span><span class="wf-item-state">' +
                esc(ro ? '' : left) +
                '</span></button>'
              );
            })
            .join('') +
          '<button type="button" class="wf-item is-review' +
          (p.allDone ? ' is-ready' : '') +
          '" data-act="review"><span class="wf-dot is-review">✓</span><span class="wf-item-title">Review &amp; save</span><span class="wf-item-state">' +
          (ro ? '' : p.allDone ? 'ready' : 'locked') +
          '</span></button></div><div class="wf-mobile-step">Step ' +
          (current + 1) +
          ' of ' +
          steps.length +
          ' · ' +
          esc(steps[Math.min(current, steps.length - 1)].title) +
          '</div>';
      } else {
        var title = onReview ? 'Review' : steps[current].title;
        html =
          '<div class="wf-progress-top"><b>' +
          (onReview ? 'Review before you save' : 'Step ' + (current + 1) + ' of ' + steps.length + ' · ' + esc(title)) +
          '</b><span>' +
          (nextTitle() ? 'Next: ' + esc(nextTitle()) : '') +
          '</span></div><div class="wf-track"><i style="width:' +
          p.percent +
          '%"></i></div><div class="wf-dots">' +
          steps
            .map(function (s, i) {
              return (
                '<button type="button" class="wf-dotbtn" data-go="' +
                i +
                '" title="' +
                esc(s.title) +
                '">' +
                dot(p.states[i], i, false) +
                '</button>'
              );
            })
            .join('') +
          '<button type="button" class="wf-dotbtn" data-go="' +
          steps.length +
          '" title="Review"><span class="wf-dot wf-dot-sm is-review' +
          (onReview ? ' is-current' : '') +
          '">✓</span></button></div>';
      }
      chrome.innerHTML = html;
    }

    function renderMiss(p, ro) {
      if (!missBox) return;
      if (ro) {
        missBox.hidden = true;
        return;
      }
      missBox.hidden = false;
      missBox.className = 'wf-miss' + (p.allDone ? ' is-ok' : '');
      if (p.allDone) {
        missBox.innerHTML = '<b>Everything required is filled.</b> You can save now.';
        return;
      }
      var groups = [];
      p.missing.forEach(function (m) {
        var g = groups.filter(function (x) {
          return x.step === m.step;
        })[0];
        if (!g) groups.push((g = { step: m.step, title: m.title, items: [] }));
        g.items.push(m);
      });
      missBox.innerHTML =
        '<b>Still missing before you can save (' +
        p.missing.length +
        ')</b><div class="wf-miss-list">' +
        groups
          .map(function (g) {
            return (
              esc(g.title) +
              ': ' +
              g.items
                .map(function (m) {
                  return (
                    '<button type="button" class="wf-jump" data-go="' +
                    g.step +
                    '" data-focus="' +
                    esc(m.focus || '') +
                    '">' +
                    esc(m.label) +
                    '</button>'
                  );
                })
                .join(', ')
            );
          })
          .join(' · ') +
        '</div>';
    }

    function renderSummary(p, ro) {
      if (!summaryEl) return;
      var custom = '';
      try {
        custom = options.summaryHtml ? options.summaryHtml() || '' : '';
      } catch (e) {
        custom = '';
      }
      if (custom) {
        summaryEl.innerHTML = '<div class="wf-sum-title">' + esc(options.summaryTitle || 'JOB SUMMARY') + '</div>' + custom;
        return;
      }
      summaryEl.innerHTML =
        '<div class="wf-sum-title">SUMMARY</div><ul class="wf-sum-list">' +
        steps
          .map(function (s, i) {
            var st = p.states[i];
            return (
              '<li class="is-' +
              st.kind +
              '"><button type="button" data-go="' +
              i +
              '">' +
              esc(s.title) +
              '</button><small>' +
              esc(ro ? '' : status(st, ro)) +
              '</small></li>'
            );
          })
          .join('') +
        '</ul>';
    }

    function renderReview(p) {
      if (!reviewEl) return;
      var blocks = steps
        .map(function (s, i) {
          var rows = (s.reviewRows ? s.reviewRows() : []).concat(controls(s.el)
            .filter(isVisible)
            .map(function (c) {
              return { label: labelOf(c), value: shownValue(c) };
            }))
            .filter(function (r) {
              return r.label && r.value;
            });
          var st = p.states[i];
          return (
            '<div class="wf-rev-block is-' +
            st.kind +
            '"><div class="wf-rev-head"><b>' +
            esc(s.title) +
            '</b><button type="button" class="wf-link" data-go="' +
            i +
            '">Edit</button></div>' +
            (rows.length
              ? '<dl>' +
                rows
                  .map(function (r) {
                    return '<dt>' + esc(r.label) + '</dt><dd>' + esc(r.value) + '</dd>';
                  })
                  .join('') +
                '</dl>'
              : '<p class="wf-rev-empty">Nothing entered.</p>') +
            (st.missing.length
              ? '<p class="wf-rev-miss">Missing: ' +
                esc(
                  st.missing
                    .map(function (m) {
                      return m.label;
                    })
                    .join(', '),
                ) +
                '</p>'
              : '') +
            '</div>'
          );
        })
        .join('');
      reviewEl.innerHTML =
        '<header class="ds-head"><h5>REVIEW</h5></header><div class="jc-sec-body wf-review-body">' +
        blocks +
        '</div>';
    }

    function renderFooter(p, ro) {
      var last = current >= totalViews - 1;
      var draft = dk() && !ro && options.draftButton !== false;
      var back =
        '<button type="button" class="wf-btn" data-act="back"' +
        (current === 0 ? ' disabled' : '') +
        '>← Back</button>';
      var saveBtn = draft ? '<button type="button" class="wf-btn" data-act="draft">Save draft</button>' : '';
      var saved = savedAt ? '<span class="wf-foot-note">Saved ' + esc(savedAt) + '</span>' : '';
      var nxt = nextTitle();
      var nextBtn = last
        ? ''
        : '<button type="button" class="wf-btn wf-btn-pri" data-act="next">' +
          (layout === 'step-bar' && nxt ? 'Next: ' + esc(nxt) + ' →' : 'Next →') +
          '</button>';
      var hint =
        layout === 'focus' && !last ? '<span class="wf-foot-note">Press Enter to go next</span>' : '';
      var lastNote =
        last && !ro
          ? '<span class="wf-foot-note">' +
            (p.allDone ? 'All steps are green. Use the save button below.' : esc(leftText(p.missing.length)) + ' before you can save') +
            '</span>'
          : '';
      if (layout === 'side-rail') {
        footer.innerHTML = '<span class="wf-foot-gap"></span>' + saveBtn + saved + back + nextBtn + lastNote;
      } else {
        footer.innerHTML = back + saveBtn + saved + hint + '<span class="wf-foot-gap"></span>' + lastNote + nextBtn;
      }
    }

    // Every required field says so, and an empty one is amber, so nobody has to hunt for them.
    function markRequired(p) {
      steps.forEach(function (s, i) {
        s.rules.forEach(function (rule) {
          var node = rule.focus && doc.getElementById(rule.focus);
          var field = node && node.closest('.field');
          if (!field) return;
          var failing = p.states[i].missing.indexOf(rule) !== -1;
          field.classList.toggle('wf-req', true);
          field.classList.toggle('wf-empty', failing);
          if (!field.querySelector('.wf-reqtag')) {
            var label = field.querySelector('label');
            // a label that already carries a red star needs no second marker
            if (label && label.textContent.indexOf('*') === -1)
              field.insertAdjacentHTML('afterbegin', '<span class="wf-reqtag">* required</span>');
          }
        });
      });
    }
    function numberHeads() {
      steps.forEach(function (s, i) {
        if (!s.head) return;
        s.head.textContent = layout === 'focus' ? s.title.toUpperCase() : i + 1 + ' · ' + s.title.toUpperCase();
      });
    }

    function showCurrent() {
      Array.prototype.slice.call(stage.children).forEach(function (v) {
        v.hidden = Number(v.dataset.wfIndex) !== current;
      });
    }
    function finals() {
      var f = options.finalButtons;
      if (typeof f === 'function') {
        try {
          f = f();
        } catch (e) {
          f = [];
        }
      }
      return f || [];
    }
    function holdFinalButtons(p, ro) {
      finals().forEach(function (b) {
        if (!b) return;
        var hold = !ro && !p.allDone;
        if (hold) {
          if (!b.dataset.wfHeld) {
            b.dataset.wfHeld = '1';
            b.dataset.wfWasDisabled = b.disabled ? '1' : '';
          }
          b.disabled = true;
          b.title = 'Finish every step first: ' + leftText(p.missing.length);
        } else if (b.dataset.wfHeld) {
          b.disabled = b.dataset.wfWasDisabled === '1';
          b.title = '';
          delete b.dataset.wfHeld;
          delete b.dataset.wfWasDisabled;
        }
      });
    }

    var lastSig = '';
    function refresh(force) {
      if (destroyed) return;
      if (options.active && !options.active()) return;
      var ro = readOnly();
      var p = progress(steps);
      var sig = JSON.stringify([
        current,
        ro,
        savedAt,
        p.states.map(function (s) {
          return s.kind + s.missing.length;
        }),
        steps.map(function (s) {
          return controls(s.el).map(shownValue).join('|');
        }),
        options.summaryHtml ? 1 : 0,
      ]);
      holdFinalButtons(p, ro);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      wrap.classList.toggle('is-readonly', ro);
      showCurrent();
      numberHeads();
      markRequired(p);
      renderChrome(p, ro);
      renderMiss(p, ro);
      renderSummary(p, ro);
      if (reviewEl && current === steps.length) renderReview(p);
      renderFooter(p, ro);
    }

    function goTo(index, focusId) {
      if (index < 0 || index >= totalViews) return;
      current = index;
      lastSig = '';
      refresh(true);
      var target = focusId && doc.getElementById(focusId);
      if (!target && index < steps.length) target = controls(steps[index].el).filter(isVisible)[0];
      if (target && typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: false });
        } catch (e) {
          /* element may be hidden */
        }
      }
      if (wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function collectDraft() {
      var data = {};
      controls(host).forEach(function (c) {
        if (!c.id || c.disabled || c.readOnly) return;
        data[c.id] = c.type === 'checkbox' ? c.checked : c.value;
      });
      return data;
    }
    function applyDraft(data) {
      Object.keys(data).forEach(function (id) {
        var c = doc.getElementById(id);
        if (!c) return;
        if (c.type === 'checkbox') c.checked = !!data[id];
        else c.value = data[id];
        c.dispatchEvent(new win.Event('input', { bubbles: true }));
        c.dispatchEvent(new win.Event('change', { bubbles: true }));
      });
    }
    function showDraftBanner() {
      if (!dk()) {
        draftBanner.hidden = true;
        return;
      }
      var d = readDraft(dk());
      if (!d || !d.data || readOnly()) {
        draftBanner.hidden = true;
        return;
      }
      draftBanner.hidden = false;
      draftBanner.innerHTML =
        '<span>A draft saved on this device at <b>' +
        esc(PortalDate.dateTime(d.savedAt)) +
        '</b> is available.</span><button type="button" class="wf-btn" data-act="restore">Restore draft</button><button type="button" class="wf-link" data-act="discard">Discard</button>';
    }
    function notice(text) {
      var n = el('div', 'wf-toast', esc(text));
      wrap.appendChild(n);
      win.setTimeout(function () {
        n.remove();
      }, 2600);
    }

    function onClick(event) {
      var t = event.target.closest('[data-go],[data-act]');
      if (!t || !wrap.contains(t)) return;
      if (t.dataset.go !== undefined) {
        event.preventDefault();
        goTo(Number(t.dataset.go), t.dataset.focus || '');
        return;
      }
      var act = t.dataset.act;
      if (act === 'next') goTo(current + 1);
      else if (act === 'back') goTo(current - 1);
      else if (act === 'review') {
        var p = progress(steps);
        if (p.allDone) {
          var b = finals()[0];
          if (b && b.focus) {
            b.scrollIntoView({ block: 'center', behavior: 'smooth' });
            b.focus();
          }
        } else goTo(p.missing[0].step, p.missing[0].focus);
      } else if (act === 'draft') {
        var ok = writeDraft(dk(), { savedAt: Date.now(), data: collectDraft() });
        savedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        notice(ok ? 'Draft saved on this device.' : 'This browser would not keep the draft.');
        showDraftBanner();
        lastSig = '';
        refresh(true);
      } else if (act === 'restore') {
        var d = readDraft(dk());
        if (d && d.data) applyDraft(d.data);
        draftBanner.hidden = true;
        lastSig = '';
        refresh(true);
        notice('Draft restored.');
      } else if (act === 'discard') {
        removeDraft(dk());
        draftBanner.hidden = true;
      }
    }
    wrap.addEventListener('click', onClick);

    function onKey(event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      if (event.target.tagName === 'BUTTON' || readOnly()) return;
      if (current < totalViews - 1 && layout === 'focus') {
        event.preventDefault();
        goTo(current + 1);
      }
    }
    wrap.addEventListener('keydown', onKey);

    var form = host.closest('form');
    function onSubmit(event) {
      if (readOnly()) return;
      var p = progress(steps);
      if (p.allDone) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var m = p.missing[0];
      goTo(m.step, m.focus);
      notice('Finish this step first: ' + m.label + '.');
    }
    if (form) form.addEventListener('submit', onSubmit, true);

    var schedule = null;
    function queue() {
      if (schedule) return;
      schedule = win.requestAnimationFrame(function () {
        schedule = null;
        refresh();
      });
    }
    host.addEventListener('input', queue);
    host.addEventListener('change', queue);
    // Values the portal sets from code (model lookup, branch lookup) do not raise input events.
    var gone = 0;
    var timer = win.setInterval(function () {
      if (!doc.body.contains(wrap)) {
        if (++gone > 10) {
          destroyed = true;
          win.clearInterval(timer);
        }
        return;
      }
      gone = 0;
      refresh();
    }, 700);

    showDraftBanner();
    refresh(true);

    return {
      layout: layout,
      refresh: function () {
        lastSig = '';
        refresh(true);
      },
      goTo: goTo,
      progress: function () {
        return progress(steps);
      },
      clearDraft: function () {
        if (dk()) removeDraft(dk());
        draftBanner.hidden = true;
        savedAt = null;
      },
      reopen: function () {
        current = 0;
        lastSig = '';
        savedAt = null;
        showDraftBanner();
        refresh(true);
      },
      reset: function () {
        current = 0;
        lastSig = '';
        refresh(true);
      },
      destroy: function () {
        destroyed = true;
        win.clearInterval(timer);
        wrap.removeEventListener('click', onClick);
        wrap.removeEventListener('keydown', onKey);
        host.removeEventListener('input', queue);
        host.removeEventListener('change', queue);
        if (form) form.removeEventListener('submit', onSubmit, true);
        finals().forEach(function (b) {
          if (b && b.dataset.wfHeld) {
            b.disabled = b.dataset.wfWasDisabled === '1';
            b.title = '';
            delete b.dataset.wfHeld;
            delete b.dataset.wfWasDisabled;
          }
        });
        steps.forEach(function (s) {
          s.el.hidden = false;
          s.el.classList.remove('wf-step');
          delete s.el.dataset.wfIndex;
          if (s.head) s.head.textContent = s.headText;
          s.el.querySelectorAll('.wf-reqtag').forEach(function (n) {
            n.remove();
          });
          s.el.querySelectorAll('.wf-req').forEach(function (n) {
            n.classList.remove('wf-req', 'wf-empty');
          });
          if (wrap.parentNode) wrap.parentNode.insertBefore(s.el, wrap);
        });
        wrap.remove();
        if (typeof options.onDestroy === 'function') options.onDestroy();
      },
    };
  }

  pure.attach = attach;
  return pure;
});
