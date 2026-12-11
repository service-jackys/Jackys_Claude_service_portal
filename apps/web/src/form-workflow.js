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
   *   steps         [{ key, title, el, rules, hint }]  el is an existing element
   *   finalButtons  [element]  held off until every step is green
   *   draftKey      string     where Save draft keeps the values on this device ('' = no drafts)
   *   summaryHtml   () => html  extra block in the focus summary card (optional)
   *   active        () => boolean  false while the form is not on screen (stops the refresh)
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
        hint: s.hint || '',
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
    var wrap = el('div', 'wf wf-' + layout);
    var chrome = el('div', 'wf-chrome');
    var stage = el('div', 'wf-stage');
    var footer = el('div', 'wf-footer');
    var draftBanner = el('div', 'wf-draft-banner');
    draftBanner.hidden = true;

    // Move the existing step elements into the stage; put the wrapper where they were.
    var first = steps[0].el;
    first.parentNode.insertBefore(wrap, first);
    wrap.appendChild(draftBanner);
    wrap.appendChild(chrome);
    wrap.appendChild(stage);
    wrap.appendChild(footer);
    steps.forEach(function (s, i) {
      s.el.classList.add('wf-step');
      s.el.dataset.wfIndex = String(i);
      stage.appendChild(s.el);
    });
    // Anything else that lived between the sections (hidden wrappers) stays with its section.

    var reviewEl = null;
    if (layout === 'focus') {
      reviewEl = el('section', 'wf-step wf-review');
      reviewEl.dataset.wfIndex = String(steps.length);
      stage.appendChild(reviewEl);
    }
    var totalViews = steps.length + (reviewEl ? 1 : 0);

    var summaryEl = null;
    if (layout === 'focus') {
      summaryEl = el('aside', 'wf-summary');
      wrap.insertBefore(summaryEl, footer);
      wrap.classList.add('wf-has-summary');
    }

    function readOnly() {
      var all = controls(host).filter(isVisible);
      if (!all.length) return false;
      return all.every(function (c) {
        return c.disabled || c.readOnly;
      });
    }

    function stateClass(kind, i) {
      if (i === current) return 'is-current';
      return 'is-' + kind;
    }

    function rail(p, ro) {
      var items = steps
        .map(function (s, i) {
          var st = p.states[i];
          var sub = ro
            ? 'View'
            : st.kind === 'done'
              ? 'Done'
              : st.kind === 'optional'
                ? 'Optional'
                : leftText(st.missing.length);
          return (
            '<button type="button" class="wf-item ' +
            stateClass(st.kind, i) +
            '" data-go="' +
            i +
            '"><span class="wf-dot">' +
            (st.kind === 'done' && i !== current ? '✓' : i + 1) +
            '</span><span class="wf-item-text"><b>' +
            esc(s.title) +
            '</b><small>' +
            esc(sub) +
            '</small></span></button>'
          );
        })
        .join('');
      return items;
    }

    function renderChrome(p, ro) {
      var html = '';
      var title = steps[Math.min(current, steps.length - 1)].title;
      var onReview = reviewEl && current === steps.length;
      var stepText = onReview
        ? 'Review before you save'
        : 'Step ' + (current + 1) + ' of ' + steps.length + ' · ' + title;
      if (layout === 'step-bar') {
        html =
          '<div class="wf-bar" role="tablist">' +
          steps
            .map(function (s, i) {
              var st = p.states[i];
              var sub = ro
                ? ''
                : st.kind === 'todo'
                  ? '<small>' + esc(leftText(st.missing.length)) + '</small>'
                  : st.kind === 'optional'
                    ? '<small>Optional</small>'
                    : '<small>Done</small>';
              return (
                (i ? '<span class="wf-line ' + (p.states[i - 1].kind === 'done' ? 'is-done' : '') + '"></span>' : '') +
                '<button type="button" role="tab" class="wf-item ' +
                stateClass(st.kind, i) +
                '" data-go="' +
                i +
                '"><span class="wf-dot">' +
                (st.kind === 'done' && i !== current ? '✓' : i + 1) +
                '</span><span class="wf-item-text"><b>' +
                esc(s.title) +
                '</b>' +
                sub +
                '</span></button>'
              );
            })
            .join('') +
          '</div><div class="wf-mobile-step">' +
          esc(stepText) +
          '</div>';
      } else if (layout === 'side-rail') {
        var pct = p.percent;
        var ring =
          '<div class="wf-ring" style="--wf-pct:' +
          pct +
          '"><span>' +
          p.doneCount +
          '/' +
          p.total +
          '</span></div>';
        var missingBox = '';
        if (!ro) {
          missingBox = p.allDone
            ? '<div class="wf-miss is-ok"><b>Everything required is filled.</b><span>You can save now.</span></div>'
            : '<div class="wf-miss"><b>Still missing before you can save</b><ul>' +
              p.missing
                .slice(0, 6)
                .map(function (m) {
                  return (
                    '<li><button type="button" class="wf-jump" data-go="' +
                    m.step +
                    '" data-focus="' +
                    esc(m.focus || '') +
                    '">' +
                    esc(m.label) +
                    ' <small>' +
                    esc(m.title) +
                    '</small></button></li>'
                  );
                })
                .join('') +
              (p.missing.length > 6 ? '<li class="wf-more">+ ' + (p.missing.length - 6) + ' more</li>' : '') +
              '</ul></div>';
        }
        html =
          '<div class="wf-rail-head">' +
          ring +
          '<div><b>' +
          (ro ? 'Read only' : 'Progress') +
          '</b><small>' +
          (ro ? 'This record is locked' : p.doneCount + ' of ' + p.total + ' steps done') +
          '</small></div></div><div class="wf-list">' +
          rail(p, ro) +
          '</div>' +
          missingBox +
          '<div class="wf-mobile-step">' +
          esc(stepText) +
          '</div>';
      } else {
        html =
          '<div class="wf-progress"><div class="wf-progress-top"><b>' +
          esc(stepText) +
          '</b><span>' +
          p.percent +
          '% done</span></div><div class="wf-track"><i style="width:' +
          p.percent +
          '%"></i></div><div class="wf-chips">' +
          steps
            .map(function (s, i) {
              return (
                '<button type="button" class="wf-chip ' +
                stateClass(p.states[i].kind, i) +
                '" data-go="' +
                i +
                '">' +
                esc(s.title) +
                '</button>'
              );
            })
            .join('') +
          (reviewEl
            ? '<button type="button" class="wf-chip ' +
              (onReview ? 'is-current' : '') +
              '" data-go="' +
              steps.length +
              '">Review</button>'
            : '') +
          '</div></div>';
      }
      chrome.innerHTML = html;
    }

    function renderSummary(p, ro) {
      if (!summaryEl) return;
      var rows = steps
        .map(function (s, i) {
          var st = p.states[i];
          var mark = st.kind === 'done' ? '✓' : st.kind === 'optional' ? '–' : '!';
          return (
            '<li class="is-' +
            st.kind +
            '"><span class="wf-sum-mark">' +
            mark +
            '</span><button type="button" data-go="' +
            i +
            '">' +
            esc(s.title) +
            '</button><small>' +
            esc(ro ? '' : st.kind === 'todo' ? leftText(st.missing.length) : st.kind === 'done' ? 'Done' : 'Optional') +
            '</small></li>'
          );
        })
        .join('');
      var extra = '';
      try {
        extra = options.summaryHtml ? options.summaryHtml() || '' : '';
      } catch (e) {
        extra = '';
      }
      summaryEl.innerHTML =
        '<h5>Summary</h5><ul class="wf-sum-list">' +
        rows +
        '</ul>' +
        (extra ? '<div class="wf-sum-extra">' + extra + '</div>' : '');
    }

    function renderReview(p) {
      if (!reviewEl) return;
      var blocks = steps
        .map(function (s, i) {
          var rows = controls(s.el)
            .filter(isVisible)
            .map(function (c) {
              return { label: labelOf(c), value: shownValue(c) };
            })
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
        '<header class="ds-head"><h5>Review</h5></header><div class="jc-sec-body wf-review-body">' +
        blocks +
        '</div>';
    }

    function renderFooter(p, ro) {
      var last = current >= totalViews - 1;
      var draft = dk() && !ro;
      footer.innerHTML =
        '<button type="button" class="button button-outline" data-act="back"' +
        (current === 0 ? ' disabled' : '') +
        '>Back</button><span class="wf-foot-gap"></span>' +
        (draft ? '<button type="button" class="button button-outline" data-act="draft">Save draft</button>' : '') +
        (last
          ? ro
            ? ''
            : '<span class="wf-foot-note">' +
              (p.allDone ? 'All steps are green. Use the save button below.' : esc(leftText(p.missing.length)) + ' before you can save') +
              '</span>'
          : '<button type="button" class="button button-primary" data-act="next">Next</button>');
    }

    function holdFinalButtons(p, ro) {
      (options.finalButtons || []).forEach(function (b) {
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

    function showCurrent() {
      var views = Array.prototype.slice.call(stage.children);
      views.forEach(function (v) {
        var index = Number(v.dataset.wfIndex);
        v.hidden = index !== current;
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
        p.states.map(function (s) {
          return s.kind + s.missing.length;
        }),
        steps.map(function (s) {
          return controls(s.el).map(shownValue).join('|');
        }),
      ]);
      holdFinalButtons(p, ro);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      wrap.classList.toggle('is-readonly', ro);
      showCurrent();
      renderChrome(p, ro);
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
      var top = wrap.getBoundingClientRect().top;
      if (top < 0) wrap.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
      var when = new Date(d.savedAt);
      draftBanner.hidden = false;
      draftBanner.innerHTML =
        '<span>A draft saved on this device at <b>' +
        esc(when.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
        '</b> is available.</span><button type="button" class="button button-outline" data-act="restore">Restore draft</button><button type="button" class="wf-link" data-act="discard">Discard</button>';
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
      else if (act === 'draft') {
        var ok = writeDraft(dk(), { savedAt: Date.now(), data: collectDraft() });
        notice(ok ? 'Draft saved on this device.' : 'This browser would not keep the draft.');
        showDraftBanner();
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

    // Enter on a field moves to the next step (focus layout) instead of submitting half a form.
    function onKey(event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      if (event.target.tagName === 'BUTTON' || readOnly()) return;
      if (current < totalViews - 1 && layout === 'focus') {
        event.preventDefault();
        goTo(current + 1);
      }
    }
    wrap.addEventListener('keydown', onKey);

    // A submit that slips past a disabled button (Enter in a field) is stopped and sent to the gap.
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
    var timer = win.setInterval(function () {
      if (!doc.body.contains(wrap)) return;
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
      },
      reopen: function () {
        current = 0;
        lastSig = '';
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
        (options.finalButtons || []).forEach(function (b) {
          if (b && b.dataset.wfHeld) {
            b.disabled = b.dataset.wfWasDisabled === '1';
            b.title = '';
            delete b.dataset.wfHeld;
            delete b.dataset.wfWasDisabled;
          }
        });
        // Put the steps back where they were and show them all again.
        steps.forEach(function (s) {
          s.el.hidden = false;
          s.el.classList.remove('wf-step');
          delete s.el.dataset.wfIndex;
          wrap.parentNode.insertBefore(s.el, wrap);
        });
        wrap.remove();
      },
    };
  }

  pure.attach = attach;
  return pure;
});
