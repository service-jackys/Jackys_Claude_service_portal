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
    const st = { root: null, openId: null, data: null, page: 'overview' };
    const canWrite = () => deps.canWrite();
    const dash = '<span class="fl-mu fl-dash">&mdash;</span>';
    const pill = (status) => `<span class="fl-st fl-${status.level}">${esc(status.label)}</span>`;
    const send = (url, method, body) =>
      deps.apiRequest(url, { method, body: body ? JSON.stringify(body) : undefined });

    function failed(error) {
      st.root.innerHTML = `<p class="fl-msg">${esc(error.message)}</p>`;
    }

    // ------------------------------------------------------------------ overview
    async function render(root, page = 'overview') {
      st.root = root;
      st.openId = null;
      setPage(page);
      if (page === 'drivers') return renderDrivers();
      if (page === 'fines') return renderFines();
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      try {
        st.data = await deps.apiRequest('/api/fleet');
      } catch (error) {
        return failed(error);
      }
      const { vehicles, totals, doNext } = st.data;
      const kpi = (label, value, note = '') =>
        `<div class="fl-card fl-kpi"><div class="fl-mu">${label}</div><div class="fl-num">${value}</div>${note ? `<div class="fl-mu">${note}</div>` : ''}</div>`;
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
            <td data-card="customer">${v.mainDriver ? esc(v.mainDriver) : dash}${v.todayDriver ? `<div class="fl-mu">today: ${esc(v.todayDriver)}</div>` : ''}</td>
            <td data-card="text">${v.currentKm === null ? dash : `${num(v.currentKm)}<span class="phone-only">km</span>`}</td>
            <td data-card="when">${next}</td>
            <td data-card="final">${expiry(v.registrationExpiry, 'Registration') || dash}</td>
            <td data-card="contacted">${expiry(v.insuranceExpiry, 'Insurance') || dash}</td>
            <td data-card="status">${v.active ? pill(v.status) : pill({ level: 'none', label: 'Not in use' })}</td></tr>`;
        })
        .join('');
      const listOnly = page === 'vehicles';
      root.innerHTML = `<div class="fl">
        <div class="fl-hd"><div><h3>${listOnly ? 'Vehicles' : 'Fleet overview'}</h3><div class="fl-mu">${totals.vehicles} ${totals.vehicles === 1 ? 'vehicle' : 'vehicles'} &middot; all registered in Dubai &middot; ${fmt(st.data.today)}</div></div>
          ${canWrite() ? '<button type="button" class="button button-primary" data-fl-add>Add vehicle</button>' : ''}</div>
        ${
          listOnly
            ? ''
            : `<div class="fl-kpis">
          ${kpi('Service overdue / due soon', `${totals.overdue} / ${totals.dueSoon}`)}
          ${kpi('Documents expiring in 60 days', totals.documentsExpiring)}
          ${kpi('Open fines', totals.openFines, totals.openFines ? `AED ${num(totals.openFinesAmount)}` : '')}
          ${kpi('Service cost this year', `AED ${num(Math.round(totals.costThisYear))}`)}
        </div>`
        }
        <div class="fl-card"><div class="fl-hd"><h4>Vehicles</h4><span class="fl-mu">Click a vehicle to open its page</span></div>
          ${
            vehicles.length
              ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Vehicle</th><th>Main driver</th><th>Current km</th><th>Next service</th><th>Registration</th><th>Insurance</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
              : '<p class="fl-mu">No vehicles yet. Add each vehicle with its plate number; the other details can be filled in later.</p>'
          }</div>
        ${
          doNext.length && !listOnly
            ? `<div class="fl-card"><div class="fl-hd"><h4>Do next</h4></div>${doNext
                .map(
                  (d) =>
                    `<div class="fl-next"><span class="fl-st fl-${d.level}">${esc(d.badge)}</span> <button type="button" class="fl-link" data-fl-open="${esc(d.vehicleId)}">${esc(d.text)}${d.expiresOn ? ` ${fmt(d.expiresOn)}` : ''}.</button></div>`,
                )
                .join('')}</div>`
            : ''
        }</div>`;
      root.querySelector('[data-fl-add]')?.addEventListener('click', async () => {
        try {
          const { drivers } = await deps.apiRequest('/api/fleet/drivers');
          vehicleForm(null, drivers);
        } catch (error) {
          failed(error);
        }
      });
      root
        .querySelectorAll('[data-fl-open]')
        .forEach((b) => b.addEventListener('click', () => openVehicle(b.dataset.flOpen)));
    }

    // ------------------------------------------------------------------ one vehicle
    async function openVehicle(id) {
      st.openId = id;
      setPage('vehicles');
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
        v.todayDriver ? `today: ${v.todayDriver}` : '',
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
      on('[data-fl-back]', () => render(root, 'vehicles'));
      on('[data-fl-vehicle]', () => vehicleForm(v, data.drivers));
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
            `<option value="${esc(key)}"${key === (value ?? '') ? ' selected' : ''}>${esc(text)}</option>`,
        )
        .join('')}</select></label>`;

    function vehicleForm(v, drivers) {
      const x = v || { active: true };
      dialog(
        v ? 'Edit vehicle' : 'Add vehicle',
        field('Plate number (required)', 'plateNo', x.plateNo, 'text', false, 'maxlength="30"') +
          field('Make and model', 'makeModel', x.makeModel) +
          field('Body type', 'bodyType', x.bodyType) +
          field('Model year', 'modelYear', x.modelYear, 'number') +
          select(
            'Main driver',
            'mainDriverId',
            [['', 'Not entered'], ...driverOptions(drivers, x.mainDriverId)],
            x.mainDriverId,
          ) +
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

    // ------------------------------------------------------------------ drivers and fines
    const driverOptions = (drivers, keep) =>
      drivers.filter((d) => d.active || d.id === keep).map((d) => [d.id, d.name]);
    const plateText = (v) => [v.plateNo, v.bodyType || v.makeModel].filter(Boolean).join(' · ');
    const vehicleOptions = (vehicles) =>
      vehicles.filter((v) => v.active).map((v) => [v.id, plateText(v)]);
    const changeOn = (changes, vehicleId, day) =>
      changes.find((c) => c.vehicleId === vehicleId && c.startsOn <= day && c.endsOn >= day);
    const shortDay = (day) => fmt(day).replace(/ \d{4}$/, '');
    const table = (heads, rows, empty) =>
      rows
        ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr>${heads
            .map((h) => `<th>${h || '<span class="visually-hidden">Actions</span>'}</th>`)
            .join('')}</tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="fl-mu">${empty}</p>`;
    const head = (title, note, button) =>
      `<div class="fl-hd"><div><h3>${title}</h3><div class="fl-mu">${note}</div></div>${canWrite() ? button : ''}</div>`;
    // A second click on the same button confirms a delete.
    const confirmTwice = (button, run) => {
      if (!button.dataset.sure) {
        button.dataset.sure = '1';
        button.textContent = 'Delete? Click again';
        return;
      }
      run().catch(failed);
    };
    const each = (selector, fn) =>
      st.root
        .querySelectorAll(selector)
        .forEach((el) => el.addEventListener('click', () => fn(el)));
    // Saves an inline form and reloads the page; the message stays beside the button.
    const inline = (form, save, again) =>
      form?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        const message = form.querySelector('.fl-msg');
        submit.disabled = true;
        message.hidden = true;
        try {
          await save(new FormData(form));
          await again();
        } catch (error) {
          message.textContent = error.message;
          message.hidden = false;
          submit.disabled = false;
        }
      });

    async function renderDrivers() {
      const root = st.root;
      let data;
      try {
        data = await deps.apiRequest('/api/fleet/drivers');
      } catch (error) {
        return failed(error);
      }
      const { drivers, vehicles, changes, today: now } = data;
      const list = drivers
        .map(
          (d) => `<tr${d.active ? '' : ' class="fl-off"'}>
            <td data-card="ref">${canWrite() ? `<button type="button" class="table-link" data-fl-driver="${esc(d.id)}">${esc(d.name)}</button>` : esc(d.name)}</td>
            <td data-card="customer">${d.vehicles.length ? esc(d.vehicles.map(plateText).join(', ')) : dash}</td>
            <td data-card="text">${d.phone ? esc(d.phone) : dash}</td>
            <td data-card="when">${d.licenceNo ? `<span class="phone-only">Licence</span>${esc(d.licenceNo)}` : dash}</td>
            <td data-card="final">${d.licenceExpiry ? `<span class="phone-only">Expires</span>${fmt(d.licenceExpiry)}` : dash}</td>
            <td data-card="status">${pill(d.active ? d.status : { level: 'none', label: 'Not in use' })}</td></tr>`,
        )
        .join('');
      const history = changes
        .map(
          (c) => `<tr><td data-card="ref">${esc(c.plateNo)}</td>
            <td data-card="text">${c.mainDriver ? `<span class="phone-only">Main</span>${esc(c.mainDriver)}` : dash}</td>
            <td data-card="status">${esc(c.driverName)}</td>
            <td data-card="when"><span class="phone-only">From</span>${fmt(c.startsOn)}</td>
            <td data-card="final"><span class="phone-only">To</span>${fmt(c.endsOn)}</td>
            <td data-card="customer">${c.reason ? esc(c.reason) : dash}</td>
            <td data-card="contacted">${esc(c.recordedByName || '')}${canWrite() ? ` <button type="button" class="fl-link" data-fl-unchange="${esc(c.id)}">Delete</button>` : ''}</td></tr>`,
        )
        .join('');
      const changeForm = `<form class="fl-card" data-fl-change novalidate><div class="fl-hd"><h4>Change driver for a period</h4></div>
        <div class="fl-row">
          ${select('Vehicle', 'vehicleId', vehicleOptions(vehicles))}
          ${select('Temporary driver', 'driverId', [['', 'Choose'], ...driverOptions(drivers)], '')}
          ${field('From', 'startsOn', now, 'date')}
          ${field('To', 'endsOn', now, 'date')}
          ${field('Reason', 'reason', '', 'text', false, 'maxlength="200"')}
        </div>
        <div class="fl-mu" data-fl-back-to></div>
        <p class="fl-msg" role="alert" hidden></p>
        <button type="submit" class="button button-primary">Save change</button></form>`;
      root.innerHTML = `<div class="fl">
        ${head('Drivers', 'One main driver per vehicle. Temporary changes are recorded with dates.', '<button type="button" class="button button-primary" data-fl-newdriver>Add driver</button>')}
        <div class="fl-card"><div class="fl-hd"><h4>Driver list</h4></div>
          ${table(['Driver', 'Main vehicle', 'Phone', 'Licence no.', 'Licence expiry', 'Status'], list, 'No drivers yet. Add each driver, then choose the main driver on the vehicle page.')}</div>
        ${canWrite() && vehicleOptions(vehicles).length ? changeForm : ''}
        <div class="fl-card"><div class="fl-hd"><h4>Driver changes</h4></div>
          ${table(['Vehicle', 'Main driver', 'Driven by', 'From', 'To', 'Reason', 'Recorded by'], history, 'No driver changes recorded.')}</div></div>`;

      each('[data-fl-newdriver]', () => driverForm(null));
      each('[data-fl-driver]', (el) =>
        driverForm(drivers.find((d) => d.id === el.dataset.flDriver)),
      );
      each('[data-fl-unchange]', (el) =>
        confirmTwice(el, () =>
          send(`/api/fleet/driver-changes/${el.dataset.flUnchange}`, 'DELETE').then(renderDrivers),
        ),
      );
      const form = root.querySelector('[data-fl-change]');
      if (form) {
        const goesBack = () => {
          const v = vehicles.find((x) => x.id === form.elements.vehicleId.value);
          form.querySelector('[data-fl-back-to]').textContent = v?.mainDriver
            ? `After the end date the vehicle goes back to ${v.mainDriver}.`
            : 'This vehicle has no main driver yet.';
        };
        form.elements.vehicleId.addEventListener('change', goesBack);
        goesBack();
        inline(
          form,
          async (values) => {
            if (!values.get('driverId')) throw new Error('Choose the temporary driver.');
            if (!values.get('startsOn') || !values.get('endsOn'))
              throw new Error('Enter both dates.');
            await send('/api/fleet/driver-changes', 'POST', Object.fromEntries(values.entries()));
          },
          renderDrivers,
        );
      }
    }

    function driverForm(d) {
      const x = d || { active: true };
      dialog(
        d ? 'Edit driver' : 'Add driver',
        field('Name (required)', 'name', x.name, 'text', false, 'maxlength="80"') +
          field('Phone', 'phone', x.phone, 'tel') +
          field('Licence no.', 'licenceNo', x.licenceNo) +
          field('Licence expiry', 'licenceExpiry', x.licenceExpiry, 'date') +
          `<label class="fl-check fl-wide"><input type="checkbox" name="active"${x.active ? ' checked' : ''} /> Driver is working with us</label>`,
        'Save driver',
        async (values) => {
          const body = Object.fromEntries(values.entries());
          body.active = values.has('active');
          if (!String(body.name).trim()) throw new Error('Enter the driver name.');
          await send(
            d ? `/api/fleet/drivers/${d.id}` : '/api/fleet/drivers',
            d ? 'PUT' : 'POST',
            body,
          );
          await renderDrivers();
        },
      );
    }

    async function renderFines() {
      const root = st.root;
      let data;
      try {
        data = await deps.apiRequest('/api/fleet/fines');
      } catch (error) {
        return failed(error);
      }
      const { fines, vehicles, drivers, changes, today: now } = data;
      const badge = {
        open: { level: 'amber', label: 'Open' },
        confirmed: { level: 'none', label: 'Driver confirmed' },
        paid: { level: 'green', label: 'Paid' },
      };
      const actions = (f) => {
        if (!canWrite()) return '';
        if (f.status === 'open')
          return `<button type="button" class="button button-outline" data-fl-confirm="${esc(f.id)}">Confirm driver</button><button type="button" class="fl-link" data-fl-unfine="${esc(f.id)}">Delete</button>`;
        if (f.status === 'confirmed')
          return `<button type="button" class="button button-outline" data-fl-paid="${esc(f.id)}">Mark paid</button>`;
        return '';
      };
      const list = fines
        .map(
          (f) => `<tr><td data-card="ref">${fmt(f.finedOn)}</td>
            <td data-card="customer">${esc(f.plateNo)}</td>
            <td data-card="text">${esc(f.violation)}${f.url ? ` <a href="${esc(f.url)}" target="_blank" rel="noopener">HR message</a>` : ''}</td>
            <td data-card="when">${f.driverName ? esc(f.driverName) : dash}</td>
            <td data-card="final"><span class="phone-only">AED</span>${num(f.amount)}</td>
            <td data-card="contacted"><span class="phone-only">Points</span>${f.blackPoints}</td>
            <td data-card="status"><span class="fl-act">${pill(badge[f.status])}${actions(f)}</span></td></tr>`,
        )
        .join('');
      const fineForm = `<form class="fl-card" data-fl-fine novalidate><div class="fl-hd"><h4>Add fine</h4></div>
        <div class="fl-row">
          ${select('Vehicle', 'vehicleId', vehicleOptions(vehicles))}
          <div class="fl-f fl-when"><span id="flWhen">Date and time</span><div>
            <input type="date" name="finedOn" max="${now}" aria-labelledby="flWhen" />
            <input type="time" name="finedTime" aria-label="Time of the fine" /></div></div>
          ${field('Place', 'place', '', 'text', false, 'maxlength="120"')}
          ${field('Violation', 'violation', '', 'text', false, 'maxlength="120"')}
          ${field('Amount AED', 'amount', '', 'number', false, 'min="0" step="0.01"')}
          ${field('Black points', 'blackPoints', '0', 'number', false, 'min="0" step="1"')}
        </div>
        <div class="fl-k"><small>Driver on that date</small><span data-fl-who></span></div>
        <p class="fl-msg" role="alert" hidden></p>
        <div class="fl-btns"><button type="submit" class="button button-primary">Save fine</button>
          <label class="button button-outline fl-file"><span data-fl-filename>Attach HR message</span><input type="file" name="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="visually-hidden" /></label></div></form>`;
      const canAdd = canWrite() && vehicleOptions(vehicles).length;
      root.innerHTML = `<div class="fl">
        ${head('Fines', 'Entered from the message HR receives.', canAdd ? '<button type="button" class="button button-primary" data-fl-newfine>Add fine</button>' : '')}
        ${canAdd ? fineForm : ''}
        <div class="fl-card"><div class="fl-hd"><h4>Fine list</h4><span class="fl-mu">Open &rarr; Driver confirmed &rarr; Paid</span></div>
          ${table(['Fine date', 'Vehicle', 'Violation', 'Driver', 'Amount AED', 'Points', 'Status'], list, vehicles.length ? 'No fines recorded.' : 'Add a vehicle first.')}</div></div>`;

      const form = root.querySelector('[data-fl-fine]');
      const who = (vehicleId, day) => {
        const vehicle = vehicles.find((v) => v.id === vehicleId);
        const change = changeOn(changes, vehicleId, day);
        return { vehicle, change, driverId: change?.driverId ?? vehicle?.mainDriverId ?? null };
      };
      if (form) {
        const show = () => {
          const day = form.elements.finedOn.value;
          const slot = form.querySelector('[data-fl-who]');
          if (!day) {
            slot.innerHTML = '<span class="fl-mu">Choose the date to see the driver.</span>';
            return;
          }
          const { vehicle, change } = who(form.elements.vehicleId.value, day);
          slot.innerHTML = change
            ? `<b>${esc(change.driverName)}</b> <span class="fl-mu">temporary change, ${shortDay(change.startsOn)} to ${shortDay(change.endsOn)}${vehicle.mainDriver ? ` (main driver: ${esc(vehicle.mainDriver)})` : ''}</span>`
            : vehicle?.mainDriver
              ? `<b>${esc(vehicle.mainDriver)}</b> <span class="fl-mu">main driver</span>`
              : '<span class="fl-mu">No driver on record. You can choose one when you confirm.</span>';
        };
        form.elements.vehicleId.addEventListener('change', show);
        form.elements.finedOn.addEventListener('input', show);
        show();
        form.elements.file.addEventListener('change', () => {
          form.querySelector('[data-fl-filename]').textContent =
            form.elements.file.files[0]?.name || 'Attach HR message';
        });
        inline(
          form,
          async (values) => {
            if (!values.get('finedOn')) throw new Error('Enter the fine date.');
            if (!String(values.get('violation')).trim()) throw new Error('Enter the violation.');
            if (values.get('amount') === '') throw new Error('Enter the amount.');
            if (!values.get('file')?.size) values.delete('file');
            await deps.apiUpload('/api/fleet/fines', values);
          },
          renderFines,
        );
      }
      each('[data-fl-newfine]', () => {
        form.scrollIntoView({ block: 'center' });
        form.elements.finedOn.focus();
      });
      each('[data-fl-confirm]', (el) => {
        const fine = fines.find((f) => f.id === el.dataset.flConfirm);
        dialog(
          `Confirm driver: ${fine.plateNo}, ${fmt(fine.finedOn)}`,
          select(
            'Who was driving',
            'driverId',
            [['', 'Choose'], ...driverOptions(drivers, fine.driverId)],
            fine.driverId ?? '',
          ),
          'Confirm driver',
          async (values) => {
            if (!values.get('driverId'))
              throw new Error('Choose the driver. Add them under Drivers first.');
            await send(`/api/fleet/fines/${fine.id}/confirm`, 'POST', {
              driverId: values.get('driverId'),
            });
            await renderFines();
          },
        );
      });
      each('[data-fl-paid]', (el) =>
        send(`/api/fleet/fines/${el.dataset.flPaid}/paid`, 'POST').then(renderFines).catch(failed),
      );
      each('[data-fl-unfine]', (el) =>
        confirmTwice(el, () =>
          send(`/api/fleet/fines/${el.dataset.flUnfine}`, 'DELETE').then(renderFines),
        ),
      );
    }

    // The Fleet pages listed under Fleet in the side menu, as drawn in the mockup.
    function setPage(page) {
      st.page = page;
      document.querySelectorAll('#fleetSubnav [data-fl-page]').forEach((button) => {
        const on = button.dataset.flPage === page;
        button.setAttribute('aria-current', on ? 'page' : 'false');
      });
    }
    const subnav = document.getElementById('fleetSubnav');
    const workspace = document.getElementById('fleetWorkspace');
    if (subnav && workspace) {
      const follow = () => (subnav.hidden = workspace.hidden);
      new MutationObserver(follow).observe(workspace, { attributeFilter: ['hidden'] });
      follow();
      subnav.addEventListener('click', (event) => {
        const button = event.target.closest('[data-fl-page]');
        if (button && st.root) render(st.root, button.dataset.flPage);
      });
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
