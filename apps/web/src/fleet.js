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
    spark_plugs: 'Spark plugs',
    brakes: 'Brakes checked',
    ac: 'AC and cooling',
    battery: 'Battery tested',
    tyre_rotation: 'Tyres rotated',
    tyre_replacement: 'Tyres replaced',
  };
  const VEHICLE_TYPES = { pickup: 'Pickup', truck: 'Truck', van: 'Van', car: 'Car' };
  const FUEL_TYPES = { diesel: 'Diesel', petrol: 'Petrol' };
  const PLAN_ITEMS = {
    ...ITEMS,
    brakes: 'Brakes',
    battery: 'Battery',
    tyre_rotation: 'Tyre rotation',
    tyre_replacement: 'Tyre replacement',
  };
  const ITEM_NOTES = {
    spark_plugs: 'Depends on plug type',
    brakes: 'Blank: check at every service',
    ac: 'Blank: every April',
    tyre_replacement: 'Or at 1.6 mm tread',
  };
  const DOC_TYPES = {
    mulkiya: 'Mulkiya (registration card)',
    insurance: 'Insurance',
    inspection: 'Inspection',
    invoice: 'Service invoice',
    other: 'Other',
  };
  const fmt = (day) => (day ? PortalDate.date(day) : '');
  const SHORT = {
    engine_oil: 'Oil',
    filters: 'filters',
    fuel_filter: 'fuel filter',
    spark_plugs: 'spark plugs',
    brakes: 'brake check',
    ac: 'AC',
    battery: 'battery',
    tyre_rotation: 'tyre rotation',
    tyre_replacement: 'new tyres',
  };
  // "Oil, filters, brake check", plus whatever was typed.
  const workText = (s) => {
    const typed = s.workDone || '';
    const ticked = s.items
      .map((i) => SHORT[i] || i)
      .filter((word) => !typed.toLowerCase().includes(word.toLowerCase()))
      .join(', ');
    const text = [ticked, typed].filter(Boolean).join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  // What "Last done" and "Next due" say for each maintenance item.
  const lastText = (m) => {
    const km = m.lastKm === null ? '' : `${num(m.lastKm)} km`;
    if (m.key === 'tyres') return km ? `${m.lastWhat} at ${km}` : `${m.lastWhat} ${fmt(m.lastOn)}`;
    if (['fuel_filter', 'spark_plugs'].includes(m.key)) return km || fmt(m.lastOn);
    if (['brakes', 'ac', 'battery'].includes(m.key)) return fmt(m.lastOn);
    return [km, fmt(m.lastOn)].filter(Boolean).join(' &middot; ');
  };
  const nextText = (m) => {
    if (m.key === 'brakes' && m.nextKm === null && !m.nextOn) return m.lastOn ? 'Next service' : '';
    if (m.key === 'ac' && m.nextKm === null && m.nextOn?.endsWith('-04-30'))
      return `April ${m.nextOn.slice(0, 4)}`;
    if (m.key === 'tyres' && m.nextKm !== null) return `${num(m.nextKm)} km`;
    return [m.nextKm === null ? '' : `${num(m.nextKm)} km`, fmt(m.nextOn)]
      .filter(Boolean)
      .join(' or ');
  };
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
    async function render(root, wanted = 'overview') {
      st.root = root;
      st.openId = null;
      // A driver login has the weekly check only.
      const page = deps.canSee() ? wanted : 'check';
      setPage(page);
      // The weekly check stands on its own, as drawn: its own title and no outer card.
      const checking = page === 'check';
      document.getElementById('workspace-heading').textContent = checking
        ? 'Weekly check'
        : 'Fleet';
      document.getElementById('fleetWorkspace').classList.toggle('fl-checking', checking);
      if (checking) return renderCheck();
      if (page === 'drivers') return renderDrivers();
      if (page === 'fines') return renderFines();
      if (page === 'plans' && deps.canAdmin()) return renderPlans();
      root.innerHTML = '<p class="form-note">Loading&hellip;</p>';
      try {
        st.data = await deps.apiRequest('/api/fleet');
      } catch (error) {
        return failed(error);
      }
      const { vehicles, totals, doNext } = st.data;
      // tag: [level, word] for the coloured border and the label at the foot of the box.
      const kpi = (label, value, note = '', tag = null, tone = tag?.[0]) =>
        `<div class="fl-card fl-kpi${tone ? ` fl-tone-${tone}` : ''}"><div class="fl-mu">${label}</div><div class="fl-num">${value}</div>${note ? `<div class="fl-mu">${note}</div>` : ''}${tag ? pill({ level: tag[0], label: tag[1] }) : ''}</div>`;
      const rows = vehicles
        .map((v) => {
          let next = dash;
          if (v.next) {
            const { key, label, nextKm, nextOn } = v.next;
            const due =
              nextKm !== null && v.currentKm !== null && v.currentKm > nextKm
                ? `was due at ${num(nextKm)} km`
                : [nextKm === null ? '' : `at ${num(nextKm)} km`, fmt(nextOn)]
                    .filter(Boolean)
                    .join(' or ');
            next = `${key === 'engine_oil' ? 'Engine oil' : esc(label)}<div class="fl-mu">${esc(due)}</div>`;
          }
          const expiry = (day, label) =>
            day ? `<span class="phone-only">${label}</span>${fmt(day)}` : '';
          return `<tr${v.active ? '' : ' class="fl-off"'}>
            <td data-card="ref"><button type="button" class="table-link" data-fl-open="${esc(v.id)}">${esc(v.plateNo)}</button><div class="fl-mu">${esc([v.makeModel, v.makeModel ? v.bodyType?.toLowerCase() : v.bodyType].filter(Boolean).join(', '))}</div></td>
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
          <div class="fl-btns">${listOnly ? '' : '<button type="button" class="button button-outline" data-fl-export>Export to Excel</button>'}${canWrite() ? '<button type="button" class="button button-primary" data-fl-add>Add vehicle</button>' : ''}</div></div>
        ${
          listOnly
            ? ''
            : `<div class="fl-kpis">
          ${kpi('Service overdue / due soon', `${totals.overdue} / ${totals.dueSoon}`, '', totals.overdue ? ['red', 'Action'] : totals.dueSoon ? ['amber', 'Plan'] : ['green', 'OK'])}
          ${kpi('Documents expiring in 60 days', totals.documentsExpiring, '', totals.documentsExpiring ? ['amber', 'Renew'] : ['green', 'OK'])}
          ${kpi('Open fines', totals.openFines, totals.openFines ? `AED ${num(totals.openFinesAmount)}` : '', totals.openFines ? ['amber', 'Unpaid'] : ['green', 'None'])}
          ${kpi('Service cost this year', `AED ${num(Math.round(totals.costThisYear))}`, '', null, 'blue')}
        </div>`
        }
        <div class="fl-card"><div class="fl-hd"><h4>Vehicles</h4><span class="fl-mu">Click a vehicle to open its page</span></div>
          ${
            vehicles.length
              ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Vehicle</th><th>Main driver</th><th>Current km</th><th>Next service</th><th>Registration</th><th>Insurance</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
              : '<p class="fl-mu">No vehicles yet. Add each vehicle with its plate number; the other details can be filled in later.</p>'
          }</div>
        ${listOnly || !vehicles.length ? '' : costCard(vehicles, st.data.today.slice(0, 4))}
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
      root.querySelector('[data-fl-export]')?.addEventListener('click', () => {
        deps.download('/api/fleet/export', `fleet-${st.data.today}.xlsx`).catch(failed);
      });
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

    function costCard(vehicles, year) {
      const aed = (value) => num(Math.round(value));
      const rows = vehicles
        .map(
          (v) => `<tr><td data-card="ref">${esc(v.plateNo)}</td>
            <td data-card="customer">${v.costs.lastServiceOn ? `<span class="phone-only">Last service</span>${fmt(v.costs.lastServiceOn)}` : dash}</td>
            <td data-card="text"><span class="phone-only">Service</span>${aed(v.costs.service)}</td>
            <td data-card="when"><span class="phone-only">Fines</span>${aed(v.costs.fines)}</td>
            <td data-card="final"><span class="phone-only">Total AED</span><b>${aed(v.costs.total)}</b></td></tr>`,
        )
        .join('');
      return `<div class="fl-card"><div class="fl-hd"><h4>Cost per vehicle, ${year}</h4><span class="fl-mu">Service invoices and fines, AED</span></div>
        <div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Vehicle</th><th>Last service</th><th>Service</th><th>Fines</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
    }

    // ------------------------------------------------------------------ weekly check
    const GOOD = { good: 'Good', attention: 'Needs attention' };
    const FLUIDS = { good: 'Good', low: 'Low' };
    const AC = { good: 'Good', not_cooling: 'Not cooling well' };

    async function renderCheck(vehicleId, saved = false) {
      const root = st.root;
      let data;
      try {
        data = await deps.apiRequest('/api/fleet/check');
      } catch (error) {
        return failed(error);
      }
      const { vehicles } = data;
      const v = vehicles.find((x) => x.id === vehicleId) || vehicles[0];
      if (!v) {
        root.innerHTML = `<div class="fl fl-phone"><div class="fl-card"><h3>Weekly check</h3><p class="fl-mu">${data.office ? 'Add a vehicle first.' : 'No vehicle is linked to your login today. Ask the service office.'}</p></div></div>`;
        return;
      }
      const lines = [
        v.driverName || 'No driver on record',
        v.lastCheckedOn ? `last check ${shortDay(v.lastCheckedOn)}` : 'no check yet',
      ].join(' · ');
      root.innerHTML = `<div class="fl fl-phone">
        ${
          vehicles.length > 1
            ? select(
                'Vehicle',
                'vehicle',
                vehicles.map((x) => [x.id, plateText(x)]),
                v.id,
              )
            : ''
        }
        <div class="fl-card"><h3>${esc(plateText(v))}</h3><div class="fl-mu">${esc(lines)}</div></div>
        ${saved ? '<p class="fl-ok" role="status">Check saved. Thank you.</p>' : ''}
        <form class="fl-card fl-checkform" novalidate>
          ${field('Odometer (km)', 'km', '', 'text', false, 'inputmode="numeric" autocomplete="off"')}
          ${select('Tyres', 'tyres', Object.entries(GOOD), 'good')}
          ${select('Lights and brakes', 'lightsBrakes', Object.entries(GOOD), 'good')}
          ${select('Oil and coolant level', 'fluids', Object.entries(FLUIDS), 'good')}
          ${select('AC', 'ac', Object.entries(AC), 'good')}
          ${field('Fault or comment', 'comment', '', 'text', false, 'maxlength="300"')}
          <label class="button button-outline fl-file"><span data-fl-filename>Add photo</span><input type="file" name="file" accept="image/jpeg,image/png,image/webp,image/heic" class="visually-hidden" /></label>
          <p class="fl-msg" role="alert" hidden></p>
          <button type="submit" class="button button-primary">Submit check</button>
        </form>
        <p class="fl-mu">HR or an assigned user can enter this for a driver who has no login.</p></div>`;
      root
        .querySelector('[name="vehicle"]')
        ?.addEventListener('change', (event) => renderCheck(event.target.value));
      const form = root.querySelector('.fl-checkform');
      form.elements.file.addEventListener('change', () => {
        form.querySelector('[data-fl-filename]').textContent =
          form.elements.file.files[0]?.name || 'Add photo';
      });
      // The reading shows with thousands separators, as drawn.
      form.elements.km.addEventListener('input', () => {
        const digits = form.elements.km.value.replace(/\D/g, '').slice(0, 7);
        form.elements.km.value = digits ? num(Number(digits)) : '';
      });
      inline(
        form,
        async (values) => {
          values.set('km', values.get('km').replace(/,/g, ''));
          if (values.get('km') === '') throw new Error('Enter the odometer reading.');
          if (!values.get('file')?.size) values.delete('file');
          values.set('vehicleId', v.id);
          await deps.apiUpload('/api/fleet/check', values);
        },
        () => renderCheck(v.id, true),
      );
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
            <td data-card="text">${esc(m.interval)}${m.changed ? ' <span class="fl-st fl-amber">Changed for this vehicle</span>' : ''}</td>
            <td data-card="when">${m.lastOn ? `<span class="phone-only">Last done</span>${lastText(m)}` : dash}</td>
            <td data-card="final">${nextText(m) ? `<span class="phone-only">Next due</span>${nextText(m)}` : dash}</td>
            <td data-card="status">${pill(m.status)}</td></tr>`,
        )
        .join('');
      const history = data.services
        .map(
          (s) => `<tr><td data-card="ref">${fmt(s.servicedOn)}</td>
            <td data-card="status">${s.km === null ? '' : `${num(s.km)}<span class="phone-only">km</span>`}</td>
            <td data-card="customer">${esc(workText(s))}</td>
            <td data-card="text">${esc(s.garage || '')}</td>
            <td data-card="when">${esc(s.invoiceNo || '')}</td>
            <td data-card="final">${s.cost === null ? '' : `<span class="phone-only">AED</span>${num(s.cost)}`}</td>
            <td data-card="actions">${canWrite() ? `<button type="button" class="fl-link" data-fl-edit="${esc(s.id)}">Edit</button><button type="button" class="fl-link" data-fl-del="${esc(s.id)}">Delete</button>` : ''}</td></tr>`,
        )
        .join('');
      const box = (label, value, level, word) =>
        `<div class="fl-k fl-tone-${level}"><small>${label}</small><b>${value}</b>${pill({ level, label: word })}</div>`;
      const expiryBox = (label, day, status) =>
        day
          ? box(
              label,
              `Expires ${fmt(day)}`,
              status.level,
              status.level === 'green' ? 'Valid' : status.label,
            )
          : box(label, 'Not entered', 'none', 'Missing');
      const inspected = v.lastInspectionOn
        ? {
            passed: ['green', 'Passed'],
            failed: ['red', 'Failed'],
          }[v.lastInspectionResult] || ['none', 'No result']
        : ['none', 'Missing'];
      // Mulkiya front and back sit in their own box; the list below holds the other files.
      const mulkiya = data.documents.filter((d) => d.docType === 'mulkiya' && d.side);
      const mulkiyaState = sideState(mulkiya);
      const licence = data.licence;
      let licenceBox = box(
        'Driving licence',
        '<span class="fl-mu">Choose a main driver first</span>',
        'none',
        'Missing',
      );
      if (licence?.restricted) {
        licenceBox = box(
          `Driving licence · ${esc(licence.name)}`,
          `<b>${licence.expiry ? `Expires ${fmt(licence.expiry)}` : 'Expiry not entered'}</b><div class="fl-mu">Copy: Restricted</div>`,
          licence.status.level,
          licence.status.level === 'green' ? 'Valid' : licence.status.label,
        );
      } else if (licence) {
        const state = sideState(licence.files);
        // An expired or nearly expired licence matters more than a missing side.
        const due = ['red', 'amber'].includes(licence.status.level);
        licenceBox = box(
          `Driving licence · ${esc(licence.name)}`,
          `<b>${licence.expiry ? `Expires ${fmt(licence.expiry)}` : 'Expiry not entered'}</b>${sideLines(licence.files)}`,
          due ? licence.status.level : state.level,
          due ? licence.status.label : state.label,
        );
      }
      const files = data.documents
        .filter((d) => !mulkiya.includes(d))
        .map(
          (d) => `<li><span class="fl-mu">${esc(DOC_TYPES[d.docType] || d.docType)}</span>
            <a href="${esc(d.url)}" target="_blank" rel="noopener" data-fl-view="${esc(d.id)}">${esc(d.fileName)}</a>
            <span class="fl-mu">${fmt(d.uploadedAt)}${d.uploadedByName ? ` by ${esc(d.uploadedByName)}` : ''}</span>
            ${canWrite() ? `<button type="button" class="fl-link" data-fl-docdel="${esc(d.id)}">Delete</button>` : ''}</li>`,
        )
        .join('');
      const line = [
        VEHICLE_TYPES[v.vehicleType],
        FUEL_TYPES[v.fuelType],
        v.bodyType,
        v.modelYear,
        v.mainDriver ? `main driver: ${v.mainDriver}` : '',
        v.todayDriver ? `today: ${v.todayDriver}` : '',
        v.currentKm === null
          ? 'km not entered'
          : data.checks.some((c) => c.km === v.currentKm && c.checkedOn === v.currentKmOn)
            ? `${num(v.currentKm)} km (weekly check, ${shortDay(v.currentKmOn)})`
            : `${num(v.currentKm)} km (${fmt(v.currentKmOn)})`,
        v.active ? '' : 'not in use',
      ]
        .filter(Boolean)
        .join(' · ');
      root.innerHTML = `<div class="fl">
        <button type="button" class="fl-link" data-fl-back>&larr; All vehicles</button>
        <div class="fl-hd"><div><h3>${esc([v.plateNo, v.makeModel].filter(Boolean).join(' · '))}</h3><div class="fl-mu">${esc(line)}</div>${v.notes ? `<div class="fl-mu">${esc(v.notes)}</div>` : ''}</div>
          ${canWrite() ? '<div class="fl-btns"><button type="button" class="button button-outline" data-fl-vehicle>Edit vehicle</button><button type="button" class="button button-primary" data-fl-service>Add service</button></div>' : ''}</div>
        <div class="fl-card"><div class="fl-hd"><h4>Maintenance</h4><div class="fl-btns"><span class="fl-mu">Due soon = within 500 km or 14 days</span>${deps.canAdmin() ? '<button type="button" class="button button-outline" data-fl-intervals>Change intervals for this vehicle</button>' : ''}</div></div>
          ${v.vehicleType && v.fuelType ? '' : '<p class="fl-notice">Choose vehicle type and fuel in Edit vehicle. Until then the diesel intervals are used.</p>'}
          <div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards" data-no-sort><thead><tr><th>Item</th><th>Interval</th><th>Last done</th><th>Next due</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></div>
        <div class="fl-card"><div class="fl-hd"><h4>Service history</h4></div>
          ${history ? `<div class="table-wrap phone-cards-wrap"><table class="fl-table phone-cards"><thead><tr><th>Date</th><th>km</th><th>Work done</th><th>Garage</th><th>Invoice</th><th>Cost AED</th><th><span class="visually-hidden">Actions</span></th></tr></thead><tbody>${history}</tbody></table></div>` : '<p class="fl-mu">No service entered yet. Start with the last service done on this vehicle.</p>'}</div>
        <div class="fl-card"><div class="fl-hd"><h4>Weekly checks</h4></div>${checkTable(data.checks)}</div>
        <div class="fl-card"><div class="fl-hd"><h4>Documents</h4>${canWrite() ? '<button type="button" class="button button-outline" data-fl-upload>Upload document</button>' : ''}</div>
          <div class="fl-grid">
            ${expiryBox('Mulkiya (registration)', v.registrationExpiry, v.registration)}
            ${box('Mulkiya copy', sideLines(mulkiya), mulkiyaState.level, mulkiyaState.label)}
            ${licenceBox}
            ${expiryBox('Insurance', v.insuranceExpiry, v.insurance)}
            ${box('Last inspection', v.lastInspectionOn ? `${fmt(v.lastInspectionOn)}${v.lastInspectionResult ? ` · ${v.lastInspectionResult}` : ''}` : 'Not entered', ...inspected)}
          </div>
          ${files ? `<ul class="fl-files">${files}</ul>` : ''}</div></div>`;

      const again = () => openVehicle(id);
      const on = (selector, fn) =>
        root.querySelectorAll(selector).forEach((el) => el.addEventListener('click', () => fn(el)));
      on('[data-fl-back]', () => render(root, 'vehicles'));
      on('[data-fl-vehicle]', () => vehicleForm(v, data.drivers));
      on('[data-fl-service]', () => serviceForm(v, null, data.plan));
      on('[data-fl-intervals]', () => intervalForm(v, data.plan));
      on('[data-fl-upload]', () => uploadForm(v, data.licence?.restricted ? null : data.licence));
      on('[data-fl-edit]', (el) =>
        serviceForm(
          v,
          data.services.find((s) => s.id === el.dataset.flEdit),
          data.plan,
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
      on('[data-fl-checkdel]', (el) => twice(el, `/api/fleet/check/${el.dataset.flCheckdel}`));
    }

    function checkTable(checks) {
      const word = (names, value) =>
        value === 'good' ? names[value] : `<span class="fl-st fl-amber">${names[value]}</span>`;
      const rows = checks
        .map(
          (c) => `<tr><td data-card="ref">${fmt(c.checkedOn)}</td>
            <td data-card="status">${num(c.km)}<span class="phone-only">km</span></td>
            <td data-card="text"><span class="phone-only">Tyres</span>${word(GOOD, c.tyres)}</td>
            <td data-card="when"><span class="phone-only">Lights, brakes</span>${word(GOOD, c.lightsBrakes)}</td>
            <td data-card="final"><span class="phone-only">Oil, coolant</span>${word(FLUIDS, c.fluids)}</td>
            <td data-card="contacted"><span class="phone-only">AC</span>${word(AC, c.ac)}</td>
            <td data-card="customer">${esc(c.comment || '')}${c.url ? ` <a href="${esc(c.url)}" target="_blank" rel="noopener">Photo</a>` : ''}</td>
            <td data-card="actions">${esc([c.driverName, c.enteredByName ? `entered by ${c.enteredByName}` : ''].filter(Boolean).join(', '))} ${canWrite() ? `<button type="button" class="fl-link" data-fl-checkdel="${esc(c.id)}">Delete</button>` : ''}</td></tr>`,
        )
        .join('');
      return table(
        [
          'Date',
          'km',
          'Tyres',
          'Lights and brakes',
          'Oil and coolant',
          'AC',
          'Fault or comment',
          'Driver',
        ],
        rows,
        'No weekly check yet.',
      );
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
          select(
            'Vehicle type',
            'vehicleType',
            [['', 'Not chosen'], ...Object.entries(VEHICLE_TYPES)],
            x.vehicleType,
          ) +
          select(
            'Fuel type',
            'fuelType',
            [['', 'Not chosen'], ...Object.entries(FUEL_TYPES)],
            x.fuelType,
          ) +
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
    // "Mitsubishi Canter" shows as "Canter"; a number model such as "HINO 300" stays whole.
    const modelName = (makeModel) => {
      const last = makeModel?.trim().split(/\s+/).pop();
      return last && /^[a-z]/i.test(last) ? last : makeModel?.trim();
    };
    // "A 10001 · Canter": the model name, else the body type.
    const plateText = (v) =>
      [v.plateNo, modelName(v.makeModel) || v.bodyType?.replace(/\s*\d.*$/, '')]
        .filter(Boolean)
        .join(' · ');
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
    // Front and back of a two-sided card. A PDF under Front counts as both sides.
    const side = (files, name) => files.find((f) => f.side === name);
    const isPdf = (f) => f?.contentType === 'application/pdf';
    function sideState(files) {
      const front = side(files, 'front');
      const back = side(files, 'back');
      if (!front && !back) return { level: 'none', label: 'Missing' };
      if (!front) return { level: 'amber', label: 'Front missing' };
      if (!back && !isPdf(front)) return { level: 'amber', label: 'Back missing' };
      return { level: 'green', label: 'Uploaded' };
    }
    function sideLines(files) {
      return ['front', 'back']
        .map((name) => {
          const f = side(files, name);
          if (!f && name === 'back' && isPdf(side(files, 'front'))) return '';
          const body = f
            ? `<a href="${esc(f.url)}" target="_blank" rel="noopener" class="fl-link">${isPdf(f) ? 'View PDF' : 'View'}</a>${canWrite() ? `<button type="button" class="fl-link" data-fl-docdel="${esc(f.id)}" aria-label="Delete ${name}">Delete</button>` : ''}`
            : '<span class="fl-mu">Not uploaded</span>';
          return `<div class="fl-side"><b>${name === 'front' ? 'Front' : 'Back'}</b>${body}</div>`;
        })
        .join('');
    }
    const sideFields = () =>
      ['front', 'back']
        .map(
          (name) =>
            `<div class="fl-f" data-fl-side>${name === 'front' ? 'Front (photo or PDF)' : 'Back (photo)'}<br><label class="button button-outline fl-file"><span data-fl-filename>Choose ${name}</span><input type="file" name="${name}" accept="image/jpeg,image/png,image/webp,image/heic${name === 'front' ? ',application/pdf' : ''}" class="visually-hidden" /></label></div>`,
        )
        .join('') +
      '<div class="fl-mu fl-wide" data-fl-side>A PDF with both sides goes under Front. 20 MB or smaller each.</div>';
    function showFileNames() {
      document.querySelectorAll('.fl-modal .fl-file input').forEach((input) =>
        input.addEventListener('change', () => {
          input.parentElement.querySelector('[data-fl-filename]').textContent =
            input.files[0]?.name || `Choose ${input.name}`;
        }),
      );
    }
    /** Only the sides actually chosen are sent. */
    function sidesToSend(data) {
      for (const name of ['front', 'back']) if (!data.get(name)?.size) data.delete(name);
      if (!data.has('front') && !data.has('back')) throw new Error('Choose the front or the back.');
      return data;
    }
    function licenceForm(driver) {
      dialog(`Upload licence: ${driver.name}`, sideFields(), 'Upload', async (data) => {
        await deps.apiUpload(`/api/fleet/drivers/${driver.id}/documents`, sidesToSend(data));
        await renderDrivers();
      });
      showFileNames();
    }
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
      const { drivers, vehicles, changes, logins, today: now } = data;
      const licenceCopy = (d) => {
        if (data.licenceRestricted) return '<span class="fl-mu">Restricted</span>';
        const front = side(d.licence, 'front');
        const back = side(d.licence, 'back');
        const link = (f, text) =>
          `<a href="${esc(f.url)}" target="_blank" rel="noopener" class="fl-link">${text}</a>`;
        const add = (text) =>
          canWrite()
            ? `<button type="button" class="fl-link" data-fl-licence="${esc(d.id)}">${text}</button>`
            : '';
        if (!front && !back) return add('Upload') || dash;
        if (!back && isPdf(front)) return link(front, 'View PDF');
        return [
          front ? link(front, 'Front') : add('Add front'),
          back ? link(back, 'Back') : add('Add back'),
        ].join(' ');
      };
      const list = drivers
        .map(
          (d) => `<tr${d.active ? '' : ' class="fl-off"'}>
            <td data-card="ref">${canWrite() ? `<button type="button" class="table-link" data-fl-driver="${esc(d.id)}">${esc(d.name)}</button>` : esc(d.name)}</td>
            <td data-card="customer">${d.vehicles.length ? esc(d.vehicles.map(plateText).join(', ')) : dash}</td>
            <td data-card="text">${d.phone ? esc(d.phone) : dash}</td>
            <td data-card="when">${d.licenceNo ? `<span class="phone-only">Licence</span>${esc(d.licenceNo)}` : dash}</td>
            <td data-card="final">${d.licenceExpiry ? `<span class="phone-only">Expires</span>${fmt(d.licenceExpiry)}` : dash}</td>
            <td data-card="contacted">${licenceCopy(d)}</td>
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
          ${table(['Driver', 'Main vehicle', 'Phone', 'Licence no.', 'Licence expiry', 'Licence copy', 'Status'], list, 'No drivers yet. Add each driver, then choose the main driver on the vehicle page.')}</div>
        ${canWrite() && vehicleOptions(vehicles).length ? changeForm : ''}
        <div class="fl-card"><div class="fl-hd"><h4>Driver changes</h4></div>
          ${table(['Vehicle', 'Main driver', 'Driven by', 'From', 'To', 'Reason', 'Recorded by'], history, 'No driver changes recorded.')}</div></div>`;

      each('[data-fl-newdriver]', () => driverForm(null, logins, data.licenceRestricted));
      each('[data-fl-driver]', (el) =>
        driverForm(
          drivers.find((d) => d.id === el.dataset.flDriver),
          logins,
          data.licenceRestricted,
        ),
      );
      each('[data-fl-licence]', (el) =>
        licenceForm(drivers.find((d) => d.id === el.dataset.flLicence)),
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

    function driverForm(d, logins, restricted) {
      const x = d || { active: true };
      dialog(
        d ? 'Edit driver' : 'Add driver',
        field('Name (required)', 'name', x.name, 'text', false, 'maxlength="80"') +
          field('Phone', 'phone', x.phone, 'tel') +
          field('Licence no.', 'licenceNo', x.licenceNo) +
          field('Licence expiry', 'licenceExpiry', x.licenceExpiry, 'date') +
          select(
            'Portal login (for the weekly check)',
            'profileId',
            [['', 'No login'], ...logins.map((l) => [l.id, `${l.name} (${l.email})`])],
            x.profileId,
          ) +
          `<label class="fl-check fl-wide"><input type="checkbox" name="active"${x.active ? ' checked' : ''} /> Driver is working with us</label>` +
          (d
            ? `<div class="fl-f fl-wide">Licence copy${
                restricted
                  ? '<span class="fl-mu">Restricted</span>'
                  : `${sideLines(d.licence)}<button type="button" class="fl-link" data-fl-licence-change>Upload or replace</button>`
              }</div>`
            : ''),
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
      if (!d) return;
      const host = document.querySelector('.fl-modal').parentElement;
      host.querySelector('[data-fl-licence-change]')?.addEventListener('click', () => {
        host.remove();
        licenceForm(d);
      });
      host.querySelectorAll('[data-fl-docdel]').forEach((el) =>
        el.addEventListener('click', () =>
          confirmTwice(el, () =>
            send(`/api/fleet/documents/${el.dataset.flDocdel}`, 'DELETE').then(() => {
              host.remove();
              return renderDrivers();
            }),
          ),
        ),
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
        button.hidden =
          button.dataset.flPage === 'check'
            ? !deps.canCheck()
            : button.dataset.flPage === 'plans'
              ? !deps.canAdmin()
              : !deps.canSee();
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

    // ------------------------------------------------------------------ service plans (admin)
    const planTable = (keys, items) =>
      `<div class="table-wrap"><table class="fl-table fl-plan" data-no-sort><thead><tr><th>Use</th><th>Item</th><th>Every km</th><th>Every months</th><th>Note</th></tr></thead><tbody>${keys
        .map((key) => {
          const item = items[key];
          const name = esc(PLAN_ITEMS[key]);
          const number = (field, value) =>
            `<input type="number" min="1" name="${key}.${field}" value="${value ?? ''}" aria-label="${name}, every ${field === 'km' ? 'km' : 'months'}" />`;
          return `<tr data-item="${key}"><td><input type="checkbox" name="${key}.use"${item.use ? ' checked' : ''} aria-label="Use ${name}" /></td><td>${name}</td><td>${number('km', item.km)}</td><td>${number('months', item.months)}</td><td class="fl-mu">${ITEM_NOTES[key] || ''}</td></tr>`;
        })
        .join('')}</tbody></table></div>`;
    const planValues = (form) =>
      Object.fromEntries(
        [...form.querySelectorAll('[data-item]')].map((row) => {
          const key = row.dataset.item;
          const value = (field) => form.elements[`${key}.${field}`].value;
          return [
            key,
            {
              use: form.elements[`${key}.use`].checked,
              km: value('km'),
              months: value('months'),
            },
          ];
        }),
      );

    async function renderPlans(type = 'pickup', fuel = 'diesel', saved = false) {
      const root = st.root;
      let data;
      try {
        data = await deps.apiRequest('/api/fleet/plans');
      } catch (error) {
        return failed(error);
      }
      const plan = data.plans.find((p) => p.vehicleType === type && p.fuelType === fuel);
      const tabs = (names, current, attr, label) =>
        `<div class="ws-tabs" role="tablist" aria-label="${label}">${Object.entries(names)
          .map(
            ([key, name]) =>
              `<button type="button" role="tab" class="ws-tab${key === current ? ' is-active' : ''}" aria-selected="${key === current}" ${attr}="${key}">${name}</button>`,
          )
          .join('')}</div>`;
      root.innerHTML = `<div class="fl">
        <div><h3>Service plans</h3><div class="fl-mu">The intervals each vehicle follows, by its type and fuel.</div></div>
        <form class="fl-card" data-fl-plan novalidate>
          <div class="fl-hd">${tabs(VEHICLE_TYPES, type, 'data-fl-type', 'Vehicle type')}${tabs(FUEL_TYPES, fuel, 'data-fl-fuel', 'Fuel type')}</div>
          <div class="fl-hd"><div><h4>${FUEL_TYPES[fuel]} ${VEHICLE_TYPES[type].toLowerCase()} plan</h4><div class="fl-mu">${plan.saved ? 'Your saved plan' : 'Starting values: check them against the service book'}</div></div><button type="submit" class="button button-primary">Save plan</button></div>
          ${saved ? '<p class="fl-ok" role="status">Plan saved.</p>' : ''}
          <p class="fl-msg" role="alert" hidden></p>
          ${planTable(Object.keys(plan.items), plan.items)}</form></div>`;
      each('[data-fl-type]', (el) => renderPlans(el.dataset.flType, fuel));
      each('[data-fl-fuel]', (el) => renderPlans(type, el.dataset.flFuel));
      const form = root.querySelector('[data-fl-plan]');
      inline(
        form,
        () => send(`/api/fleet/plans/${type}/${fuel}`, 'PUT', { items: planValues(form) }),
        () => renderPlans(type, fuel, true),
      );
    }

    function intervalForm(v, plan) {
      dialog(
        `Intervals for ${v.plateNo}`,
        `<div class="fl-wide">${planTable(plan.items, plan.effective)}<p class="fl-mu">What you change here applies to this vehicle only.</p></div>`,
        'Save intervals',
        async () => {
          const form = document.querySelector('.fl-modal');
          await send(`/api/fleet/vehicles/${v.id}/intervals`, 'PUT', { items: planValues(form) });
          await openVehicle(v.id);
        },
      );
    }

    function serviceForm(v, service, plan) {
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
            .filter(([key]) => plan.items.includes(key) || s.items.includes(key))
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

    function uploadForm(v, licence) {
      const types = Object.entries(DOC_TYPES);
      if (licence) types.splice(1, 0, ['licence', `Driving licence (${licence.name})`]);
      dialog(
        `Upload document: ${v.plateNo}`,
        select('Document type', 'docType', types, 'mulkiya').replace('fl-f', 'fl-f fl-wide') +
          sideFields() +
          '<label class="fl-f fl-wide" data-fl-single>Photo or PDF (20 MB or smaller)<input type="file" name="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" /></label>',
        'Upload',
        async (data) => {
          const type = data.get('docType');
          if (type === 'mulkiya' || type === 'licence') {
            data.delete('file');
            sidesToSend(data);
          } else {
            data.delete('front');
            data.delete('back');
            if (!data.get('file')?.size) throw new Error('Choose a photo or PDF.');
          }
          if (type === 'licence') {
            data.delete('docType');
            await deps.apiUpload(`/api/fleet/drivers/${licence.driverId}/documents`, data);
          } else await deps.apiUpload(`/api/fleet/vehicles/${v.id}/documents`, data);
          await openVehicle(v.id);
        },
      );
      showFileNames();
      const form = document.querySelector('.fl-modal');
      const toggle = () => {
        const sided = ['mulkiya', 'licence'].includes(form.elements.docType.value);
        form.querySelectorAll('[data-fl-side]').forEach((el) => (el.hidden = !sided));
        form.querySelector('[data-fl-single]').hidden = sided;
      };
      form.elements.docType.addEventListener('change', toggle);
      toggle();
    }

    return { render };
  }

  window.JdFleet = { create };
})();
