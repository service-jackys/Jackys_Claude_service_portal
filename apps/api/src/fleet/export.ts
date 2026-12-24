// Fleet as one Excel workbook.
import ExcelJS from 'exceljs';
import type { Pool } from 'pg';
import { listFleetChecks } from '../../../../packages/db/src/fleet-checks.js';
import {
  listFleetDriverChanges,
  listFleetDrivers,
  listFleetFines,
} from '../../../../packages/db/src/fleet-drivers.js';
import { listFleetServices } from '../../../../packages/db/src/fleet.js';
import type { FleetService } from './service.js';
import { dayFirst } from '../day-first.js';

type Cell = string | number | Date | null;
const day = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null);

function sheet(book: ExcelJS.Workbook, name: string, heads: string[], rows: Cell[][]) {
  const ws = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(heads).font = { bold: true };
  for (const row of rows) ws.addRow(row);
  heads.forEach((head, i) => {
    const column = ws.getColumn(i + 1);
    column.width = Math.max(14, head.length + 2);
    if (rows.some((r) => r[i] instanceof Date)) column.numFmt = 'dd mmm yyyy';
  });
}

export async function buildFleetWorkbook(
  pool: Pool,
  overview: Awaited<ReturnType<FleetService['overview']>>,
): Promise<Buffer> {
  const client = await pool.connect();
  try {
    const plate = new Map(overview.vehicles.map((v) => [v.id, v.plateNo]));
    const year = overview.today.slice(0, 4);
    const book = new ExcelJS.Workbook();
    sheet(
      book,
      'Vehicles',
      [
        'Plate',
        'Make and model',
        'Body type',
        'Vehicle type',
        'Fuel',
        'Main driver',
        'Current km',
        'Registration expires',
        'Insurance expires',
        `Service cost ${year} AED`,
        `Fines ${year} AED`,
        `Total ${year} AED`,
        'In use',
      ],
      overview.vehicles.map((v) => [
        v.plateNo,
        v.makeModel,
        v.bodyType,
        v.vehicleType,
        v.fuelType,
        v.mainDriver,
        v.currentKm,
        day(v.registrationExpiry),
        day(v.insuranceExpiry),
        v.costs.service,
        v.costs.fines,
        v.costs.total,
        v.active ? 'Yes' : 'No',
      ]),
    );
    sheet(
      book,
      'Service history',
      ['Plate', 'Date', 'km', 'Work done', 'Garage', 'Invoice', 'Cost AED'],
      (await listFleetServices(client)).map((s) => [
        plate.get(s.vehicleId) ?? '',
        day(s.servicedOn),
        s.km,
        [...s.items.map((i) => i.replaceAll('_', ' ')), s.workDone].filter(Boolean).join(', '),
        s.garage,
        s.invoiceNo,
        s.cost,
      ]),
    );
    sheet(
      book,
      'Fines',
      ['Plate', 'Date', 'Time', 'Place', 'Violation', 'Driver', 'Amount AED', 'Points', 'Status'],
      (await listFleetFines(client)).map((f) => [
        f.plateNo,
        day(f.finedOn),
        f.finedTime,
        f.place,
        f.violation,
        f.driverName,
        f.amount,
        f.blackPoints,
        f.status === 'confirmed' ? 'Driver confirmed' : f.status === 'paid' ? 'Paid' : 'Open',
      ]),
    );
    sheet(
      book,
      'Drivers',
      ['Driver', 'Phone', 'Licence no.', 'Licence expiry', 'Working'],
      (await listFleetDrivers(client)).map((d) => [
        d.name,
        d.phone,
        d.licenceNo,
        day(d.licenceExpiry),
        d.active ? 'Yes' : 'No',
      ]),
    );
    sheet(
      book,
      'Driver changes',
      ['Plate', 'Main driver', 'Driven by', 'From', 'To', 'Reason'],
      (await listFleetDriverChanges(client)).map((c) => [
        c.plateNo,
        c.mainDriver,
        c.driverName,
        day(c.startsOn),
        day(c.endsOn),
        c.reason,
      ]),
    );
    const good = (v: string) =>
      v === 'good'
        ? 'Good'
        : v === 'low'
          ? 'Low'
          : v === 'not_cooling'
            ? 'Not cooling well'
            : 'Needs attention';
    sheet(
      book,
      'Weekly checks',
      [
        'Plate',
        'Date',
        'Driver',
        'km',
        'Tyres',
        'Lights and brakes',
        'Oil and coolant',
        'AC',
        'Comment',
      ],
      (await listFleetChecks(client)).map((c) => [
        plate.get(c.vehicleId) ?? '',
        day(c.checkedOn),
        c.driverName,
        c.km,
        good(c.tyres),
        good(c.lightsBrakes),
        good(c.fluids),
        good(c.ac),
        c.comment,
      ]),
    );
    return Buffer.from(await dayFirst(book).xlsx.writeBuffer());
  } finally {
    client.release();
  }
}
