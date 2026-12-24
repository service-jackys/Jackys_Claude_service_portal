/* Fleet (modification #427): overview of the company vehicles and one page per vehicle with its
 * maintenance, service history and documents. Loaded before app.js; app.js calls JdFleet.create({...})
 * once and then render(root). The server works out every status.
 */
(function () {
  'use strict';

  const ITEMS = {
    engine_oil: 'Engine oil and filter',
    filters: 'Air and cabin filters',
    fuel_filter: 'Diesel fuel filter',
    brakes: 'Brakes checked',
    ac: 'AC and cooling',
    battery: 'Battery tested',
    tyre_rotation: 'Tyres rotated',
    tyre_replacement: 'Tyres replaced',
  };
  const DOC_TYPES = {
    mulkiya: 'Mulkiya (registration card)',
    insurance: 'Insurance',
    inspection: 'Inspection',
    invoice: 'Service invoice',
    other: 'Other',
  };
  const fmt = (day) =>
    day
      ? new Date(day.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : '';
  const num = (value) =>
    value === null || value === undefined ? '' : value.toLocaleString('en-US');
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

  function create(deps) {
    const esc = deps.escapeHtml;
    const st = { root: null, openId: null, data: null };
    const canWrite = () => deps.canWrite();
    const dash = '<span class="fl-mu fl-dash">&mdash;</span>';
    const pill = (status) => `<span class="fl-st fl-${status.level}">${esc(status.label)}</span>`;
    const send = (url, method, body) =>
      deps.apiRequest(url, { method, body: body ? JSON.stringify(body) : undefined });

    function failed(error) {
      st.root.innerHTML = `<p class="fl-msg">${esc(error.message)}</p>`;
    }

    // ------------------------------------------------------------------ overview
    async function render(root) {
      st.root = root;
      st.openId = null;
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      try {
        st.data = await deps.apiRequest('/api/fleet');
      } catch (error) {
        return failed(error);
      }
      const { vehicles, totals, doNext } = st.data;
      const kpi = (label, value) =>
        `<div class="fl-card fl-kpi"><div class="fl-mu">${label}</div><div class="fl-num">${value}</div></div>`;
      const rows = vehicles
        .map((v) => {
          const next = v.next
            ? `${esc(v.next.label)}<div class="fl-mu">${esc(
                [v.next.nextKm !== null ? `at ${num(v.next.nextKm)} km` : '', fmt(v.next.nextOn)]
                  .filter(Boolean)
                  .join(' or '),
              )}</div>`
            : dash;
          const expiry = (day, label) =>
            day ? `<span class="phone-only">${label}</span>${fmt(day)}` : '';
          return `<tr${v.active ? '' : ' class="fl-off"'}>
            <td data-card="ref"><button type="button" class="table-link" data-fl-open="${esc(v.id)}">${esc(v.plateNo)}</button><div class="fl-mu">${esc([v.makeModel, v.bodyType].filter(Boolean).join(', '))}</div></td>
            <td data-card="customer">${v.mainDriver ? esc(v.mainDriver) : dash}</td>
            <td data-card="text">${v.currentKm === null ? dash : `${num(v.currentKm)}<span class="phone-only">km</span>`}</td>
            <td data-card="when">${next}</td>
            <td data-card="final">${expiry(v.registrationExpiry, 'Registration') || dash}</td>
            <td data-card="contacted">${expiry(v.insuranceExpiry, 'Insurance') || dash}</td>
            <td data-card="status">${v.active ? pill(v.status) : pill({ level: 'none', label: 'Not in use' })}</td></tr>`;
        })
        .join('');
      root.innerHTML = `<div class="fl">
        <div class="fl-hd"><div><h3>Fleet overview</h3><div class="fl-mu">${totals.vehicles} ${totals.vehicles === 1 ? 'vehicle' : 'vehicles'} &middot; all registered in Dubai &middot; ${fmt(st.data.today)}</div></div>
          ${canWrite() ? '<button type="button" class="button button-primary" data-fl-add>Add vehicle</button>' : ''}</div>
        <div class="fl-kpis">
          ${kpi('Service overdue / due soon', `${totals.overdue} / ${totals.dueSoon}`)}
          ${kpi('Documents expiring in 60 days', totals.documentsExpiring)}
          ${kpi('Service cost this year', `AED ${num(Math.round(totals.costThisYear))}`)}
        </div>
        <div class="fl-card"><div class="fl-hd"><h4>Vehicles</h4><span class="fl-mu">Click a vehicle to open its page</span></div>
          ${
            vehicles.length
              ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Vehicle</th><th>Main driver</th><th>Current km</th><th>Next service</th><th>Registration</th><th>Insurance</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
              : '<p class="fl-mu">No vehicles yet. Add each vehicle with its plate number; the other details can be filled in later.</p>'
          }</div>
        ${
          doNext.length
            ? `<div class="fl-card"><div class="fl-hd"><h4>Do next</h4></div>${doNext
                .map(
                  (d) =>
                    `<div class="fl-next"><span class="fl-st fl-${d.level}">${esc(d.badge)}</span> <button type="button" class="fl-link" data-fl-open="${esc(d.vehicleId)}">${esc(d.text)}${d.expiresOn ? ` ${fmt(d.expiresOn)}` : ''}.</button></div>`,
                )
                .join('')}</div>`
            : ''
        }</div>`;
      root.querySelector('[data-fl-add]')?.addEventListener('click', () => vehicleForm(null));
      root
        .querySelectorAll('[data-fl-open]')
        .forEach((b) => b.addEventListener('click', () => openVehicle(b.dataset.flOpen)));
    }

    // ------------------------------------------------------------------ one vehicle
    async function openVehicle(id) {
      st.openId = id;
      let data;
      try {
        data = await deps.apiRequest(`/api/fleet/vehicles/${id}`);
      } catch (error) {
        return failed(error);
      }
      const v = data.vehicle;
      const root = st.root;
      const rows = v.maintenance
        .map(
          (m) => `<tr><td data-card="ref">${esc(m.label)}</td>
            <td data-card="text">${esc(m.interval)}</td>
            <td data-card="when">${m.lastOn ? `<span class="phone-only">Last done</span>${[m.lastWhat, m.lastKm !== null ? `${num(m.lastKm)} km` : '', fmt(m.lastOn)].filter(Boolean).join(' &middot; ')}` : dash}</td>
            <td data-card="final">${m.nextKm !== null || m.nextOn ? `<span class="phone-only">Next due</span>${[m.nextKm !== null ? `${num(m.nextKm)} km` : '', fmt(m.nextOn)].filter(Boolean).join(' or ')}` : dash}</td>
            <td data-card="status">${pill(m.status)}</td></tr>`,
        )
        .join('');
      const history = data.services
        .map(
          (s) => `<tr><td data-card="ref">${fmt(s.servicedOn)}</td>
            <td data-card="status">${s.km === null ? '' : `${num(s.km)}<span class="phone-only">km</span>`}</td>
            <td data-card="customer">${esc([...s.items.map((i) => ITEMS[i] || i), s.workDone].filter(Boolean).join(', '))}</td>
            <td data-card="text">${esc(s.garage || '')}</td>
            <td data-card="when">${esc(s.invoiceNo || '')}</td>
            <td data-card="final">${s.cost === null ? '' : `<span class="phone-only">AED</span>${num(s.cost)}`}</td>
            <td data-card="actions">${canWrite() ? `<button type="button" class="fl-link" data-fl-edit="${esc(s.id)}">Edit</button><button type="button" class="fl-link" data-fl-del="${esc(s.id)}">Delete</button>` : ''}</td></tr>`,
        )
        .join('');
      const box = (label, value) =>
        `<div class="fl-k"><small>${label}</small><b>${value}</b></div>`;
      const expiry = (day, status) =>
        day
          ? `Expires ${fmt(day)}${status.level === 'green' ? '' : ' ' + pill(status)}`
          : 'Not entered';
      const files = data.documents
        .map(
          (d) => `<li><span class="fl-mu">${esc(DOC_TYPES[d.docType] || d.docType)}</span>
            <a href="${esc(d.url)}" target="_blank" rel="noopener" data-fl-view="${esc(d.id)}">${esc(d.fileName)}</a>
            <span class="fl-mu">${fmt(d.uploadedAt)}${d.uploadedByName ? ` by ${esc(d.uploadedByName)}` : ''}</span>
            ${canWrite() ? `<button type="button" class="fl-link" data-fl-docdel="${esc(d.id)}">Delete</button>` : ''}</li>`,
        )
        .join('');
      const line = [
        v.bodyType,
        v.modelYear,
        v.mainDriver ? `main driver: ${v.mainDriver}` : '',
        v.currentKm === null ? 'km not entered' : `${num(v.currentKm)} km (${fmt(v.currentKmOn)})`,
        v.active ? '' : 'not in use',
      ]
        .filter(Boolean)
        .join(' · ');
      root.innerHTML = `<div class="fl">
        <button type="button" class="fl-link" data-fl-back>&larr; All vehicles</button>
        <div class="fl-hd"><div><h3>${esc([v.plateNo, v.makeModel].filter(Boolean).join(' · '))}</h3><div class="fl-mu">${esc(line)}</div>${v.notes ? `<div class="fl-mu">${esc(v.notes)}</div>` : ''}</div>
          ${canWrite() ? '<div class="fl-btns"><button type="button" class="button button-outline" data-fl-vehicle>Edit vehicle</button><button type="button" class="button button-primary" data-fl-service>Add service</button></div>' : ''}</div>
        <div class="fl-card"><div class="fl-hd"><h4>Maintenance</h4><span class="fl-mu">Due soon = within 500 km or 14 days</span></div>
          <div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards" data-no-sort><thead><tr><th>Item</th><th>Interval</th><th>Last done</th><th>Next due</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></div>
        <div class="fl-card"><div class="fl-hd"><h4>Service history</h4></div>
          ${history ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Date</th><th>km</th><th>Work done</th><th>Garage</th><th>Invoice</th><th>Cost AED</th><th><span class="visually-hidden">Actions</span></th></tr></thead><tbody>${history}</tbody></table></div>` : '<p class="fl-mu">No service entered yet. Start with the last service done on this vehicle.</p>'}</div>
        <div class="fl-card"><div class="fl-hd"><h4>Documents</h4>${canWrite() ? '<button type="button" class="button button-outline" data-fl-upload>Upload document</button>' : ''}</div>
          <div class="fl-grid">
            ${box('Mulkiya (registration)', expiry(v.registrationExpiry, v.registration))}
            ${box('Mulkiya photo', data.documents.some((d) => d.docType === 'mulkiya') ? 'Uploaded' : 'Not uploaded')}
            ${box('Insurance', expiry(v.insuranceExpiry, v.insurance))}
            ${box('Last inspection', v.lastInspectionOn ? `${fmt(v.lastInspectionOn)}${v.lastInspectionResult ? ` · ${v.lastInspectionResult}` : ''}` : 'Not entered')}
          </div>
          ${files ? `<ul class="fl-files">${files}</ul>` : ''}</div></div>`;

      const again = () => openVehicle(id);
      const on = (selector, fn) =>
        root.querySelectorAll(selector).forEach((el) => el.addEventListener('click', () => fn(el)));
      on('[data-fl-back]', () => render(root));
      on('[data-fl-vehicle]', () => vehicleForm(v));
      on('[data-fl-service]', () => serviceForm(v, null));
      on('[data-fl-upload]', () => uploadForm(v));
      on('[data-fl-edit]', (el) =>
        serviceForm(
          v,
          data.services.find((s) => s.id === el.dataset.flEdit),
        ),
      );
      // Deleting asks a second click on the same button.
      const twice = (el, url) => {
        if (!el.dataset.sure) {
          el.dataset.sure = '1';
          el.textContent = 'Delete? Click again';
          return;
        }
        send(url, 'DELETE').then(again).catch(failed);
      };
      on('[data-fl-del]', (el) => twice(el, `/api/fleet/services/${el.dataset.flDel}`));
      on('[data-fl-docdel]', (el) => twice(el, `/api/fleet/documents/${el.dataset.flDocdel}`));
    }

    // ------------------------------------------------------------------ dialogs
    function dialog(title, body, submitLabel, onSubmit) {
      const host = document.createElement('div');
      host.innerHTML = `<div class="fl-backdrop"></div><form class="fl-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
        <div class="fl-hd"><h4>${esc(title)}</h4><button type="button" class="fl-link" data-fl-close aria-label="Close">&times;</button></div>
        <div class="fl-fields">${body}</div>
        <p class="fl-msg" role="alert" hidden></p>
        <div class="fl-actions"><button type="button" class="button button-outline" data-fl-close>Cancel</button><button type="submit" class="button button-primary">${submitLabel}</button></div></form>`;
      document.body.appendChild(host);
      const form = host.querySelector('form');
      const message = host.querySelector('.fl-msg');
      const close = () => {
        host.remove();
        document.removeEventListener('keydown', escape);
      };
      const escape = (event) => event.key === 'Escape' && close();
      document.addEventListener('keydown', escape);
      host.querySelectorAll('[data-fl-close]').forEach((b) => b.addEventListener('click', close));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        message.hidden = true;
        try {
          await onSubmit(new FormData(form));
          close();
        } catch (error) {
          message.textContent = error.message;
          message.hidden = false;
          submit.disabled = false;
        }
      });
      form.querySelector('input, select')?.focus();
    }
    const field = (label, name, value, type = 'text', wide = false, extra = '') =>
      `<label class="fl-f${wide ? ' fl-wide' : ''}">${label}<input type="${type}" name="${name}" value="${esc(value ?? '')}" ${extra} /></label>`;
    const select = (label, name, options, value) =>
      `<label class="fl-f">${label}<select name="${name}">${options
        .map(
          ([key, text]) =>
            `<option value="${key}"${key === (value ?? '') ? ' selected' : ''}>${text}</option>`,
        )
        .join('')}</select></label>`;

    function vehicleForm(v) {
      const x = v || { active: true };
      dialog(
        v ? 'Edit vehicle' : 'Add vehicle',
        field('Plate number (required)', 'plateNo', x.plateNo, 'text', false, 'maxlength="30"') +
          field('Make and model', 'makeModel', x.makeModel) +
          field('Body type', 'bodyType', x.bodyType) +
          field('Model year', 'modelYear', x.modelYear, 'number') +
          field('Main driver', 'mainDriver', x.mainDriver) +
          field('Current km', 'currentKm', x.currentKm, 'number', false, 'min="0"') +
          field('Registration expires', 'registrationExpiry', x.registrationExpiry, 'date') +
          field('Insurance expires', 'insuranceExpiry', x.insuranceExpiry, 'date') +
          field('Last inspection', 'lastInspectionOn', x.lastInspectionOn, 'date') +
          select(
            'Inspection result',
            'lastInspectionResult',
            [
              ['', 'Not entered'],
              ['passed', 'Passed'],
              ['failed', 'Failed'],
            ],
            x.lastInspectionResult,
          ) +
          field('Notes', 'notes', x.notes, 'text', true) +
          `<label class="fl-check fl-wide"><input type="checkbox" name="active"${x.active ? ' checked' : ''} /> Vehicle is in use</label>`,
        'Save vehicle',
        async (data) => {
          const body = Object.fromEntries(data.entries());
          body.active = data.has('active');
          if (!String(body.plateNo).trim()) throw new Error('Enter the plate number.');
          const saved = await send(
            v ? `/api/fleet/vehicles/${v.id}` : '/api/fleet/vehicles',
            v ? 'PUT' : 'POST',
            body,
          );
          await openVehicle(saved.vehicle.id);
        },
      );
    }

    function serviceForm(v, service) {
      const s = service || { items: [] };
      dialog(
        `${service ? 'Edit service' : 'Add service'}: ${v.plateNo}`,
        field(
          'Service date (required)',
          'servicedOn',
          s.servicedOn,
          'date',
          false,
          `max="${today()}"`,
        ) +
          field('Km at service', 'km', s.km, 'number', false, 'min="0"') +
          `<fieldset class="fl-items fl-wide"><legend>What was done</legend>${Object.entries(ITEMS)
            .map(
              ([key, text]) =>
                `<label><input type="checkbox" name="items" value="${key}"${s.items.includes(key) ? ' checked' : ''} /> ${text}</label>`,
            )
            .join('')}</fieldset>` +
          field('Other work or comment', 'workDone', s.workDone, 'text', true) +
          field('Garage', 'garage', s.garage) +
          field('Invoice number', 'invoiceNo', s.invoiceNo) +
          field('Cost AED', 'cost', s.cost, 'number', false, 'min="0" step="0.01"'),
        'Save service',
        async (data) => {
          const body = Object.fromEntries(data.entries());
          body.items = data.getAll('items');
          if (!body.servicedOn) throw new Error('Enter the service date.');
          await send(
            service ? `/api/fleet/services/${service.id}` : `/api/fleet/vehicles/${v.id}/services`,
            service ? 'PUT' : 'POST',
            body,
          );
          await openVehicle(v.id);
        },
      );
    }

    function uploadForm(v) {
      dialog(
        `Upload document: ${v.plateNo}`,
        select('Document type', 'docType', Object.entries(DOC_TYPES), 'mulkiya') +
          '<label class="fl-f fl-wide">Photo or PDF (20 MB or smaller)<input type="file" name="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" /></label>',
        'Upload',
        async (data) => {
          if (!data.get('file')?.size) throw new Error('Choose a photo or PDF.');
          await deps.apiUpload(`/api/fleet/vehicles/${v.id}/documents`, data);
          await openVehicle(v.id);
        },
      );
    }

    return { render };
  }

  window.JdFleet = { create };
})();
