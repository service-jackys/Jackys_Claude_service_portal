/* Quotation links (modification #420): job-first quotations and the old-quotation clean-up.
 * Built from the approved "Job-first quotation mockup" (boards 3, 4, 6 and 7).
 * Loaded before app.js; app.js calls JdQuotationLinks.create({...}) once. The server does every check.
 */
(function () {
  'use strict';

  const STYLE = `
.ql-chip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap}
.ql-g{background:#e3f6ea;color:#14653a}.ql-a{background:#fdf1d6;color:#7a4e00}.ql-r{background:#fde8e8;color:#a12a2a}.ql-b{background:#e1effc;color:#12467f}.ql-n{background:#eef2f7;color:#44546a}
.ql-btn{padding:6px 12px;border-radius:8px;border:1px solid #c5d1e0;background:#fff;font-weight:600;font-size:12.5px;color:#0f2744;cursor:pointer;font-family:inherit}
.ql-btn:disabled{opacity:.55;cursor:default}
.ql-sm{padding:4px 9px}
.ql-pri{background:#5b3fc4;border-color:#5b3fc4;color:#fff}
.ql-card{background:#fff;border:1px solid #d6dfeb;border-radius:14px}
.ql-lbl{font-size:11px;font-weight:600;color:#5b6b80;text-transform:uppercase;letter-spacing:.04em}
.ql-in{height:32px;border:1px solid #c5d1e0;border-radius:8px;padding:0 10px;font-size:12.5px;background:#fff;box-sizing:border-box;font-family:inherit;color:#0f2744}
.ql-bar{padding:8px 14px;display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:12px}
.ql-bar-text{font-size:12.5px;line-height:1.5}
.ql-bar-sub{font-size:11.5px;color:#44546a}
.ql-filters{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.ql-filters .ql-btn{padding:6px 12px}
.ql-filters .ql-on{background:#0f2744;color:#fff;border-color:#0f2744}
.ql-cell{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.ql-hint{font-size:11px;color:#44546a}
.ql-jobprice{margin-top:14px;overflow:hidden}
.ql-jp-head{background:#e6f0fb;color:#14518f;padding:6px 10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px}
.ql-jp-head span{font-weight:400}
.ql-jp-scroll{overflow-x:auto}
.ql-jp-table{width:100%;border-collapse:collapse;font-size:11.5px;min-width:520px}
.ql-jp-table th{text-align:left;font-size:11px;color:#44546a;font-weight:500;padding:5px 8px;background:#fafbfd}
.ql-jp-table td{padding:5px 8px;border-top:1px solid #e6ebf1}
.ql-jp-table .num{text-align:right}
.ql-jp-table .ql-empty{color:#44546a;text-align:center;padding:10px}
.ql-jp-tot{border-top:1px solid #d9e0e8;padding:7px 10px;display:flex;justify-content:flex-end}
.ql-jp-tot>div{min-width:240px}
.ql-jp-tot p{display:flex;justify-content:space-between;margin:1px 0;font-size:12px}
.ql-jp-tot p span:first-child{color:#44546a}
.ql-jp-tot .ql-jp-grand{background:#e6f0fb;border-radius:6px;margin-top:5px;padding:5px 10px;font-weight:700;font-size:13px}
.ql-jp-tot .ql-jp-grand span:first-child{color:#14518f}
.ql-jp-all{display:inline-block;margin:10px 0 0;background:#f1f5f9;border:1px solid #d9e0e8;border-radius:6px;padding:3px 10px;font-size:11.5px;font-weight:600}
.ql-jobs{margin-top:12px;background:#f4f7fb;border:1px solid #e1e8f0;border-radius:8px;padding:7px 10px}
.ql-jobchip{display:inline-block;padding:2px 8px;border-radius:6px;background:#e6f0fb;color:#14518f;border:1px solid #c4dbf3;font-weight:600;font-size:11.5px;margin:5px 5px 0 0}
.ql-jobchip.ql-me{background:#14518f;color:#fff;border-color:#14518f}
.ql-linked{margin:12px 0;overflow:hidden}
.ql-lhead{padding:16px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px}
.ql-lhead h3{margin:0;font-size:15px;font-weight:700;color:#0f2744}
.ql-lhead p{margin:2px 0 0;font-size:12.5px;color:#44546a}
.ql-jr{display:grid;grid-template-columns:44px 1fr 200px auto;align-items:center;gap:10px;padding:8px 16px;border-top:1px solid #e3e9f1;font-size:12.5px}
.ql-num{width:28px;height:28px;border-radius:50%;background:#eef2f7;display:flex;align-items:center;justify-content:center;font-weight:700}
.ql-foot{padding:14px 20px;border-top:1px solid #e3e9f1;font-size:11.5px;color:#44546a}
.ql-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.ql-actions .ql-btn{white-space:nowrap;font-size:11.5px;padding:3px 8px;border-radius:6px}
.ql-back{position:fixed;inset:0;background:rgba(8,26,48,.45);z-index:1200}
.ql-modal{position:fixed;z-index:1201;top:50%;left:50%;transform:translate(-50%,-50%);width:min(1000px,94vw);max-height:92vh;overflow-y:auto;background:#fff;border-radius:14px;border:1px solid #d6dfeb;padding:18px;box-sizing:border-box;box-shadow:0 12px 40px rgba(15,39,68,.18);color:#0f2744}
.ql-modal h2{margin:4px 0 0;font-size:18px;font-weight:700}
.ql-mhead{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.ql-warn{margin-top:16px;padding:12px 16px;border-radius:10px;background:#fdf1d6;color:#5c3b00;font-size:12.5px;line-height:1.5}
.ql-info{padding:12px 16px;border-radius:10px;background:#e1effc;color:#12467f;font-size:12.5px;line-height:1.5}
.ql-list{margin-top:8px;border:1px solid #d6dfeb;border-radius:12px;overflow:hidden}
.ql-mr{display:grid;grid-template-columns:36px 150px 1fr 150px;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid #e3e9f1;font-size:12.5px;cursor:pointer}
.ql-mr:first-child{border-top:0}
.ql-mr.ql-sel{background:#f1edfc}
.ql-mr input{width:18px;height:18px;accent-color:#5b3fc4}
.ql-mnote{font-size:11px;color:#7a4e00}
.ql-mfoot{margin-top:16px;padding-top:16px;border-top:1px solid #e3e9f1;display:flex;justify-content:space-between;align-items:center;gap:12px}
.ql-field{display:flex;flex-direction:column;gap:6px;margin-top:14px}
.ql-field textarea{height:64px;border:1px solid #c5d1e0;border-radius:8px;padding:10px 12px;font-family:inherit;font-size:12.5px;box-sizing:border-box;resize:vertical}
.ql-err{margin-top:10px;color:#a12a2a;font-size:12.5px}
.ql-set{padding:24px;display:flex;flex-direction:column;gap:18px;max-width:1020px}
.ql-set h3{margin:0;font-size:16px;font-weight:700;color:#0f2744}
.ql-sub{margin-top:6px;font-size:12.5px;color:#44546a;line-height:1.5}
.ql-st{flex:1;border:1px solid #e3e9f1;border-radius:12px;padding:14px 16px}
.ql-sw{display:flex;justify-content:space-between;align-items:center;gap:20px}
.ql-sw-l{display:flex;align-items:center;gap:16px}
.ql-switch{width:44px;height:24px;border-radius:999px;border:0;position:relative;padding:0;flex:none;cursor:pointer}
.ql-switch span{position:absolute;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s}
.ql-counts{display:flex;gap:12px;flex-wrap:wrap}
.ql-count{font-size:20px;font-weight:700;margin-top:4px}
.ql-log{border:1px solid #e3e9f1;border-radius:12px;overflow:hidden}
.ql-log-t{padding:14px 16px;font-size:13px;font-weight:700}
.ql-lg{display:grid;grid-template-columns:180px 180px 1fr;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid #e3e9f1;font-size:12.5px}
.ql-lg.ql-lbl{background:#f4f7fb}
.ql-pwrap{overflow-x:auto}
.ql-prow{display:grid;grid-template-columns:36px 150px minmax(180px,1.6fr) 70px minmax(120px,1.1fr) minmax(190px,1.1fr) 110px 70px;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid #e3e9f1;font-size:12.5px;min-width:980px}
.ql-prow.ql-head{border-top:0;background:#f4f7fb}
.ql-prow.ql-off{background:#f6f8fb;color:#5b6b80}
.ql-prow.ql-on{background:#f1edfc}
.ql-prow input{width:18px;height:18px;accent-color:#5b3fc4}
.ql-prow i{font-size:11px}
.ql-picked .ql-jr{grid-template-columns:150px 1fr 190px 110px 90px}
.ql-ro{background:#f4f7fb !important}
.jc-sec[hidden]{display:none !important}
.ql-kvs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.ql-kv{display:flex;flex-direction:column;gap:4px;font-size:12.5px}
@media (max-width:760px){.ql-kvs{grid-template-columns:1fr}}
@media (max-width:760px){.ql-jr,.ql-mr,.ql-lg{grid-template-columns:1fr}.ql-bar,.ql-sw,.ql-mfoot{flex-direction:column;align-items:flex-start}}
`;

  const stamp = (value) =>
    value
      ? new Date(value).toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Dubai',
        })
      : '';
  const dayOf = (value) =>
    value
      ? new Date(value).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'Asia/Dubai',
        })
      : '';

  function create(deps) {
    const esc = deps.escapeHtml;
    const api = deps.apiRequest;
    const st = { filter: '', overview: null, state: {}, quotations: [] };

    if (!document.getElementById('ql-style')) {
      const style = document.createElement('style');
      style.id = 'ql-style';
      style.textContent = STYLE;
      document.head.appendChild(style);
    }

    const chip = (text, tone) => `<span class="ql-chip ql-${tone}">${esc(text)}</span>`;
    const statusChip = (status) =>
      chip(
        status || '',
        /WIP|Spare/.test(status || '')
          ? 'a'
          : /Delivered|Completed/.test(status || '')
            ? 'g'
            : /Rejected|Cancelled|BER/.test(status || '')
              ? 'r'
              : 'n',
      );

    async function loadOverview() {
      try {
        const data = await api('/api/quotation-links/overview');
        st.overview = data && data.counts ? data : null;
      } catch {
        st.overview = null;
      }
      return st.overview;
    }

    // ---------------------------------------------------------------- list: Admin bar and filter chips
    async function renderBar(onChange) {
      const host = document.getElementById('quotationLinkBar');
      if (!host) return;
      const ov = await loadOverview();
      if (!ov || !ov.counts) {
        host.innerHTML = '';
        return;
      }
      const total = ov.counts.notLinked + ov.counts.linked + ov.counts.noJob;
      const filters = [
        ['', 'All (' + total + ')'],
        ['not-linked', 'Not linked to a job (' + ov.counts.notLinked + ')'],
        ['linked', 'Linked (' + ov.counts.linked + ')'],
        ['no-job', 'No job, old record (' + ov.counts.noJob + ')'],
      ];
      host.innerHTML =
        (ov.can.manage
          ? '<div class="ql-card ql-bar"><div class="ql-bar-text">' +
            chip('Admin only', 'a') +
            ' <b>Old quotation clean-up:</b> ' +
            ov.counts.notLinked +
            ' not linked. Linking is ' +
            chip(ov.linkingEnabled ? 'ON' : 'OFF', ov.linkingEnabled ? 'g' : 'n') +
            '<br><span class="ql-bar-sub">Information for Admin only. Turn linking on or off in Admin &gt; Masters &gt; Quotation linking. When it is off, the Link buttons disappear for everyone.</span></div>' +
            '<button class="ql-btn" type="button" data-ql-masters>Open Masters</button></div>'
          : '') +
        '<div class="ql-filters" role="group" aria-label="Filter quotations by job card link">' +
        filters
          .map(
            ([key, label]) =>
              '<button class="ql-btn' +
              (st.filter === key ? ' ql-on' : '') +
              '" type="button" data-ql-filter="' +
              key +
              '" aria-pressed="' +
              (st.filter === key) +
              '">' +
              esc(label) +
              '</button>',
          )
          .join('') +
        '</div>';
      host.querySelectorAll('[data-ql-filter]').forEach((button) =>
        button.addEventListener('click', () => {
          st.filter = button.dataset.qlFilter;
          if (onChange) onChange();
        }),
      );
      const masters = host.querySelector('[data-ql-masters]');
      if (masters) masters.addEventListener('click', () => deps.openMasters());
    }

    function linkFilter() {
      return st.filter;
    }

    // ---------------------------------------------------------------- list: job card cell and action
    function cellFor(q, info) {
      const jobs = (info && info.jobs) || [];
      if (jobs.length)
        return (
          '<div class="ql-cell">' +
          jobs
            .map(
              (j) =>
                '<button class="ql-chip ql-g table-link" type="button" data-ql-open-job="' +
                esc(j.jobCardId) +
                '" title="' +
                esc(j.jobCardReference + ' · ' + (j.jobFinalStatus || '')) +
                '">' +
                esc(j.jobCardReference) +
                '</button>',
            )
            .join('') +
          '</div>'
        );
      if (info && info.noJob) return chip('No job (old record)', 'n');
      const units = Number(q.unitCount) || 0;
      return (
        '<div class="ql-cell">' +
        chip('Not linked', 'a') +
        (units > 1 ? ' <span class="ql-hint">' + units + ' units</span>' : '') +
        '</div>'
      );
    }
    function actionFor(q, info) {
      const jobs = (info && info.jobs) || [];
      const isNew = jobs.some((j) => j.linkKind === 'new');
      const canLink = st.overview && st.overview.can.link && st.overview.linkingEnabled && !isNew;
      let html = '<div class="ql-actions">';
      if (canLink)
        html +=
          '<button class="ql-btn ql-sm' +
          (jobs.length ? '' : ' ql-pri') +
          '" type="button" data-ql-link="' +
          esc(q.id) +
          '">Link existing job card</button>';
      html +=
        '<button class="ql-btn ql-sm" type="button" data-ql-open="' +
        esc(q.id) +
        '">Open</button></div>';
      return html;
    }
    async function decorateList(quotations, tbody) {
      st.quotations = quotations;
      if (!st.overview) await loadOverview();
      const ids = quotations.map((q) => q.id);
      if (!ids.length) return;
      try {
        st.state = (await api('/api/quotation-links/state?ids=' + ids.join(','))).state || {};
      } catch {
        st.state = {};
      }
      quotations.forEach((q) => {
        const info = st.state[q.id];
        const cell = tbody.querySelector('[data-qlink-cell="' + q.id + '"]');
        const act = tbody.querySelector('[data-qlink-action="' + q.id + '"]');
        if (cell) cell.innerHTML = cellFor(q, info);
        if (act) act.innerHTML = actionFor(q, info);
      });
      tbody
        .querySelectorAll('[data-ql-open-job]')
        .forEach((b) => b.addEventListener('click', () => deps.openJobCard(b.dataset.qlOpenJob)));
      tbody
        .querySelectorAll('[data-ql-open]')
        .forEach((b) => b.addEventListener('click', () => deps.openQuotation(b.dataset.qlOpen)));
      tbody.querySelectorAll('[data-ql-link]').forEach((b) =>
        b.addEventListener('click', () => {
          const q = quotations.find((x) => x.id === b.dataset.qlLink);
          if (q) openLinkDialog(q, deps.refreshList);
        }),
      );
    }

    // ---------------------------------------------------------------- dialogs
    function modalHost() {
      let mount = document.querySelector('.ql-modal-host');
      if (!mount) {
        mount = document.createElement('div');
        mount.className = 'ql-modal-host';
        document.body.appendChild(mount);
      }
      return mount;
    }
    const closeModal = () => {
      modalHost().innerHTML = '';
    };

    // Board 4: Link existing job card.
    async function openLinkDialog(q, onDone) {
      const mount = modalHost();
      mount.innerHTML =
        '<div class="ql-back" data-ql-close></div><div class="ql-modal" role="dialog" aria-modal="true" aria-labelledby="qlLinkTitle"><p>Loading&hellip;</p></div>';
      mount.querySelector('[data-ql-close]').addEventListener('click', closeModal);
      let data;
      try {
        data = await api('/api/quotations/' + encodeURIComponent(q.id) + '/link-suggestions');
      } catch (error) {
        mount.querySelector('.ql-modal').innerHTML =
          '<p>' +
          esc(error.message || 'Could not load.') +
          '</p><button class="ql-btn" type="button" data-ql-close2>Close</button>';
        mount.querySelector('[data-ql-close2]').addEventListener('click', closeModal);
        return;
      }
      let rows = data.suggested || [];
      let picked = '';
      const units = Number(q.unitCount) || 0;
      const modal = mount.querySelector('.ql-modal');
      const rowHtml = (j) => {
        const note = j.alreadyLinked
          ? 'Already has a quotation'
          : j.warrantyStatus === 'In Warranty'
            ? 'In Warranty job: link for the record only'
            : j.closed || /Repair Completed/.test(j.jobFinalStatus || '')
              ? 'Closed job: link for the record only'
              : '';
        return (
          '<label class="ql-mr' +
          (picked === j.id ? ' ql-sel' : '') +
          '"><input type="radio" name="qlpick" value="' +
          esc(j.id) +
          '"' +
          (picked === j.id ? ' checked' : '') +
          (j.alreadyLinked ? ' disabled' : '') +
          ' aria-label="Pick ' +
          esc(j.jobCardReference) +
          '"><b>' +
          esc(j.jobCardReference) +
          '</b><span>' +
          esc([j.modelNo, j.itemDescription].filter(Boolean).join(' · ') || j.customerName || '') +
          ' ' +
          (j.why
            ? j.why
                .split(' · ')
                .map((w) => chip(w[0].toUpperCase() + w.slice(1), 'g'))
                .join(' ')
            : '') +
          (note ? '<br><span class="ql-mnote">' + esc(note) + '</span>' : '') +
          '</span><span>' +
          statusChip(j.jobFinalStatus) +
          '</span></label>'
        );
      };
      const paint = () => {
        modal.innerHTML =
          '<div class="ql-mhead"><div><div class="ql-lbl">Link existing job card</div><h2 id="qlLinkTitle">Link ' +
          esc(q.quotationReference) +
          ' to its job card</h2></div><button class="ql-btn" type="button" data-ql-close2>Close</button></div>' +
          '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
          chip(q.quotationStatus || 'Pending', 'n') +
          (q.customerType ? ' ' + chip(q.customerType, 'b') : '') +
          ' ' +
          chip(q.customerName || '', 'n') +
          ' ' +
          chip(units + (units === 1 ? ' unit' : ' units'), 'n') +
          ' ' +
          chip('AED ' + Number(q.grandTotal || 0).toFixed(2), 'n') +
          '</div>' +
          '<div class="ql-warn">Linking is for the record. It does not change the job card&rsquo;s charges or status, even for a Delivered or In Warranty job. Every link is logged, and Service Head and Admin are notified.</div>' +
          '<div class="ql-lbl" style="margin-top:18px">Suggested matches (same customer, phone or model)</div>' +
          '<div class="ql-list">' +
          (rows.length
            ? rows.map(rowHtml).join('')
            : '<div class="ql-mr" style="grid-template-columns:1fr;cursor:default">No job card looks like this quotation. Search for one below.</div>') +
          '</div>' +
          '<div style="margin-top:14px;display:flex;gap:10px;align-items:flex-end"><label class="ql-field" style="flex:1;margin-top:0"><span class="ql-lbl">Not listed? Search any job card</span><input class="ql-in" data-ql-search placeholder="Job card number, customer or phone"></label><button class="ql-btn" type="button" data-ql-find>Search</button></div>' +
          '<label class="ql-field"><span class="ql-lbl">Note (optional)</span><textarea data-ql-note maxlength="500"></textarea></label>' +
          '<div class="ql-err" data-ql-err hidden></div>' +
          '<div class="ql-mfoot"><span class="ql-bar-sub">' +
          (units > 1
            ? 'This quotation has ' +
              units +
              ' units. Link one job card for each unit line, one after another.'
            : 'This quotation has 1 unit.') +
          '</span><div style="display:flex;gap:10px"><button class="ql-btn" type="button" data-ql-close2>Cancel</button><button class="ql-btn ql-pri" type="button" data-ql-save' +
          (picked ? '' : ' disabled') +
          '>Link job card</button></div></div>';
        modal
          .querySelectorAll('[data-ql-close2]')
          .forEach((b) => b.addEventListener('click', closeModal));
        modal.querySelectorAll('input[name="qlpick"]').forEach((r) =>
          r.addEventListener('change', () => {
            picked = r.value;
            const note = modal.querySelector('[data-ql-note]').value;
            const search = modal.querySelector('[data-ql-search]').value;
            paint();
            modal.querySelector('[data-ql-note]').value = note;
            modal.querySelector('[data-ql-search]').value = search;
          }),
        );
        const err = modal.querySelector('[data-ql-err]');
        modal.querySelector('[data-ql-find]').addEventListener('click', async () => {
          const term = modal.querySelector('[data-ql-search]').value.trim();
          if (term.length < 2) return;
          try {
            const found = await api(
              '/api/quotations/' +
                encodeURIComponent(q.id) +
                '/link-suggestions?search=' +
                encodeURIComponent(term),
            );
            rows = found.found || [];
            const note = modal.querySelector('[data-ql-note]').value;
            paint();
            modal.querySelector('[data-ql-note]').value = note;
            modal.querySelector('[data-ql-search]').value = term;
          } catch (error) {
            err.textContent = error.message || 'Search failed.';
            err.hidden = false;
          }
        });
        modal.querySelector('[data-ql-save]').addEventListener('click', async (event) => {
          event.target.disabled = true;
          try {
            await api('/api/quotations/' + encodeURIComponent(q.id) + '/link-job', {
              method: 'POST',
              body: JSON.stringify({
                jobCardId: picked,
                note: modal.querySelector('[data-ql-note]').value.trim(),
              }),
            });
            closeModal();
            if (onDone) onDone();
          } catch (error) {
            err.textContent = error.message || 'Could not link.';
            err.hidden = false;
            event.target.disabled = false;
          }
        });
      };
      paint();
    }

    // Board 6 (left): Unlink needs a reason.
    function openUnlinkDialog(q, job, onDone) {
      const mount = modalHost();
      mount.innerHTML =
        '<div class="ql-back" data-ql-close></div><div class="ql-modal" style="width:min(560px,94vw)" role="dialog" aria-modal="true" aria-labelledby="qlUnlinkTitle">' +
        '<div class="ql-lbl">Unlink job card</div><h2 id="qlUnlinkTitle" style="font-size:22px">Unlink ' +
        esc(job.jobCardReference) +
        ' from ' +
        esc(q.quotationReference) +
        '?</h2>' +
        '<div class="ql-warn">The job card and the quotation stay as they are. Only the link is removed. The unlink is written to the Quotation link log, and Service Head and Admin are notified.</div>' +
        '<label class="ql-field"><span class="ql-lbl">Reason (required)</span><textarea data-ql-reason maxlength="500" placeholder="Why is this link being removed?"></textarea></label>' +
        '<div class="ql-err" data-ql-err hidden></div>' +
        '<div class="ql-mfoot"><span></span><div style="display:flex;gap:10px"><button class="ql-btn" type="button" data-ql-close2>Cancel</button><button class="ql-btn ql-pri" type="button" data-ql-go>Unlink</button></div></div></div>';
      mount.querySelector('[data-ql-close]').addEventListener('click', closeModal);
      mount.querySelector('[data-ql-close2]').addEventListener('click', closeModal);
      const err = mount.querySelector('[data-ql-err]');
      mount.querySelector('[data-ql-go]').addEventListener('click', async (event) => {
        const reason = mount.querySelector('[data-ql-reason]').value.trim();
        if (reason.length < 3) {
          err.textContent = 'Write the reason for unlinking.';
          err.hidden = false;
          return;
        }
        event.target.disabled = true;
        try {
          await api('/api/quotations/' + encodeURIComponent(q.id) + '/unlink-job', {
            method: 'POST',
            body: JSON.stringify({ jobCardId: job.jobCardId, reason }),
          });
          closeModal();
          if (onDone) onDone();
        } catch (error) {
          err.textContent = error.message || 'Could not unlink.';
          err.hidden = false;
          event.target.disabled = false;
        }
      });
    }

    // Board 1: pick the job cards to quote (step 1 of 2).
    function customerKey(j) {
      return (
        (j.customerName || '').trim().toLowerCase() +
        '|' +
        (j.customerType || '').trim().toLowerCase()
      );
    }
    function whyNot(j) {
      if (j.quotationReference) return 'Already has quotation ' + j.quotationReference;
      if (j.warrantyStatus !== 'Out Warranty')
        return 'In Warranty. Change it to Out Warranty on the job card first.';
      if (j.jobFinalStatus !== 'Customer approval pending')
        return 'Status is ' + j.jobFinalStatus + '. Set it to Customer approval pending first.';
      return '';
    }
    async function openPicker(options) {
      const mount = modalHost();
      mount.innerHTML =
        '<div class="ql-back" data-ql-close></div><div class="ql-modal" style="width:min(1160px,96vw)" role="dialog" aria-modal="true" aria-labelledby="qlPickTitle"><p>Loading&hellip;</p></div>';
      const modal = mount.querySelector('.ql-modal');
      const cancel = () => {
        closeModal();
        if (options.onCancel) options.onCancel();
      };
      mount.querySelector('[data-ql-close]').addEventListener('click', cancel);
      let jobs = [];
      let ticked = new Set((options.preselect || []).map(String));
      let tab = 'ready';
      let search = '';
      const load = async () => {
        try {
          jobs =
            (await api('/api/quotation-links/pick-jobs?search=' + encodeURIComponent(search)))
              .jobs || [];
        } catch (error) {
          modal.innerHTML =
            '<p>' +
            esc(error.message || 'Could not load the job cards.') +
            '</p><button class="ql-btn" type="button" data-ql-x>Close</button>';
          modal.querySelector('[data-ql-x]').addEventListener('click', cancel);
          return false;
        }
        return true;
      };
      const paint = () => {
        const ready = (j) => !whyNot(j);
        const tickedJobs = jobs.filter((j) => ticked.has(j.id) && ready(j));
        const key = tickedJobs.length ? customerKey(tickedJobs[0]) : '';
        const shown = jobs.filter((j) =>
          tab === 'ready' ? ready(j) : tab === 'not' ? !ready(j) : true,
        );
        const nReady = jobs.filter(ready).length;
        const row = (j) => {
          let reason = whyNot(j);
          if (!reason && key && customerKey(j) !== key)
            reason = 'Different customer from the ticked jobs';
          const on = ticked.has(j.id) && !whyNot(j);
          return (
            '<div class="ql-prow' +
            (on ? ' ql-on' : reason ? ' ql-off' : '') +
            '"><input type="checkbox" data-ql-tick="' +
            esc(j.id) +
            '"' +
            (on ? ' checked' : '') +
            (reason ? ' disabled' : '') +
            ' aria-label="' +
            (reason
              ? esc(j.jobCardReference) + ' cannot be ticked'
              : 'Tick ' + esc(j.jobCardReference)) +
            '"><b>' +
            esc(j.jobCardReference) +
            '</b><span>' +
            esc(j.customerName || '') +
            (reason ? '<br><i>' + esc(reason) + '</i>' : '') +
            '</span><span>' +
            (j.customerType ? chip(j.customerType, j.customerType === 'B2B' ? 'b' : 'g') : '') +
            '</span><span>' +
            esc([j.modelNo, j.brand].filter(Boolean).join(' · ') || j.itemDescription || '') +
            '</span><span>' +
            chip(j.jobFinalStatus, j.jobFinalStatus === 'Customer approval pending' ? 'a' : 'n') +
            '</span><span>' +
            chip(j.warrantyStatus || '', j.warrantyStatus === 'Out Warranty' ? 'a' : 'g') +
            '</span><span>' +
            j.openDays +
            (j.openDays === 1 ? ' day' : ' days') +
            '</span></div>'
          );
        };
        const tab_ = (k, label, n) =>
          '<button class="ql-btn' +
          (tab === k ? ' ql-on' : '') +
          '" type="button" style="padding:6px 12px" data-ql-tab="' +
          k +
          '" aria-pressed="' +
          (tab === k) +
          '">' +
          label +
          ' (' +
          n +
          ')</button>';
        modal.innerHTML =
          '<div class="ql-mhead"><div><div class="ql-lbl">New quotation &middot; Step 1 of 2</div><h2 id="qlPickTitle">Select the job cards to quote</h2></div><button class="ql-btn" type="button" data-ql-x>Close</button></div>' +
          '<div class="ql-info" style="margin-top:16px">A quotation is raised only from jobs in Customer approval pending. If a unit needs a quotation, first set its job status to Customer approval pending. Tick one job, or several jobs of the same customer for one combined quotation. Only Out Warranty jobs can be ticked.</div>' +
          '<div style="margin-top:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input class="ql-in" style="width:380px;max-width:100%" data-ql-search placeholder="Search job no., customer, phone or model" value="' +
          esc(search) +
          '" aria-label="Search job cards">' +
          tab_('ready', 'Ready to quote', nReady) +
          tab_('not', 'Not ready', jobs.length - nReady) +
          tab_('all', 'All open', jobs.length) +
          '</div>' +
          '<div class="ql-list ql-pwrap" style="margin-top:16px"><div class="ql-prow ql-head ql-lbl"><span></span><span>Job card</span><span>Customer</span><span>Type</span><span>Unit</span><span>Status</span><span>Warranty</span><span>Open</span></div>' +
          (shown.length
            ? shown.map(row).join('')
            : '<div class="ql-prow" style="grid-template-columns:1fr">No job cards here. Check the Not ready tab, or search again.</div>') +
          '</div><div class="ql-mfoot"><div style="font-size:14px">' +
          (tickedJobs.length
            ? '<b>' +
              tickedJobs.length +
              (tickedJobs.length === 1 ? ' job' : ' jobs') +
              ' ticked</b> &middot; ' +
              esc(tickedJobs[0].customerName || '') +
              ' &middot; ' +
              esc(tickedJobs[0].customerType || '') +
              ' &middot; Out Warranty ' +
              chip('Same customer, type and warranty', 'g')
            : 'No job ticked yet.') +
          '</div><div style="display:flex;gap:10px"><button class="ql-btn" type="button" data-ql-x2>Cancel</button><button class="ql-btn ql-pri" type="button" data-ql-go' +
          (tickedJobs.length ? '' : ' disabled') +
          '>Continue to quotation &rarr;</button></div></div>';
        modal
          .querySelectorAll('[data-ql-x],[data-ql-x2]')
          .forEach((b) => b.addEventListener('click', cancel));
        modal.querySelectorAll('[data-ql-tab]').forEach((b) =>
          b.addEventListener('click', () => {
            tab = b.dataset.qlTab;
            paint();
          }),
        );
        modal.querySelectorAll('[data-ql-tick]').forEach((b) =>
          b.addEventListener('change', () => {
            if (b.checked) ticked.add(b.dataset.qlTick);
            else ticked.delete(b.dataset.qlTick);
            paint();
          }),
        );
        const box = modal.querySelector('[data-ql-search]');
        box.addEventListener('keydown', async (event) => {
          if (event.key !== 'Enter') return;
          search = box.value.trim();
          if (await load()) {
            paint();
            modal.querySelector('[data-ql-search]').focus();
          }
        });
        modal.querySelector('[data-ql-go]').addEventListener('click', () => {
          closeModal();
          options.onContinue(tickedJobs);
        });
      };
      if (await load()) {
        if (ticked.size && !jobs.some((j) => ticked.has(j.id))) {
          // The job asked for is not in the open list (for example a closed job): show it as not ready.
          tab = 'all';
        }
        paint();
      }
    }

    // Board 2 (top): the job cards on the quotation being made, with Remove and Change job cards.
    function renderPicked(host, picked, handlers) {
      if (!host) return;
      if (!picked.length) {
        host.innerHTML = '';
        host.hidden = true;
        return;
      }
      host.hidden = false;
      host.className = 'ql-picked';
      host.innerHTML =
        '<div class="ql-card" style="margin-bottom:12px"><div class="ql-lhead"><div><div class="ql-lbl">Step 2 of 2 &middot; Linked job cards</div><h3>' +
        picked.length +
        (picked.length === 1 ? ' job card' : ' job cards') +
        ' on this quotation</h3></div>' +
        '<button class="ql-btn" type="button" data-ql-change>&larr; Change job cards</button></div>' +
        '<div class="ql-jr ql-lbl" style="background:#f4f7fb"><span>Job card</span><span>Unit</span><span>Status</span><span>Warranty</span><span></span></div>' +
        picked
          .map(
            (j) =>
              '<div class="ql-jr"><b>' +
              esc(j.jobCardReference) +
              '</b><span>' +
              esc(
                [j.modelNo, j.brand].filter(Boolean).join(' \u00b7 ') || j.itemDescription || '',
              ) +
              '</span><span>' +
              chip(j.jobFinalStatus, 'a') +
              '</span><span>' +
              chip(j.warrantyStatus || '', 'a') +
              '</span><span class="ql-actions">' +
              (picked.length > 1
                ? '<button class="ql-btn ql-sm" type="button" data-ql-remove="' +
                  esc(j.id) +
                  '">Remove</button>'
                : '') +
              '</span></div>',
          )
          .join('') +
        '<div class="ql-foot">Customer, customer type and warranty come from the job cards and cannot be changed here. Each job card can belong to one quotation only.</div></div>';
      host.querySelector('[data-ql-change]').addEventListener('click', handlers.onChange);
      host
        .querySelectorAll('[data-ql-remove]')
        .forEach((b) => b.addEventListener('click', () => handlers.onRemove(b.dataset.qlRemove)));
    }

    // ---------------------------------------------------------------- quotation details: linked job cards panel (board 3)
    async function renderPanel(quotation) {
      const host = document.getElementById('quotationLinkedJobs');
      if (!host) return;
      host.hidden = true;
      host.innerHTML = '';
      if (!st.overview) await loadOverview();
      let info;
      try {
        info = (await api('/api/quotation-links/state?ids=' + encodeURIComponent(quotation.id)))
          .state[quotation.id];
      } catch {
        return;
      }
      const jobs = (info && info.jobs) || [];
      const units = Math.max(Number(quotation.unitCount) || 0, 1);
      const can = (st.overview && st.overview.can) || {};
      const isNew = jobs.some((j) => j.linkKind === 'new');
      const canLink = can.link && st.overview.linkingEnabled && !isNew;
      if (!jobs.length && !canLink && !(info && info.noJob)) {
        host.innerHTML =
          '<div class="ql-card"><div class="ql-lhead"><div><h3>Linked job cards</h3><p>No job card is linked to this quotation. Quotations are made from job cards, so new work always has one.</p></div>' +
          chip('Not linked', 'a') +
          '</div></div>';
        host.className = 'ql-linked';
        host.hidden = false;
        return;
      }
      const rows = jobs
        .map(
          (j, i) =>
            '<div class="ql-jr"><span class="ql-num">' +
            (i + 1) +
            '</span><span><b>' +
            esc(j.jobCardReference) +
            '</b> ' +
            statusChip(j.jobFinalStatus) +
            (j.itemDescription || j.modelNo
              ? ' <span class="ql-hint">' + esc(j.modelNo || j.itemDescription) + '</span>'
              : '') +
            '</span><span class="ql-hint">' +
            (j.linkKind === 'unit'
              ? 'Created from this quotation'
              : 'Linked' +
                (j.linkedBy ? ' by ' + esc(j.linkedBy) : '') +
                (j.linkedAt ? ', ' + esc(dayOf(j.linkedAt)) : '')) +
            '</span><span class="ql-actions"><button class="ql-btn ql-sm" type="button" data-ql-open-job="' +
            esc(j.jobCardId) +
            '">Open job card</button>' +
            (can.unlink && j.linkKind !== 'unit'
              ? '<button class="ql-btn ql-sm" type="button" data-ql-unlink="' +
                esc(j.jobCardId) +
                '">Unlink</button>'
              : '') +
            '</span></div>',
        )
        .join('');
      const remaining = Math.max(units - jobs.length, 0);
      const linkRow =
        canLink && (remaining > 0 || !jobs.length)
          ? '<div class="ql-jr"><span class="ql-num">' +
            (jobs.length + 1) +
            '</span><span>' +
            chip('Not linked', 'a') +
            '</span><span></span><span class="ql-actions"><button class="ql-btn ql-sm ql-pri" type="button" data-ql-link-panel>Link job card</button>' +
            (!jobs.length && can.link
              ? '<button class="ql-btn ql-sm" type="button" data-ql-nojob="' +
                (info && info.noJob ? 'off' : 'on') +
                '">' +
                (info && info.noJob ? 'Remove "no job" mark' : 'Mark: no job (old record)') +
                '</button>'
              : '') +
            '</span></div>'
          : '';
      host.className = 'ql-linked';
      host.innerHTML =
        '<div class="ql-card"><div class="ql-lhead"><div><h3>Linked job cards &middot; ' +
        esc(quotation.quotationReference) +
        '</h3><p>' +
        (units > 1
          ? 'One job card for each unit. The CCE creates the jobs; the quotation is linked to them.'
          : 'The job card this quotation was raised for.') +
        '</p></div>' +
        chip(jobs.length + ' of ' + units + ' linked', jobs.length >= units ? 'g' : 'a') +
        '</div>' +
        rows +
        linkRow +
        '<div class="ql-foot">Linking needs the &ldquo;Link quotation&rdquo; permission. Only Service Head, Admin or roles with the &ldquo;Unlink quotation&rdquo; permission can remove a link.</div></div>';
      host.hidden = false;
      host
        .querySelectorAll('[data-ql-open-job]')
        .forEach((b) => b.addEventListener('click', () => deps.openJobCard(b.dataset.qlOpenJob)));
      host.querySelectorAll('[data-ql-unlink]').forEach((b) =>
        b.addEventListener('click', () => {
          const job = jobs.find((j) => j.jobCardId === b.dataset.qlUnlink);
          if (job) openUnlinkDialog(quotation, job, () => renderPanel(quotation));
        }),
      );
      const lp = host.querySelector('[data-ql-link-panel]');
      if (lp)
        lp.addEventListener('click', () => openLinkDialog(quotation, () => renderPanel(quotation)));
      const nj = host.querySelector('[data-ql-nojob]');
      if (nj)
        nj.addEventListener('click', async () => {
          try {
            await api('/api/quotations/' + encodeURIComponent(quotation.id) + '/no-job', {
              method: 'POST',
              body: JSON.stringify({ noJob: nj.dataset.qlNojob === 'on' }),
            });
            renderPanel(quotation);
          } catch {
            /* the message shows on the next load */
          }
        });
    }

    // ---------------------------------------------------------------- Admin > Masters > Quotation linking (board 7)
    async function renderSettings(root) {
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      let ov;
      try {
        ov = await api('/api/quotation-links/overview');
      } catch (error) {
        root.innerHTML = '<p class="form-note">' + esc(error.message || 'Could not load.') + '</p>';
        return;
      }
      st.overview = ov;
      const on = ov.linkingEnabled;
      root.innerHTML =
        '<div class="ql-card ql-set"><div><h3>Quotation linking settings</h3><div class="ql-sub">Admin &gt; Masters &gt; Quotation linking. Only Admin sees this tab. The switch controls the &ldquo;Link existing job card&rdquo; button on old quotations that have no job card.</div></div>' +
        '<div class="ql-st ql-sw"><div class="ql-sw-l"><button type="button" class="ql-switch" role="switch" aria-checked="' +
        on +
        '" aria-label="Old quotation linking" data-ql-switch style="background:' +
        (on ? '#1f9d55' : '#9aa8b9') +
        '"><span style="left:' +
        (on ? '23px' : '3px') +
        '"></span></button><div><div class="ql-lbl">Old quotation linking</div><div style="font-size:14px;font-weight:700;margin-top:2px">Linking is ' +
        chip(on ? 'ON' : 'OFF', on ? 'g' : 'n') +
        '</div></div></div><button class="ql-btn" type="button" data-ql-toggle>' +
        (on ? 'Turn linking off' : 'Turn linking on') +
        '</button></div>' +
        '<div class="ql-counts"><div class="ql-st"><div class="ql-lbl">Not linked (old quotations)</div><div class="ql-count">' +
        ov.counts.notLinked +
        '</div></div><div class="ql-st"><div class="ql-lbl">Linked</div><div class="ql-count">' +
        ov.counts.linked +
        '</div></div><div class="ql-st"><div class="ql-lbl">No job (old record)</div><div class="ql-count">' +
        ov.counts.noJob +
        '</div></div></div>' +
        '<div class="ql-info">When linking is off, the Link buttons disappear for everyone, including Admin. Unlink still works for Service Head and Admin. Turn linking on again whenever a correction is needed. A change applies at once and is logged.</div>' +
        '<div style="font-size:14px;line-height:1.7"><b>Who can link:</b> roles with the &ldquo;Link quotation&rdquo; permission (set under Roles).<br><b>Who can unlink:</b> Service Head, Admin and roles with the &ldquo;Unlink quotation&rdquo; permission.</div>' +
        '<div class="ql-log"><div class="ql-log-t">Switch change log</div><div class="ql-lg ql-lbl"><span>When</span><span>Who</span><span>Change</span></div>' +
        (ov.switchLog.length
          ? ov.switchLog
              .map(
                (r) =>
                  '<div class="ql-lg"><span>' +
                  esc(stamp(r.occurredAt)) +
                  '</span><span>' +
                  esc(r.actorName) +
                  '</span><span>' +
                  chip(
                    r.action === 'switch_on' ? 'ON' : 'OFF',
                    r.action === 'switch_on' ? 'g' : 'n',
                  ) +
                  ' ' +
                  esc(r.note || '') +
                  '</span></div>',
              )
              .join('')
          : '<div class="ql-lg" style="grid-template-columns:1fr">No change yet. Linking starts ON.</div>') +
        '</div><div class="ql-err" data-ql-err hidden></div></div>';
      const flip = async () => {
        try {
          await api('/api/quotation-links/switch', {
            method: 'PUT',
            body: JSON.stringify({ enabled: !on }),
          });
          await renderSettings(root);
        } catch (error) {
          const err = root.querySelector('[data-ql-err]');
          err.textContent = error.message || 'Could not change the switch.';
          err.hidden = false;
        }
      };
      root.querySelector('[data-ql-switch]').addEventListener('click', flip);
      root.querySelector('[data-ql-toggle]').addEventListener('click', flip);
    }

    return {
      renderBar,
      linkFilter,
      decorateList,
      renderPanel,
      renderSettings,
      openLinkDialog,
      openUnlinkDialog,
      openPicker,
      renderPicked,
    };
  }

  window.JdQuotationLinks = { create };
})();
