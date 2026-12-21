/* Annual leave planner (modification #404): the yearly planner for the service center staff and the
 * Service staff list with the limit per team role (Admin > Masters). Loaded before app.js; app.js calls
 * JdLeave.create({...}) once and then renderPlanner(root) / renderStaffMaster(root).
 * Leave is counted in calendar days. The server does every check (role limit, days left, who sees whom).
 */
(function () {
  'use strict';

  const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const ROLE_LABELS = {
    supervisor: 'Technical Supervisor',
    technician: 'Technician',
    helper: 'Helper',
    carpenter_helper: 'Carpenter-cum-Helper',
    customer_care: 'Customer Care',
    management: 'Management',
  };
  const GROUP_TITLES = {
    supervisor: 'Technical supervisor',
    technician: 'Technicians',
    helper: 'Helpers',
    carpenter_helper: 'Carpenter-cum-Helper',
    customer_care: 'Customer care',
    management: 'Management (only Admin sees)',
  };
  const LIMIT_ROLES = ['supervisor', 'technician', 'helper', 'carpenter_helper', 'customer_care'];
  const DAY = 86400000;
  const ms = (day) => Date.parse(day + 'T00:00:00Z');
  const iso = (value) => new Date(value).toISOString().slice(0, 10);
  const fmt = (day) =>
    day
      ? new Date(ms(day)).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : '';
  const fmtShort = (day) =>
    new Date(ms(day)).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });

  function create(deps) {
    const esc = deps.escapeHtml;
    const st = {
      year: new Date().getFullYear(),
      role: '',
      data: null,
      root: null,
    };

    function host() {
      let mount = document.querySelector('.lv-modal-host');
      if (!mount) {
        mount = document.createElement('div');
        mount.className = 'lv-modal-host';
        document.body.appendChild(mount);
      }
      return mount;
    }
    function closeModal() {
      host().innerHTML = '';
    }
    function message(el, text, isError) {
      if (!el) return;
      el.textContent = text || '';
      el.className = 'lv-msg' + (isError ? ' lv-msg-error' : '');
      el.hidden = !text;
    }

    // ------------------------------------------------------------------ planner
    async function renderPlanner(root) {
      st.root = root;
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      try {
        st.data = await deps.apiRequest('/api/leave/planner?year=' + st.year);
      } catch (error) {
        root.innerHTML =
          '<p class="form-note">' + esc(error.message || 'Could not load the planner.') + '</p>';
        return;
      }
      drawPlanner();
    }

    function barHtml(leave, yearStart, yearDays) {
      const from = Math.max(ms(leave.startsOn), yearStart);
      const to = Math.min(ms(leave.endsOn), yearStart + (yearDays - 1) * DAY);
      const left = ((from - yearStart) / DAY / yearDays) * 100;
      const width = (((to - from) / DAY + 1) / yearDays) * 100;
      const kind = leave.status === 'planned' ? 'pl' : leave.taken ? 'tk' : 'ap';
      const label =
        leave.days >= 20 ? leave.days + ' days' : leave.days >= 10 ? leave.days + 'd' : '';
      const title =
        fmtShort(leave.startsOn) +
        ' to ' +
        fmt(leave.endsOn) +
        ' · ' +
        leave.days +
        ' days · ' +
        (leave.status === 'planned' ? 'Planned' : leave.taken ? 'Taken' : 'Approved') +
        (leave.approvedByName ? ' (approved by ' + leave.approvedByName + ')' : '') +
        (leave.overLimit ? ' · Approved past the limit: ' + (leave.overrideReason || '') : '');
      return (
        '<button type="button" class="lv-bar lv-bar-' +
        kind +
        (leave.overLimit ? ' lv-bar-over' : '') +
        '" data-lv-leave="' +
        leave.id +
        '" style="left:' +
        left.toFixed(3) +
        '%;width:' +
        width.toFixed(3) +
        '%" title="' +
        esc(title) +
        '">' +
        label +
        '</button>'
      );
    }

    function drawPlanner() {
      const root = st.root;
      const d = st.data;
      const yearStart = ms(d.year + '-01-01');
      const yearDays = Math.round((ms(d.year + '-12-31') - yearStart) / DAY) + 1;
      const monthLens = MONTHS.map((_, i) => new Date(Date.UTC(d.year, i + 1, 0)).getUTCDate());
      const rolesPresent = [...new Set(d.staff.map((s) => s.teamRole))];
      const staff = d.staff.filter((s) => !st.role || s.teamRole === st.role);
      let acc = 0;
      const dividers = monthLens
        .slice(0, 11)
        .map((len) => {
          acc += len;
          return '<i class="lv-div" style="left:' + ((acc / yearDays) * 100).toFixed(3) + '%"></i>';
        })
        .join('');
      let body = '';
      let lastRole = '';
      for (const s of staff) {
        if (s.teamRole !== lastRole) {
          lastRole = s.teamRole;
          body +=
            '<div class="lv-group"><span class="lv-lbl">' +
            esc(GROUP_TITLES[s.teamRole] || s.roleLabel) +
            '</span>' +
            (d.limits[s.teamRole]
              ? '<span class="lv-sub">Limit: ' +
                d.limits[s.teamRole] +
                ' off at the same time</span>'
              : '') +
            '</div>';
        }
        body +=
          '<div class="lv-row"><div class="lv-name"><b>' +
          esc(s.name) +
          '</b><span>' +
          esc(s.roleLabel) +
          (s.managementOnly
            ? '<em class="lv-chip lv-chip-purple">Hidden from other users</em>'
            : '') +
          '</span></div><div class="lv-track" data-lv-track="' +
          s.id +
          '">' +
          dividers +
          s.leaves.map((l) => barHtml(l, yearStart, yearDays)).join('') +
          '</div><div class="lv-num">' +
          s.entitled +
          '</div><div class="lv-num">' +
          s.planned +
          '</div><div class="lv-num lv-left' +
          (s.left < 0 ? ' lv-neg' : '') +
          '">' +
          s.left +
          '</div></div>';
      }
      if (!staff.length)
        body =
          '<p class="form-note lv-pad">' +
          (d.staff.length
            ? 'No staff in this team role.'
            : 'No staff to show yet. An Admin adds them in Admin > Masters > Service staff.') +
          '</p>';
      root.innerHTML =
        '<div class="lv">' +
        '<div class="lv-head"><h3>Annual leave planner</h3>' +
        '<button type="button" class="lv-btn" data-lv-year="-1" aria-label="Previous year">&#9664;</button>' +
        '<strong class="lv-year">' +
        d.year +
        '</strong>' +
        '<button type="button" class="lv-btn" data-lv-year="1" aria-label="Next year">&#9654;</button>' +
        '<span class="lv-grow"></span>' +
        '<select class="lv-select" data-lv-role aria-label="Team role"><option value="">All team roles</option>' +
        rolesPresent
          .map(
            (r) =>
              '<option value="' +
              r +
              '"' +
              (st.role === r ? ' selected' : '') +
              '>' +
              esc(ROLE_LABELS[r] || r) +
              '</option>',
          )
          .join('') +
        '</select>' +
        '<button type="button" class="lv-btn" data-lv-download>Download .xlsx</button>' +
        (d.canWrite || d.ownStaffId
          ? '<button type="button" class="lv-btn lv-btn-primary" data-lv-add>' +
            (d.canWrite ? '+ Add leave' : '+ Add my leave') +
            '</button>'
          : '') +
        '</div>' +
        '<div class="lv-legend"><span><i class="lv-sw lv-bar-pl"></i> Planned</span><span><i class="lv-sw lv-bar-ap"></i> Approved</span><span><i class="lv-sw lv-bar-tk"></i> Taken</span><span class="lv-sub">Leave is counted in calendar days. 30 days a year for every person.</span></div>' +
        '<p class="lv-msg" data-lv-note hidden></p>' +
        '<div class="lv-scroll"><div class="lv-grid"><div class="lv-hrow"><div class="lv-hcell lv-hname">Staff</div><div class="lv-months">' +
        monthLens
          .map((len, i) => '<span style="flex:' + len + '">' + MONTHS[i] + '</span>')
          .join('') +
        '</div><div class="lv-hcell lv-hnum">Entitled</div><div class="lv-hcell lv-hnum">Planned</div><div class="lv-hcell lv-hnum">Left</div></div>' +
        body +
        '</div></div>' +
        (d.canWrite || d.ownStaffId
          ? '<p class="lv-sub lv-foot">' +
            (d.canWrite
              ? 'Click an empty space in a row to add leave, click a bar to edit, approve or cancel it.'
              : 'Click an empty space in your row to add your leave, click your bar to change or cancel it. An approver approves it.') +
            '</p>'
          : '') +
        '</div>';
      wirePlanner();
    }

    function wirePlanner() {
      const root = st.root;
      root.querySelectorAll('[data-lv-year]').forEach((button) =>
        button.addEventListener('click', () => {
          st.year += Number(button.dataset.lvYear);
          renderPlanner(root);
        }),
      );
      root.querySelector('[data-lv-role]').addEventListener('change', (event) => {
        st.role = event.target.value;
        drawPlanner();
      });
      root.querySelector('[data-lv-download]').addEventListener('click', async () => {
        const note = root.querySelector('[data-lv-note]');
        try {
          deps.download(
            await deps.apiBlob('/api/leave/planner.xlsx?year=' + st.year),
            'Leave_planner_' + st.year + '.xlsx',
          );
        } catch (error) {
          message(note, error.message || 'Could not download.', true);
        }
      });
      const add = root.querySelector('[data-lv-add]');
      if (add) add.addEventListener('click', () => openLeaveDialog({}));
      root.querySelectorAll('[data-lv-track]').forEach((track) =>
        track.addEventListener('click', (event) => {
          const bar = event.target.closest('[data-lv-leave]');
          if (bar) {
            const staff = st.data.staff.find((s) => s.id === track.dataset.lvTrack);
            const leave = staff && staff.leaves.find((l) => l.id === bar.dataset.lvLeave);
            if (leave) openLeaveDialog({ staff, leave });
            return;
          }
          if (!mayAct(track.dataset.lvTrack)) return;
          const rect = track.getBoundingClientRect();
          const yearStart = ms(st.data.year + '-01-01');
          const yearDays = Math.round((ms(st.data.year + '-12-31') - yearStart) / DAY) + 1;
          const index = Math.min(
            yearDays - 1,
            Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * yearDays)),
          );
          const day = iso(yearStart + index * DAY);
          openLeaveDialog({ staffId: track.dataset.lvTrack, startsOn: day, endsOn: day });
        }),
      );
    }

    // ------------------------------------------------------------------ leave dialog
    // Write permission: any row. Own-leave permission: only the person's own row.
    function mayAct(staffId) {
      return Boolean(st.data.canWrite || (st.data.ownStaffId && st.data.ownStaffId === staffId));
    }

    function openLeaveDialog(options) {
      const editing = options.leave || null;
      const canApprove = st.data.canApprove;
      const d = {
        staffId: options.staff
          ? options.staff.id
          : options.staffId || (st.data.canWrite ? '' : st.data.ownStaffId || ''),
        startsOn: editing ? editing.startsOn : options.startsOn || '',
        endsOn: editing ? editing.endsOn : options.endsOn || '',
        note: editing ? editing.note || '' : '',
        reason: '',
        check: null,
        busy: false,
        seq: 0,
      };
      // An approved leave is only changed by an approver; everyone else sees it read-only.
      const locked = Boolean(
        editing && ((editing.status === 'approved' && !canApprove) || !mayAct(d.staffId)),
      );
      const mount = host();
      const statusChip = editing
        ? editing.status === 'planned'
          ? '<span class="lv-chip lv-chip-blue">Planned</span>'
          : '<span class="lv-chip lv-chip-green">Approved</span>'
        : '<span class="lv-chip lv-chip-blue">Planned</span>';
      const staffList = st.data.staff.filter((s) => s.teamRole !== undefined && mayAct(s.id));
      mount.innerHTML =
        '<div class="lv-backdrop" data-lv-close></div><div class="lv-modal" role="dialog" aria-modal="true" aria-labelledby="lvTitle">' +
        '<div class="lv-mh"><h4 id="lvTitle">' +
        (editing ? 'Leave' : 'Add leave') +
        '</h4>' +
        statusChip +
        '</div><p class="lv-sub">' +
        (editing
          ? 'Entered by ' +
            esc(editing.enteredByName || 'the planner') +
            '. Calendar days, 30 a year.'
          : 'Entered on behalf of the staff member. Calendar days, 30 a year.') +
        '</p>' +
        '<div class="lv-fields"><label class="lv-f lv-f-wide"><span class="lv-lbl">Staff</span><select data-lv-staff' +
        (editing || locked ? ' disabled' : '') +
        '><option value="">Choose a person</option>' +
        staffList
          .map(
            (s) =>
              '<option value="' +
              s.id +
              '"' +
              (s.id === d.staffId ? ' selected' : '') +
              '>' +
              esc(s.name + ' · ' + s.roleLabel) +
              '</option>',
          )
          .join('') +
        '</select></label><label class="lv-f"><span class="lv-lbl">From</span><input type="date" data-lv-from value="' +
        esc(d.startsOn) +
        '"' +
        (locked ? ' disabled' : '') +
        '></label><label class="lv-f"><span class="lv-lbl">To</span><input type="date" data-lv-to value="' +
        esc(d.endsOn) +
        '"' +
        (locked ? ' disabled' : '') +
        '></label></div>' +
        '<label class="lv-f lv-f-block"><span class="lv-lbl">Note (optional)</span><input type="text" maxlength="500" data-lv-note-input value="' +
        esc(d.note) +
        '"' +
        (locked ? ' disabled' : '') +
        '></label>' +
        '<div data-lv-dyn></div><p class="lv-msg lv-msg-error" data-lv-err hidden></p></div>';
      const modal = mount.querySelector('.lv-modal');
      const dyn = modal.querySelector('[data-lv-dyn]');
      const err = modal.querySelector('[data-lv-err]');
      mount
        .querySelectorAll('[data-lv-close]')
        .forEach((el) => el.addEventListener('click', closeModal));

      function dynHtml() {
        const c = d.check;
        const roleName = c ? c.roleLabel : '';
        let html = '';
        if (c) {
          html +=
            '<div class="lv-calc"><span><b>' +
            c.days +
            ' day' +
            (c.days === 1 ? '' : 's') +
            '</b> (calendar)</span><span>Left after this: <b>' +
            c.leftAfter +
            ' of ' +
            c.entitled +
            '</b></span></div>';
          if (c.needsApproval) {
            const lines = [];
            if (c.overLimit)
              lines.push(
                '<div class="lv-warn-t">Over the limit for ' +
                  esc(roleName) +
                  's</div><div class="lv-warn-b">' +
                  c.clashes
                    .map(
                      (k) =>
                        esc(k.name) +
                        ' is already off ' +
                        esc(fmtShort(k.startsOn)) +
                        ' to ' +
                        esc(fmtShort(k.endsOn)) +
                        ' (' +
                        esc(k.status) +
                        ').',
                    )
                    .join(' ') +
                  ' The limit for ' +
                  esc(roleName) +
                  's is ' +
                  c.limit +
                  ' off at the same time. Overlap: ' +
                  esc(fmtShort(c.clashes[0].overlapFrom)) +
                  ' to ' +
                  esc(fmtShort(c.clashes[c.clashes.length - 1].overlapTo)) +
                  '.</div>',
              );
            if (c.exceeds)
              lines.push(
                '<div class="lv-warn-t">More than the leave days left</div><div class="lv-warn-b">This goes past the ' +
                  c.entitled +
                  ' days for the year.</div>',
              );
            html +=
              '<div class="lv-warn">' +
              lines.join('') +
              (canApprove
                ? '<label class="lv-f lv-f-block"><span class="lv-lbl lv-lbl-red">Reason to approve past the limit (required)</span><textarea rows="2" maxlength="500" data-lv-reason placeholder="e.g. Family emergency, approved by HR">' +
                  esc(d.reason) +
                  '</textarea></label><div class="lv-warn-n">Only Admin, Service Head or HR can approve past the limit. The reason is saved in the leave history.</div>'
                : '<div class="lv-warn-n">Pick other dates, or ask an approver.</div>') +
              '</div>';
          }
        } else
          html +=
            '<p class="lv-sub lv-calc">Choose the person and the dates to see the days and any clash.</p>';
        if (editing && editing.status === 'approved' && canApprove)
          html +=
            '<label class="lv-f lv-f-block"><span class="lv-lbl">Reason for changing or cancelling approved leave</span><textarea rows="2" maxlength="500" data-lv-change>' +
            esc(d.changeReason || '') +
            '</textarea></label>';
        if (editing && editing.overLimit)
          html +=
            '<p class="lv-sub">Approved past the limit' +
            (editing.overrideReason ? ': ' + esc(editing.overrideReason) : '') +
            '</p>';
        const issue = c && c.needsApproval;
        let buttons =
          '<button type="button" class="lv-btn" data-lv-close>' +
          (locked ? 'Close' : 'Cancel') +
          '</button>';
        if (!locked) {
          if (editing)
            buttons +=
              '<button type="button" class="lv-btn lv-btn-danger-outline" data-lv-cancel-leave>Cancel this leave</button>';
          if (issue && !canApprove)
            buttons +=
              '<button type="button" class="lv-btn" data-lv-focus-dates>Pick other dates</button>';
          else if (issue)
            buttons +=
              '<button type="button" class="lv-btn lv-btn-danger" data-lv-save="override">Approve past the limit</button>';
          else {
            buttons +=
              '<button type="button" class="lv-btn' +
              (canApprove ? '' : ' lv-btn-primary') +
              '" data-lv-save="planned"' +
              (c ? '' : ' disabled') +
              '>' +
              (editing ? 'Save changes' : 'Save as planned') +
              '</button>';
            if (canApprove && !(editing && editing.status === 'approved'))
              buttons +=
                '<button type="button" class="lv-btn lv-btn-primary" data-lv-save="approve"' +
                (c ? '' : ' disabled') +
                '>Save and approve</button>';
          }
        }
        return html + '<div class="lv-actions">' + buttons + '</div>';
      }
      function drawDyn() {
        dyn.innerHTML = dynHtml();
        const reason = dyn.querySelector('[data-lv-reason]');
        if (reason) reason.addEventListener('input', () => (d.reason = reason.value));
        const change = dyn.querySelector('[data-lv-change]');
        if (change) change.addEventListener('input', () => (d.changeReason = change.value));
        dyn
          .querySelectorAll('[data-lv-close]')
          .forEach((el) => el.addEventListener('click', closeModal));
        const focus = dyn.querySelector('[data-lv-focus-dates]');
        if (focus)
          focus.addEventListener('click', () => modal.querySelector('[data-lv-from]').focus());
        dyn
          .querySelectorAll('[data-lv-save]')
          .forEach((button) => button.addEventListener('click', () => save(button.dataset.lvSave)));
        const cancel = dyn.querySelector('[data-lv-cancel-leave]');
        if (cancel) cancel.addEventListener('click', () => save('cancel'));
      }
      async function refresh() {
        d.check = null;
        message(err, '');
        if (!d.staffId || !d.startsOn || !d.endsOn) return drawDyn();
        const seq = (d.seq += 1);
        try {
          const params = new URLSearchParams({
            staffId: d.staffId,
            startsOn: d.startsOn,
            endsOn: d.endsOn,
          });
          if (editing) params.set('excludeLeaveId', editing.id);
          const result = await deps.apiRequest('/api/leave/check?' + params);
          if (seq === d.seq) d.check = result;
        } catch (error) {
          if (seq === d.seq) message(err, error.message, true);
        }
        if (seq === d.seq) drawDyn();
      }
      async function save(mode) {
        if (d.busy) return;
        message(err, '');
        d.busy = true;
        try {
          if (editing) {
            const body = { note: d.note || null };
            if (mode === 'cancel') body.status = 'cancelled';
            else {
              body.startsOn = d.startsOn;
              body.endsOn = d.endsOn;
              if (mode === 'approve' || mode === 'override') body.status = 'approved';
            }
            if (d.reason) body.overrideReason = d.reason;
            if (d.changeReason) body.reason = d.changeReason;
            await deps.apiRequest('/api/leave/leaves/' + editing.id, {
              method: 'PATCH',
              body: JSON.stringify(body),
            });
          } else {
            const body = { staffId: d.staffId, startsOn: d.startsOn, endsOn: d.endsOn };
            if (d.note) body.note = d.note;
            if (mode === 'approve') body.approve = true;
            if (d.reason) body.overrideReason = d.reason;
            await deps.apiRequest('/api/leave/leaves', {
              method: 'POST',
              body: JSON.stringify(body),
            });
          }
          closeModal();
          await renderPlanner(st.root);
        } catch (error) {
          message(err, error.message || 'Could not save.', true);
        } finally {
          d.busy = false;
        }
      }
      modal.querySelector('[data-lv-staff]').addEventListener('change', (event) => {
        d.staffId = event.target.value;
        refresh();
      });
      modal.querySelector('[data-lv-from]').addEventListener('change', (event) => {
        d.startsOn = event.target.value;
        if (d.startsOn && (!d.endsOn || d.endsOn < d.startsOn)) {
          d.endsOn = d.startsOn;
          modal.querySelector('[data-lv-to]').value = d.endsOn;
        }
        refresh();
      });
      modal.querySelector('[data-lv-to]').addEventListener('change', (event) => {
        d.endsOn = event.target.value;
        refresh();
      });
      modal
        .querySelector('[data-lv-note-input]')
        .addEventListener('input', (event) => (d.note = event.target.value));
      drawDyn();
      refresh();
    }

    // ------------------------------------------------------------------ Service staff master
    async function renderStaffMaster(root) {
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      let data;
      try {
        data = await deps.apiRequest('/api/leave/staff');
      } catch (error) {
        root.innerHTML = '<p class="form-note">' + esc(error.message || 'Could not load.') + '</p>';
        return;
      }
      const chip = (text, tone) => '<span class="lv-chip lv-chip-' + tone + '">' + text + '</span>';
      root.innerHTML =
        '<div class="lv lv-two"><div class="lv-card lv-card-main"><div class="lv-head"><h3>Service staff</h3><span class="lv-grow"></span><button type="button" class="lv-btn lv-btn-primary" data-lv-staff-add>+ Add staff</button></div>' +
        '<p class="lv-sub">Everyone in the service center, with or without a portal login. Does not change the Technician master or user logins.</p>' +
        '<div class="lv-scroll"><table class="lv-table"><thead><tr><th>Name</th><th>Team role</th><th>Portal login</th><th>Technician record</th><th>Joined</th><th>Leave days</th><th>Status</th><th></th></tr></thead><tbody>' +
        (data.staff.length
          ? data.staff
              .map(
                (s) =>
                  '<tr><td><b>' +
                  esc(s.name) +
                  '</b>' +
                  (s.managementOnly ? ' ' + chip('Hidden', 'purple') : '') +
                  '</td><td>' +
                  esc(s.roleLabel) +
                  '</td><td>' +
                  (s.profileId ? chip('Linked', 'green') : chip('No login', 'grey')) +
                  '</td><td>' +
                  (s.technicianId ? chip('Linked', 'blue') : '&mdash;') +
                  '</td><td>' +
                  (s.joinedOn ? esc(fmt(s.joinedOn)) : '&mdash;') +
                  '</td><td>' +
                  s.annualLeaveDays +
                  '</td><td>' +
                  (s.active ? chip('Active', 'green') : chip('Inactive', 'grey')) +
                  '</td><td><button type="button" class="lv-link" data-lv-staff-edit="' +
                  s.id +
                  '">Edit</button></td></tr>',
              )
              .join('')
          : '<tr><td colspan="8" class="lv-sub">No staff yet. Add the first person.</td></tr>') +
        '</tbody></table></div></div>' +
        '<div class="lv-card lv-card-side"><h3>Role limits</h3><p class="lv-sub">How many of a team role may be on leave at the same time. Admin changes these.</p>' +
        LIMIT_ROLES.map(
          (role) =>
            '<div class="lv-limit"><span>' +
            esc(ROLE_LABELS[role]) +
            '</span><span class="lv-step"><button type="button" class="lv-btn lv-btn-mini" data-lv-limit="' +
            role +
            '" data-lv-by="-1" aria-label="Fewer ' +
            esc(ROLE_LABELS[role]) +
            '">&minus;</button><b data-lv-limit-val="' +
            role +
            '">' +
            (data.limits[role] || 1) +
            '</b><button type="button" class="lv-btn lv-btn-mini" data-lv-limit="' +
            role +
            '" data-lv-by="1" aria-label="More ' +
            esc(ROLE_LABELS[role]) +
            '">+</button></span></div>',
        ).join('') +
        '<div class="lv-limit-note"><span class="lv-lbl">Who can use the planner</span><p class="lv-sub">Permissions in Roles &amp; Permissions: Leave planner (see, own leave only, add and change, approve, manage staff). Admin and Service Head rows stay hidden from everyone else.</p></div><p class="lv-msg" data-lv-limit-msg hidden></p></div></div>';
      const limitMsg = root.querySelector('[data-lv-limit-msg]');
      root.querySelectorAll('[data-lv-limit]').forEach((button) =>
        button.addEventListener('click', async () => {
          const role = button.dataset.lvLimit;
          const next = Math.min(
            20,
            Math.max(1, (data.limits[role] || 1) + Number(button.dataset.lvBy)),
          );
          try {
            const result = await deps.apiRequest('/api/leave/limits', {
              method: 'PUT',
              body: JSON.stringify({ limits: { [role]: next } }),
            });
            data.limits = result.limits;
            root.querySelector('[data-lv-limit-val="' + role + '"]').textContent = next;
            message(limitMsg, 'Saved.');
          } catch (error) {
            message(limitMsg, error.message || 'Could not save.', true);
          }
        }),
      );
      root
        .querySelector('[data-lv-staff-add]')
        .addEventListener('click', () =>
          openStaffDialog(data, null, () => renderStaffMaster(root)),
        );
      root.querySelectorAll('[data-lv-staff-edit]').forEach((button) =>
        button.addEventListener('click', () =>
          openStaffDialog(
            data,
            data.staff.find((s) => s.id === button.dataset.lvStaffEdit),
            () => renderStaffMaster(root),
          ),
        ),
      );
    }

    function openStaffDialog(data, staff, done) {
      const mount = host();
      const s = staff || {
        name: '',
        teamRole: 'helper',
        profileId: null,
        technicianId: null,
        joinedOn: '',
        annualLeaveDays: 30,
        managementOnly: false,
        active: true,
      };
      const opt = (value, label, selected) =>
        '<option value="' +
        esc(value) +
        '"' +
        (selected ? ' selected' : '') +
        '>' +
        esc(label) +
        '</option>';
      mount.innerHTML =
        '<div class="lv-backdrop" data-lv-close></div><div class="lv-modal" role="dialog" aria-modal="true" aria-labelledby="lvStaffTitle"><div class="lv-mh"><h4 id="lvStaffTitle">' +
        (staff ? 'Edit staff' : 'Add staff') +
        '</h4></div>' +
        '<div class="lv-fields"><label class="lv-f lv-f-wide"><span class="lv-lbl">Name</span><input type="text" maxlength="120" data-sf="name" value="' +
        esc(s.name) +
        '"></label><label class="lv-f"><span class="lv-lbl">Team role</span><select data-sf="teamRole">' +
        Object.keys(ROLE_LABELS)
          .map((r) => opt(r, ROLE_LABELS[r], r === s.teamRole))
          .join('') +
        '</select></label>' +
        '<label class="lv-f"><span class="lv-lbl">Joined (optional)</span><input type="date" data-sf="joinedOn" value="' +
        esc(s.joinedOn || '') +
        '"></label><label class="lv-f"><span class="lv-lbl">Leave days a year</span><input type="number" min="0" max="366" data-sf="annualLeaveDays" value="' +
        s.annualLeaveDays +
        '"></label>' +
        '<label class="lv-f lv-f-wide"><span class="lv-lbl">Portal login (optional)</span><select data-sf="profileId">' +
        opt('', 'No login', !s.profileId) +
        data.logins.map((l) => opt(l.id, l.name + ' · ' + l.email, l.id === s.profileId)).join('') +
        '</select></label><label class="lv-f lv-f-wide"><span class="lv-lbl">Technician record (optional)</span><select data-sf="technicianId">' +
        opt('', 'Not linked', !s.technicianId) +
        data.technicians.map((t) => opt(t.id, t.name, t.id === s.technicianId)).join('') +
        '</select></label></div>' +
        '<label class="lv-check"><input type="checkbox" data-sf="managementOnly"' +
        (s.managementOnly ? ' checked' : '') +
        '> Hidden from other users (Administrator and Service Head)</label>' +
        '<label class="lv-check"><input type="checkbox" data-sf="active"' +
        (s.active ? ' checked' : '') +
        '> Active</label><p class="lv-msg lv-msg-error" data-lv-err hidden></p>' +
        '<div class="lv-actions"><button type="button" class="lv-btn" data-lv-close>Cancel</button><button type="button" class="lv-btn lv-btn-primary" data-lv-staff-save>Save</button></div></div>';
      const modal = mount.querySelector('.lv-modal');
      mount
        .querySelectorAll('[data-lv-close]')
        .forEach((el) => el.addEventListener('click', closeModal));
      modal.querySelector('[data-lv-staff-save]').addEventListener('click', async () => {
        const get = (key) => modal.querySelector('[data-sf="' + key + '"]');
        const body = {
          name: get('name').value.trim(),
          teamRole: get('teamRole').value,
          profileId: get('profileId').value || null,
          technicianId: get('technicianId').value || null,
          joinedOn: get('joinedOn').value || null,
          annualLeaveDays: Number(get('annualLeaveDays').value),
          managementOnly: get('managementOnly').checked,
          active: get('active').checked,
        };
        try {
          await deps.apiRequest('/api/leave/staff' + (staff ? '/' + staff.id : ''), {
            method: staff ? 'PATCH' : 'POST',
            body: JSON.stringify(body),
          });
          closeModal();
          done();
        } catch (error) {
          message(modal.querySelector('[data-lv-err]'), error.message || 'Could not save.', true);
        }
      });
    }

    return { renderPlanner, renderStaffMaster };
  }

  window.JdLeave = { create };
})();
