/* Weekly ROI (Results / Objectives / Issues-Innovation) -- pure logic and email
 * markup shared by the Tasks tab and the Service Revenue Reports pill. No DOM,
 * no network: everything here takes plain data in and returns plain data or
 * strings out, so it can be unit-tested in Node (tests/unit/roi-core.test.ts).
 *
 * Dates are YYYY-MM-DD strings in the Dubai calendar (UTC+4, no daylight
 * saving); weeks are company weeks (Monday to Sunday, 1 January in week 1) and a ROI is dated on the
 * Friday of its week, as in the existing "Weekly ROI: Week 40 02-OCT-2026" mails.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JdRoi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var MONTH_NAMES = [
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
  var STATUS_LABELS = {
    not_started: 'Not Started',
    in_progress: 'In Progress',
    on_hold: 'On Hold',
    completed: 'Completed',
  };
  var PRIORITY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
  var KIND_LABELS = { task: 'Task', issue: 'Issue', innovation: 'Innovation', request: 'Request' };
  var PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
  var STATUS_RANK = { in_progress: 0, on_hold: 1, not_started: 2, completed: 3 };

  // ------------------------------------------------------------------ dates
  function parseDay(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
    if (!m) throw new Error('Not a YYYY-MM-DD date: ' + day);
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function dayString(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  function addDays(day, n) {
    return dayString(parseDay(day) + n * 86400000);
  }
  function daysBetween(a, b) {
    return Math.round((parseDay(b) - parseDay(a)) / 86400000);
  }
  // Today (or any instant) as a Dubai calendar day.
  function dubaiDay(instant) {
    var ms = instant instanceof Date ? instant.getTime() : new Date(instant).getTime();
    return dayString(ms + 4 * 3600000);
  }

  // Company week: Monday to Sunday, and the week holding 1 January is week 1 of
  // that year. The revenue workbook numbers weeks the same way (WEEKNUM, Monday).
  function mondayOf(ms) {
    return ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
  }
  // { year, week, start (Mon), end (Sun), friday } of the week holding `day`.
  function weekOf(day) {
    var monday = mondayOf(parseDay(day));
    var year = new Date(monday + 6 * 86400000).getUTCFullYear();
    var week = 1 + Math.round((monday - mondayOf(Date.UTC(year, 0, 1))) / (7 * 86400000));
    return {
      year: year,
      week: week,
      start: dayString(monday),
      end: dayString(monday + 6 * 86400000),
      friday: dayString(monday + 4 * 86400000),
    };
  }
  // The Monday-to-Sunday range of week `week` in `year`.
  function weekRange(year, week) {
    return weekOf(dayString(mondayOf(Date.UTC(year, 0, 1)) + (week - 1) * 7 * 86400000));
  }
  function shiftWeek(day, weeks) {
    return weekOf(addDays(day, weeks * 7));
  }

  // 2026-10-02 -> 02/10/2026
  function formatRoiDate(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(day || '');
  }
  function formatShortDate(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
    return m ? m[3] + '/' + m[2] : '';
  }

  // ----------------------------------------------------------- task grouping
  function bySort(a, b) {
    return (
      (STATUS_RANK[a.status] || 0) - (STATUS_RANK[b.status] || 0) ||
      (PRIORITY_RANK[a.priority] == null ? 2 : PRIORITY_RANK[a.priority]) -
        (PRIORITY_RANK[b.priority] == null ? 2 : PRIORITY_RANK[b.priority]) ||
      (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') ||
      Number(a.sortOrder || 0) - Number(b.sortOrder || 0)
    );
  }

  // Splits a user's tasks into the three ROI sections for one ISO week.
  //  results    -- tasks completed inside the week
  //  objectives -- open tasks that have started by the end of the week
  //  issues     -- open issues, innovations and requests
  function groupForWeek(tasks, week) {
    var results = [];
    var objectives = [];
    var issues = [];
    (tasks || []).forEach(function (task) {
      if (task.archivedAt) return; // archived tasks never appear in an ROI
      var kind = task.kind || 'task';
      if (kind !== 'task') {
        if (task.status !== 'completed') issues.push(task);
        return;
      }
      if (task.status === 'completed') {
        var done = task.completedAt ? dubaiDay(task.completedAt) : null;
        // Every completed, un-archived task is a Result until it is archived;
        // only tasks finished after this week ended are left out of it.
        if (!done || done <= week.end) results.push(task);
        return;
      }
      if (!task.startDate || task.startDate <= week.end) objectives.push(task);
    });
    results.sort(function (a, b) {
      return String(a.completedAt).localeCompare(String(b.completedAt));
    });
    objectives.sort(bySort);
    issues.sort(bySort);
    return { results: results, objectives: objectives, issues: issues };
  }

  // ------------------------------------------------------------ budget maths
  // The budget is monthly, so a week's share is pro-rated by the calendar days
  // the week spends inside that month. `weeks` is [{ key, week, actual, jobs, qty }].
  function weeklyBudget(monthBudget, year, month, weeks) {
    var first = year + '-' + String(month).padStart(2, '0') + '-01';
    var daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    var last =
      year + '-' + String(month).padStart(2, '0') + '-' + String(daysInMonth).padStart(2, '0');
    return (weeks || []).map(function (w) {
      var range = weekRange(year, Number(w.week));
      var from = range.start < first ? first : range.start;
      var to = range.end > last ? last : range.end;
      var days = Math.max(0, daysBetween(from, to) + 1);
      var budget = (Number(monthBudget) || 0) * (days / daysInMonth);
      // The last days of December belong to next year's week 1.
      var spill = range.year !== year;
      return {
        week: Number(w.week),
        label: spill
          ? 'W1 (' + formatShortDate(from) + '\u2013' + formatShortDate(to) + ')'
          : 'W' + Number(w.week),
        spill: spill,
        from: from,
        to: to,
        days: days,
        budget: budget,
        actual: Number(w.actual) || 0,
        jobs: Number(w.jobs) || 0,
        qty: Number(w.qty) || 0,
        variance: (Number(w.actual) || 0) - budget,
        achievement: budget ? ((Number(w.actual) || 0) / budget) * 100 : null,
      };
    });
  }

  // ------------------------------------------------------------- html helpers
  var NAVY = '#12305c';
  var INK = '#1f2933';
  var MUTED = '#667085';
  var LINE = '#e4e7ec';
  var GREEN = '#15803d';
  var RED = '#b42318';
  var FONT = "font-family:'Segoe UI',Calibri,Arial,Helvetica,sans-serif;";

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function nl2br(value) {
    return esc(value).replace(/\r?\n/g, '<br>');
  }
  function money(value) {
    return Math.round(Number(value) || 0).toLocaleString('en-US');
  }
  function pct(part, whole) {
    return whole ? ((part / whole) * 100).toFixed(1) + '%' : '--';
  }

  // Section heading: a light tint with a thin accent edge and dark text.
  var BAND_TINTS = {
    '#15803d': ['#eaf6ee', '#14532d'],
    '#1d5fa8': ['#eaf1fa', '#12305c'],
    '#b45309': ['#fdf3e3', '#7c2d12'],
    '#0f766e': ['#e6f5f3', '#134e4a'],
  };
  function band(title, color) {
    var tint = BAND_TINTS[color] || ['#f1f5f9', '#1f2933'];
    return (
      '<tr><td align="left" style="padding:20px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="' +
      tint[0] +
      '" style="background:' +
      tint[0] +
      ';border-left:3px solid ' +
      color +
      ';padding:7px 12px;' +
      FONT +
      'font-size:12px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;color:' +
      tint[1] +
      ';">' +
      esc(title) +
      '</td></tr></table></td></tr>'
    );
  }
  // Wraps table rows (already <tr>..</tr>) in the standard content table.
  function wrap(inner) {
    return (
      '<tr><td align="left" style="padding:4px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;' +
      FONT +
      'font-size:12px;color:' +
      INK +
      ';">' +
      inner +
      '</table></td></tr>'
    );
  }
  function td(content, opts) {
    opts = opts || {};
    return (
      '<td' +
      ' align="' +
      (opts.align || 'left') +
      '"' +
      (opts.width ? ' width="' + opts.width + '"' : '') +
      ' valign="top" style="padding:8px ' +
      (opts.align === 'right' ? '0 8px 12px' : '8px 8px 0') +
      ';border-bottom:1px dotted #cfd6df;' +
      (opts.style || '') +
      '">' +
      content +
      '</td>'
    );
  }
  function th(label, opts) {
    return td(esc(label), {
      align: opts && opts.align,
      width: opts && opts.width,
      style:
        ((opts && opts.style) || '') +
        'color:' +
        MUTED +
        ';font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:600;border-bottom:1px solid #d5dbe3;',
    });
  }
  function kpi(label, value, width) {
    return (
      '<td width="' +
      (width || '33%') +
      '" valign="top" style="padding:0 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fc;border:1px solid ' +
      LINE +
      ';border-top:2px solid #9db8d9;"><tr><td align="left" style="padding:9px 10px;' +
      FONT +
      '"><div style="font-size:10px;letter-spacing:.6px;text-transform:uppercase;color:' +
      MUTED +
      ';">' +
      esc(label) +
      '</div><div style="font-size:16px;font-weight:600;color:' +
      NAVY +
      ';padding-top:3px;">' +
      esc(value) +
      '</div></td></tr></table></td>'
    );
  }
  function note(html) {
    return (
      '<tr><td align="left" style="padding:8px 28px 0;' +
      FONT +
      'font-size:12px;line-height:1.55;color:' +
      INK +
      ';">' +
      html +
      '</td></tr>'
    );
  }
  function pill(text, color, bg) {
    return (
      '<span style="display:inline-block;padding:1px 8px;border-radius:10px;font-size:10px;font-weight:600;white-space:nowrap;color:' +
      color +
      ';background:' +
      bg +
      ';">' +
      esc(text).replace(/ /g, '&nbsp;') +
      '</span>'
    );
  }
  function statusPill(status) {
    var label = STATUS_LABELS[status] || status;
    if (status === 'completed') return pill(label, '#116530', '#dcfce7');
    if (status === 'in_progress') return pill(label, '#1d4ed8', '#dbeafe');
    if (status === 'on_hold') return pill(label, '#92400e', '#fef3c7');
    return pill(label, '#475467', '#eef1f5');
  }

  function priorityPill(priority) {
    var label = PRIORITY_LABELS[priority] || priority;
    if (priority === 'urgent') return pill(label, '#b42318', '#fee4e2');
    if (priority === 'high') return pill(label, '#b54708', '#fef0c7');
    if (priority === 'low') return pill(label, '#475467', '#eef1f5');
    return pill(label, '#1d5fa8', '#dbeafe');
  }

  // ------------------------------------------------------ the three sections
  function resultRows(results) {
    if (!results.length) {
      return note('<span style="color:' + MUTED + ';">No completed tasks to report.</span>');
    }
    return wrap(
      '<tr>' +
        th('Task Description', { width: '25%' }) +
        th('Priority', { width: '70' }) +
        th('Status', { width: '104' }) +
        th('%', { align: 'right', width: '52' }) +
        th('Remarks / Next Action', { style: 'padding-left:16px;' }) +
        '</tr>' +
        results
          .map(function (t) {
            return (
              '<tr>' +
              td('<span style="font-weight:600;">' + nl2br(t.title) + '</span>') +
              td(priorityPill(t.priority)) +
              td(statusPill(t.status)) +
              td(esc(t.percentComplete) + '%', { align: 'right', style: 'white-space:nowrap;' }) +
              td(nl2br(t.remarks || ''), { style: 'padding-left:16px;' }) +
              '</tr>'
            );
          })
          .join(''),
    );
  }

  function objectiveRows(objectives) {
    if (!objectives.length) {
      return note('<span style="color:' + MUTED + ';">No open objectives.</span>');
    }
    return wrap(
      '<tr>' +
        th('Task Description', { width: '25%' }) +
        th('Priority', { width: '70' }) +
        th('Target', { width: '92' }) +
        th('Status', { width: '104' }) +
        th('Due', { width: '58' }) +
        th('Next Action') +
        '</tr>' +
        objectives
          .map(function (t) {
            return (
              '<tr>' +
              td('<span style="font-weight:600;">' + nl2br(t.title) + '</span>') +
              td(priorityPill(t.priority)) +
              td(esc(t.percentComplete) + '% &rarr; 100%', { style: 'white-space:nowrap;' }) +
              td(statusPill(t.status)) +
              td(esc(t.dueDate ? formatShortDate(t.dueDate) : ''), {
                style: 'white-space:nowrap;',
              }) +
              td(nl2br(t.remarks || '')) +
              '</tr>'
            );
          })
          .join(''),
    );
  }

  function issueRows(issues) {
    if (!issues.length) {
      return note('<span style="color:' + MUTED + ';">Nothing to report this week.</span>');
    }
    return wrap(
      issues
        .map(function (t) {
          return (
            '<tr>' +
            td(pill(KIND_LABELS[t.kind] || t.kind, '#7c2d12', '#ffedd5'), { width: '90' }) +
            td(priorityPill(t.priority), { width: '70' }) +
            td(
              '<strong>' +
                nl2br(t.title) +
                '</strong>' +
                (t.remarks
                  ? '<div style="color:' +
                    MUTED +
                    ';padding-top:2px;">' +
                    nl2br(t.remarks) +
                    '</div>'
                  : ''),
            ) +
            '</tr>'
          );
        })
        .join(''),
    );
  }

  // ----------------------------------------------- management summary block
  // data = {
  //   monthLabel, totals: { jobs, qty, revenue },
  //   byType: [{ code, label, jobs, revenue }],
  //   weeks: [{ label, jobs, qty, revenue }],
  //   budget: null | { monthLabel, monthBudget, monthActual, achievement,
  //                    weeks: weeklyBudget(...) result, ytd: { budget, actual } | null },
  //   lpo: null | { total, count, approved, carriedCount, carriedTotal, oldestDays, asAt,
  //                 byMonth: [{ label, count, approved, oldestDays, total, isReportMonth }],
  //                 items: [{ reference, customer, date, status, days, subtotal }], moreCount,
  //                 invoiceCheck: null | { missing, missingTotal, graceDays } },
  //   source, uploadedAt
  // }
  function summaryRows(data) {
    if (!data) return '';
    var t = data.totals || {};
    var out = band('Management summary: ' + data.monthLabel, '#1d5fa8');
    out +=
      '<tr><td align="left" style="padding:14px 24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
      kpi('Total jobs', money(t.jobs)) +
      kpi('Total quantity', money(t.qty)) +
      kpi('Effective revenue', 'AED ' + money(t.revenue)) +
      '</tr></table></td></tr>';

    // The two summary tables sit side by side in one row, in a compact size.
    function cell(content, opts) {
      opts = opts || {};
      return td(content, {
        align: opts.align,
        style:
          (opts.align === 'right' ? 'padding:5px 0 5px 6px;' : 'padding:5px 6px 5px 0;') +
          'font-size:11px;' +
          (opts.style || ''),
      });
    }
    function hcell(label, align) {
      return th(label, {
        align: align,
        style:
          (align === 'right' ? 'padding:5px 0 5px 6px;' : 'padding:5px 6px 5px 0;') +
          'font-size:9px;',
      });
    }
    function miniTable(title, head, rows) {
      return (
        '<div style="' +
        FONT +
        'font-size:12px;font-weight:600;color:' +
        NAVY +
        ';padding-bottom:4px;">' +
        esc(title) +
        '</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;' +
        FONT +
        'font-size:11px;color:' +
        INK +
        ';"><tr>' +
        head +
        '</tr>' +
        rows +
        '</table>'
      );
    }
    var left = '';
    var right = '';
    if (data.byType && data.byType.length) {
      left = miniTable(
        'Revenue by job type',
        hcell('Code') + hcell('Activity') + hcell('Jobs', 'right') + hcell('Revenue', 'right'),
        data.byType
          .map(function (r) {
            return (
              '<tr>' +
              cell(esc(r.code), { style: 'font-weight:600;' }) +
              cell(esc(r.label)) +
              cell(money(r.jobs), { align: 'right' }) +
              cell('AED ' + money(r.revenue), { align: 'right', style: 'font-weight:600;' }) +
              '</tr>'
            );
          })
          .join(''),
      );
    }
    if (data.weeks && data.weeks.length) {
      right = miniTable(
        'Weekly management summary',
        hcell('Week') + hcell('Jobs', 'right') + hcell('Qty', 'right') + hcell('Revenue', 'right'),
        data.weeks
          .map(function (w) {
            return (
              '<tr>' +
              cell(esc(w.label), { style: 'font-weight:600;' }) +
              cell(money(w.jobs), { align: 'right' }) +
              cell(money(w.qty), { align: 'right' }) +
              cell('AED ' + money(w.revenue), { align: 'right', style: 'font-weight:600;' }) +
              '</tr>'
            );
          })
          .join(''),
      );
    }
    if (left || right) {
      var both = left && right;
      out +=
        '<tr><td align="left" style="padding:16px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
        (left
          ? '<td align="left" valign="top" width="' +
            (both ? '50%' : '100%') +
            '" style="padding-right:' +
            (both ? '14px' : '0') +
            ';">' +
            left +
            '</td>'
          : '') +
        (right
          ? '<td align="left" valign="top" width="' +
            (both ? '50%' : '100%') +
            '" style="padding-left:' +
            (both ? '14px' : '0') +
            ';">' +
            right +
            '</td>'
          : '') +
        '</tr></table></td></tr>';
    }

    var b = data.budget;
    if (b && b.monthBudget) {
      out += band('Achievement against budget', '#0f766e');
      out +=
        '<tr><td align="left" style="padding:14px 24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
        kpi('Budget ' + b.monthLabel, 'AED ' + money(b.monthBudget)) +
        kpi('Actual revenue', 'AED ' + money(b.monthActual)) +
        kpi('Achievement', pct(b.monthActual, b.monthBudget)) +
        '</tr></table></td></tr>';
      if (b.weeks && b.weeks.length) {
        out += wrap(
          '<tr>' +
            th('Week') +
            th('Budget', { align: 'right' }) +
            th('Actual', { align: 'right' }) +
            th('Variance', { align: 'right' }) +
            th('Achieved', { align: 'right' }) +
            '</tr>' +
            b.weeks
              .map(function (w) {
                var color = w.variance >= 0 ? GREEN : RED;
                return (
                  '<tr>' +
                  td(
                    (w.spill ? 'W1' : 'W' + w.week) +
                      ' <span style="color:' +
                      MUTED +
                      ';">(' +
                      esc(formatShortDate(w.from)) +
                      '&ndash;' +
                      esc(formatShortDate(w.to)) +
                      ')</span>',
                  ) +
                  td('AED ' + money(w.budget), { align: 'right' }) +
                  td('AED ' + money(w.actual), { align: 'right', style: 'font-weight:600;' }) +
                  td((w.variance >= 0 ? '+' : '&minus;') + money(Math.abs(w.variance)), {
                    align: 'right',
                    style: 'font-weight:600;color:' + color + ';',
                  }) +
                  td(w.achievement == null ? '&ndash;' : w.achievement.toFixed(0) + '%', {
                    align: 'right',
                    style: 'color:' + color + ';',
                  }) +
                  '</tr>'
                );
              })
              .join(''),
        );
        out += note(
          '<span style="color:' +
            MUTED +
            ';font-size:12px;">Weekly budget is the monthly budget shared by the calendar days each week falls in the month.</span>',
        );
      }
      if (b.ytd && b.ytd.budget) {
        out += note(
          'Year to date: actual <strong>AED ' +
            money(b.ytd.actual) +
            '</strong> against budget <strong>AED ' +
            money(b.ytd.budget) +
            '</strong> (' +
            pct(b.ytd.actual, b.ytd.budget) +
            ').',
        );
      }
    }
    out += lpoRows(data.lpo);
    return out;
  }

  // Quotations awaiting invoice (LPO pending), by the month each quotation was created.
  function lpoRows(l) {
    if (!l || !l.count) return '';
    var AMBER = '#b45309';
    var out = band('Quotations awaiting invoice (LPO pending)', AMBER);
    var carried =
      l.approved +
      ' approved, ' +
      (l.count - l.approved) +
      ' pending. ' +
      (l.carriedCount
        ? l.carriedCount +
          ' carried forward from earlier months, the oldest ' +
          l.oldestDays +
          ' days'
        : 'None carried forward from earlier months');
    out +=
      '<tr><td align="left" style="padding:14px 24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
      kpi('Waiting to be invoiced', 'AED ' + money(l.total)) +
      kpi('Quotations', String(l.count)) +
      kpi('Carried forward', l.carriedCount ? 'AED ' + money(l.carriedTotal) : 'None') +
      '</tr></table></td></tr>';
    out += note(
      '<span style="color:' +
        MUTED +
        ';font-size:12px;">' +
        esc(carried) +
        '. These are quotations still marked Pending invoice in ERP / ORION. They are not in revenue yet and are shown for visibility only.</span>',
    );
    var maxValue = 0;
    l.byMonth.forEach(function (m) {
      if (m.total > maxValue) maxValue = m.total;
    });
    out += wrap(
      '<tr>' +
        th('Quotation created') +
        th('Quotations', { align: 'right' }) +
        th('Approved', { align: 'right' }) +
        th('Pending', { align: 'right' }) +
        th('Oldest', { align: 'right' }) +
        th('Value (excl. VAT)', { align: 'right' }) +
        '</tr>' +
        l.byMonth
          .map(function (m) {
            var old = m.oldestDays > 30;
            return (
              '<tr>' +
              td(
                '<strong>' +
                  esc(m.label) +
                  '</strong>' +
                  (m.isReportMonth
                    ? ' <span style="color:' + MUTED + ';">(this month)</span>'
                    : ''),
              ) +
              td(String(m.count), { align: 'right' }) +
              td(String(m.approved), { align: 'right' }) +
              td(String(m.count - m.approved), { align: 'right' }) +
              td(m.oldestDays + ' days', {
                align: 'right',
                style: 'color:' + (old ? RED : INK) + ';' + (old ? 'font-weight:600;' : ''),
              }) +
              td('AED ' + money(m.total), { align: 'right', style: 'font-weight:600;' }) +
              '</tr>'
            );
          })
          .join('') +
        '<tr>' +
        td('<strong>Total</strong>', { style: 'border-top:1px solid #9aa4b2;' }) +
        td('<strong>' + l.count + '</strong>', {
          align: 'right',
          style: 'border-top:1px solid #9aa4b2;',
        }) +
        td('<strong>' + l.approved + '</strong>', {
          align: 'right',
          style: 'border-top:1px solid #9aa4b2;',
        }) +
        td('<strong>' + (l.count - l.approved) + '</strong>', {
          align: 'right',
          style: 'border-top:1px solid #9aa4b2;',
        }) +
        td('', { align: 'right', style: 'border-top:1px solid #9aa4b2;' }) +
        td('<strong>AED ' + money(l.total) + '</strong>', {
          align: 'right',
          style: 'border-top:1px solid #9aa4b2;',
        }) +
        '</tr>',
    );
    out +=
      '<tr><td align="left" style="padding:14px 28px 0;' +
      FONT +
      'font-size:12px;font-weight:600;color:' +
      NAVY +
      ';">Quotations to follow up (oldest first)</td></tr>';
    out += wrap(
      '<tr>' +
        th('Quotation') +
        th('Customer') +
        th('Created') +
        th('Status') +
        th('Age', { align: 'right' }) +
        th('Value (excl. VAT)', { align: 'right' }) +
        '</tr>' +
        l.items
          .map(function (q) {
            var old = q.days > 30;
            return (
              '<tr>' +
              td('<strong>' + esc(q.reference) + '</strong>') +
              td(esc(q.customer)) +
              td(esc(formatShortDate(q.date)) + ' ' + q.date.slice(0, 4)) +
              td(
                pill(
                  q.status,
                  q.status === 'Approved' ? '#14532d' : '#7c2d12',
                  q.status === 'Approved' ? '#dcfce7' : '#ffedd5',
                ),
              ) +
              td(q.days + ' days', {
                align: 'right',
                style: 'color:' + (old ? RED : INK) + ';' + (old ? 'font-weight:600;' : ''),
              }) +
              td('AED ' + money(q.subtotal), { align: 'right', style: 'font-weight:600;' }) +
              '</tr>'
            );
          })
          .join(''),
    );
    if (l.moreCount)
      out += note(
        '<span style="color:' +
          MUTED +
          ';">+ ' +
          l.moreCount +
          ' more quotations, see Reports &rsaquo; Total revenue &rsaquo; LPO pending.</span>',
      );
    var c = l.invoiceCheck;
    if (c) {
      out += note(
        c.missing
          ? '<strong style="color:' +
              RED +
              ';">Invoice check:</strong> ' +
              c.missing +
              ' quotation' +
              (c.missing === 1 ? '' : 's') +
              ' marked Invoiced ' +
              (c.missing === 1 ? 'is' : 'are') +
              ' not found in the master workbook after ' +
              c.graceDays +
              ' days (AED ' +
              money(c.missingTotal) +
              '). Please confirm the invoice exists in ERP.'
          : '<strong style="color:' +
              GREEN +
              ';">Invoice check:</strong> every quotation marked Invoiced is found in the master workbook.',
      );
    }
    out += note(
      '<span style="color:' +
        MUTED +
        ';font-size:11px;">Position as at ' +
        esc(l.asAt) +
        '. Quotations stay here, month after month, until they are marked Invoiced.</span>',
    );
    return out;
  }

  // ------------------------------------------------ role data blocks (modification #298)
  // blocks = [{ key, title, source, tables: [{ title, head, rows, totalRow, empty }] }]
  // Counts and quantities only; a role only receives the blocks it may see.
  function blockTable(t) {
    var cellStyle = 'padding:3px 8px;border:1px solid ' + LINE + ';font-size:11px;';
    var out =
      '<div style="' +
      FONT +
      'font-size:12px;font-weight:600;color:' +
      NAVY +
      ';padding:10px 0 4px;">' +
      esc(t.title) +
      '</div>';
    if (t.empty || !t.rows.length) {
      return (
        out +
        '<div style="' +
        FONT +
        'font-size:11px;color:' +
        MUTED +
        ';">' +
        esc(t.empty || 'Nothing to report.') +
        '</div>'
      );
    }
    out +=
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;' +
      FONT +
      'color:' +
      INK +
      ';">';
    if (t.head && t.head.length) {
      out +=
        '<tr>' +
        t.head
          .map(function (h, i) {
            return (
              '<th align="' +
              (i ? 'right' : 'left') +
              '" style="' +
              cellStyle +
              'background:#eef2f6;font-weight:600;text-align:' +
              (i ? 'right' : 'left') +
              ';">' +
              esc(h) +
              '</th>'
            );
          })
          .join('') +
        '</tr>';
    }
    t.rows.forEach(function (row, r) {
      var total = t.totalRow && r === t.rows.length - 1;
      out +=
        '<tr' +
        (total ? ' style="background:#f3f6fa;font-weight:700;"' : '') +
        '>' +
        row
          .map(function (cell, i) {
            return (
              '<td align="' +
              (i ? 'right' : 'left') +
              '" style="' +
              cellStyle +
              'text-align:' +
              (i ? 'right' : 'left') +
              ';">' +
              esc(cell) +
              '</td>'
            );
          })
          .join('') +
        '</tr>';
    });
    return out + '</table>';
  }
  function blocksRows(blocks) {
    return (blocks || [])
      .map(function (b) {
        return (
          band(b.title, '#0b2a4a') +
          '<tr><td align="left" style="padding:4px 24px 14px;">' +
          b.tables.map(blockTable).join('') +
          '<div style="' +
          FONT +
          'font-size:10px;color:' +
          MUTED +
          ';padding-top:8px;">Source: ' +
          esc(b.source) +
          '. Counts and quantities only.</div>' +
          '</td></tr>'
        );
      })
      .join('');
  }
  function blocksText(blocks) {
    var out = [];
    (blocks || []).forEach(function (b) {
      out.push('', b.title.toUpperCase());
      b.tables.forEach(function (t) {
        out.push('  ' + t.title + ':');
        if (t.empty || !t.rows.length) out.push('    ' + (t.empty || 'Nothing to report.'));
        if (t.head && t.head.length && t.rows.length) out.push('    ' + t.head.join(' | '));
        t.rows.forEach(function (row) {
          out.push('    ' + row.map(String).join(' | '));
        });
      });
      out.push('  Source: ' + b.source + '. Counts and quantities only.');
    });
    return out;
  }

  // ------------------------------------------------------------- full email
  // input = {
  //   week: weekOf(), name, title, greeting, intro, groups: groupForWeek(),
  //   summary: summary data or null, signature
  // }
  function buildRoiHtml(input) {
    var week = input.week;
    var groups = input.groups;
    var heading = 'Week ' + week.week + ' — ' + formatRoiDate(week.friday);
    var html =
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      esc('Weekly ROI ' + heading) +
      '</title></head><body style="margin:0;padding:0;background:#ffffff;text-align:left;">' +
      // Left-aligned, fixed width: Outlook (Word engine) centres content that
      // sits in a centred wrapper cell, so there is deliberately none.
      '<table role="presentation" align="left" width="720" cellpadding="0" cellspacing="0" style="width:720px;background:#ffffff;border:1px solid ' +
      LINE +
      ';text-align:left;">' +
      '<tr><td align="left" bgcolor="#eef3f9" style="background:#eef3f9;border-bottom:1px solid #d5dbe3;padding:18px 28px;' +
      FONT +
      '"><div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:#6b82a3;">Weekly ROI &middot; Results, Objectives, Issues / Innovation</div>' +
      '<div style="font-size:18px;font-weight:600;color:' +
      NAVY +
      ';padding-top:4px;">' +
      esc(heading.toUpperCase()) +
      '</div>' +
      (input.name
        ? '<div style="font-size:12px;color:#51627a;padding-top:4px;">' +
          esc(input.name) +
          (input.title ? ' &middot; ' + esc(input.title) : '') +
          '</div>'
        : '') +
      '</td></tr>' +
      '<tr><td align="left" style="padding:18px 28px 0;' +
      FONT +
      'font-size:13px;line-height:1.55;color:' +
      INK +
      ';">' +
      esc(input.greeting || 'Dear Sir,') +
      '<br>' +
      (input.intro ? '<br>' + nl2br(input.intro) : '<br>For your information,') +
      '</td></tr>' +
      band('Result', '#15803d') +
      resultRows(groups.results) +
      summaryRows(input.summary) +
      blocksRows(input.blocks) +
      band('Objective', '#1d5fa8') +
      objectiveRows(groups.objectives) +
      band('Issues / Innovation', '#b45309') +
      issueRows(groups.issues) +
      '<tr><td align="left" style="padding:24px 28px 22px;' +
      FONT +
      'font-size:12px;line-height:1.55;color:' +
      INK +
      ';">' +
      (input.signature ? nl2br(input.signature) : esc(input.name || '')) +
      '</td></tr>' +
      (input.summary
        ? '<tr><td align="left" bgcolor="#f5f8fc" style="background:#f5f8fc;border-top:1px solid ' +
          LINE +
          ';padding:12px 28px;' +
          FONT +
          'font-size:11px;line-height:1.5;color:' +
          MUTED +
          ';">Revenue figures are the Revenue calculated in the master Service Dashboard workbook' +
          (input.summary.source ? ' (' + esc(input.summary.source) + ')' : '') +
          '; management analysis, not an ERP ledger extract.</td></tr>'
        : '') +
      '</table></body></html>';
    return html;
  }

  function line(value) {
    return String(value == null ? '' : value)
      .replace(/\s*\n\s*/g, ' ')
      .trim();
  }
  function buildRoiText(input) {
    var week = input.week;
    var g = input.groups;
    var out = [];
    out.push('WEEK ' + week.week + ' — ' + formatRoiDate(week.friday), '');
    out.push(input.greeting || 'Dear Sir,', '');
    out.push(input.intro ? input.intro : 'For your information,', '');
    out.push('RESULT');
    if (!g.results.length) out.push('  No completed tasks to report.');
    g.results.forEach(function (t) {
      out.push(
        '  - ' +
          line(t.title) +
          ' [' +
          (PRIORITY_LABELS[t.priority] || t.priority) +
          ' priority, ' +
          (STATUS_LABELS[t.status] || t.status) +
          ', ' +
          t.percentComplete +
          '%]' +
          (t.remarks ? ' ' + line(t.remarks) : ''),
      );
    });
    var s = input.summary;
    if (s) {
      out.push('', 'MANAGEMENT SUMMARY: ' + s.monthLabel.toUpperCase());
      out.push(
        '  Total jobs: ' +
          money(s.totals.jobs) +
          ' | Total quantity: ' +
          money(s.totals.qty) +
          ' | Effective revenue: AED ' +
          money(s.totals.revenue),
      );
      (s.byType || []).forEach(function (r) {
        out.push(
          '  - ' + r.code + ' ' + r.label + ': ' + money(r.jobs) + ' jobs, AED ' + money(r.revenue),
        );
      });
      if (s.weeks && s.weeks.length) {
        out.push('  Weekly:');
        s.weeks.forEach(function (w) {
          out.push(
            '  - ' +
              w.label +
              ': ' +
              money(w.jobs) +
              ' jobs, ' +
              money(w.qty) +
              ' qty, AED ' +
              money(w.revenue),
          );
        });
      }
      if (s.budget && s.budget.monthBudget) {
        out.push(
          '  Budget ' +
            s.budget.monthLabel +
            ': AED ' +
            money(s.budget.monthBudget) +
            ' | Actual: AED ' +
            money(s.budget.monthActual) +
            ' | ' +
            pct(s.budget.monthActual, s.budget.monthBudget),
        );
        (s.budget.weeks || []).forEach(function (w) {
          out.push(
            '  - ' +
              (w.label || 'W' + w.week) +
              ': budget AED ' +
              money(w.budget) +
              ', actual AED ' +
              money(w.actual) +
              (w.achievement == null ? '' : ' (' + w.achievement.toFixed(0) + '%)'),
          );
        });
      }
    }
    var l = s && s.lpo;
    if (l && l.count) {
      out.push('', 'QUOTATIONS AWAITING INVOICE (LPO PENDING), as at ' + l.asAt);
      out.push(
        '  Waiting to be invoiced: AED ' +
          money(l.total) +
          ' | Quotations: ' +
          l.count +
          ' (' +
          l.approved +
          ' approved, ' +
          (l.count - l.approved) +
          ' pending)' +
          (l.carriedCount
            ? ' | Carried forward: ' +
              l.carriedCount +
              ', AED ' +
              money(l.carriedTotal) +
              ', oldest ' +
              l.oldestDays +
              ' days'
            : ''),
      );
      l.byMonth.forEach(function (m) {
        out.push(
          '  - Created ' +
            m.label +
            ': ' +
            m.count +
            ' quotations (' +
            m.approved +
            ' approved), oldest ' +
            m.oldestDays +
            ' days, AED ' +
            money(m.total),
        );
      });
      out.push('  To follow up (oldest first):');
      l.items.forEach(function (q) {
        out.push(
          '  - ' +
            q.reference +
            ' ' +
            line(q.customer || '') +
            ', ' +
            q.date +
            ', ' +
            q.status +
            ', ' +
            q.days +
            ' days, AED ' +
            money(q.subtotal),
        );
      });
      if (l.moreCount) out.push('  + ' + l.moreCount + ' more quotations.');
      if (l.invoiceCheck && l.invoiceCheck.missing) {
        out.push(
          '  Invoice check: ' +
            l.invoiceCheck.missing +
            ' quotation(s) marked Invoiced not found in the master workbook after ' +
            l.invoiceCheck.graceDays +
            ' days (AED ' +
            money(l.invoiceCheck.missingTotal) +
            ').',
        );
      }
      out.push('  Not in revenue yet; information only.');
    }
    blocksText(input.blocks).forEach(function (l) {
      out.push(l);
    });
    out.push('', 'OBJECTIVE');
    if (!g.objectives.length) out.push('  No open objectives.');
    g.objectives.forEach(function (t) {
      out.push(
        '  - ' +
          line(t.title) +
          ' [' +
          (PRIORITY_LABELS[t.priority] || t.priority) +
          ' priority, ' +
          t.percentComplete +
          '% -> 100%, ' +
          (STATUS_LABELS[t.status] || t.status) +
          (t.dueDate ? ', due ' + formatShortDate(t.dueDate) : '') +
          ']' +
          (t.remarks ? ' ' + line(t.remarks) : ''),
      );
    });
    out.push('', 'ISSUES / INNOVATION');
    if (!g.issues.length) out.push('  Nothing to report this week.');
    g.issues.forEach(function (t) {
      out.push(
        '  * ' +
          (KIND_LABELS[t.kind] || t.kind) +
          ' (' +
          (PRIORITY_LABELS[t.priority] || t.priority) +
          ' priority): ' +
          line(t.title) +
          (t.remarks ? ' - ' + line(t.remarks) : ''),
      );
    });
    out.push('', input.signature || input.name || '');
    return out.join('\n');
  }

  function subjectFor(name, week) {
    var who = line(name || '').toUpperCase();
    return (
      (who ? who + '-' : '') + 'Weekly ROI: Week ' + week.week + ' ' + formatRoiDate(week.friday)
    );
  }

  // ----------------------------------------------------------------- .eml
  // X-Unsent makes Outlook open it as an editable draft with To / Cc filled in.
  function encodeWord(value) {
    // RFC 2047 for non-ASCII subjects.
    if (/^[\x20-\x7e]*$/.test(value)) return value;
    var bytes = new TextEncoder().encode(value);
    var bin = '';
    bytes.forEach(function (b) {
      bin += String.fromCharCode(b);
    });
    return '=?UTF-8?B?' + btoa(bin) + '?=';
  }
  function b64(value) {
    var bytes = new TextEncoder().encode(value);
    var bin = '';
    bytes.forEach(function (b) {
      bin += String.fromCharCode(b);
    });
    return btoa(bin).replace(/(.{76})/g, '$1\r\n');
  }
  function buildEml(opts) {
    var boundary = '=_jd_' + Date.now().toString(36);
    var lines = ['X-Unsent: 1'];
    if (opts.to && opts.to.length) lines.push('To: ' + opts.to.join('; '));
    if (opts.cc && opts.cc.length) lines.push('Cc: ' + opts.cc.join('; '));
    lines.push(
      'Subject: ' + encodeWord(opts.subject),
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="' + boundary + '"',
      '',
      '--' + boundary,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(opts.text),
      '--' + boundary,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(opts.html),
      '--' + boundary + '--',
      '',
    );
    return lines.join('\r\n');
  }

  function parseEmails(text) {
    return String(text || '')
      .split(/[\s,;]+/)
      .map(function (v) {
        return v.trim();
      })
      .filter(Boolean);
  }
  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  return {
    MONTH_NAMES: MONTH_NAMES,
    STATUS_LABELS: STATUS_LABELS,
    PRIORITY_LABELS: PRIORITY_LABELS,
    KIND_LABELS: KIND_LABELS,
    addDays: addDays,
    daysBetween: daysBetween,
    dubaiDay: dubaiDay,
    weekOf: weekOf,
    weekRange: weekRange,
    shiftWeek: shiftWeek,
    formatRoiDate: formatRoiDate,
    formatShortDate: formatShortDate,
    groupForWeek: groupForWeek,
    weeklyBudget: weeklyBudget,
    summaryRows: summaryRows,
    blocksRows: blocksRows,
    blocksText: blocksText,
    buildRoiHtml: buildRoiHtml,
    buildRoiText: buildRoiText,
    subjectFor: subjectFor,
    buildEml: buildEml,
    parseEmails: parseEmails,
    isEmail: isEmail,
  };
});
