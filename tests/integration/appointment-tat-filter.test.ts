import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppointmentService } from '../../apps/api/src/appointments/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { listAppointments } from '../../packages/db/src/appointments.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'the appointment TAT filter lists only open appointments booked longer ago, and the export follows it',
  { skip: !databaseUrl, concurrency: false },
  async (context) => {
    try {
      await migrate();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
        context.skip('PostgreSQL is not available');
        return;
      }
      throw error;
    }
    const pool = createDbPool(databaseUrl);
    const client = await pool.connect();
    const base = Math.floor(Math.random() * 90000) + 10000;
    const names = ['NEW', 'D4', 'D6', 'D9', 'OLDDONE', 'OLDCANC'];
    const ref = (name: string) => `APT-2096-${base + names.indexOf(name)}`;
    try {
      const rows: [string, string, number][] = [
        // reference, status, hours since booked
        [ref('NEW'), 'Scheduled', 10],
        [ref('D4'), 'Scheduled', 100],
        [ref('D6'), 'In Progress', 150],
        [ref('D9'), 'Scheduled', 220],
        [ref('OLDDONE'), 'Completed', 400],
        [ref('OLDCANC'), 'Cancelled', 400],
      ];
      for (const [reference, status, hours] of rows) {
        await client.query(
          `INSERT INTO appointments (appointment_reference, customer_type, customer_name, contact_number, fault_description, appointment_date, status, closed_at, created_at)
           VALUES ($1, 'B2C', 'TAT Customer', '0500000000', 'fault', '2099-01-01', $2,
                   CASE WHEN $2 IN ('Completed','Cancelled') THEN now() END,
                   now() - make_interval(hours => $3::int))`,
          [reference, status, hours],
        );
      }
      const mine = new Map(names.map((name) => [ref(name), name]));
      const only = async (tat?: string) =>
        (
          await listAppointments(client, { tat, search: 'TAT Customer', page: 1, pageSize: 100 })
        ).items
          .filter((row) => mine.has(row.appointmentReference))
          .map((row) => mine.get(row.appointmentReference))
          .sort();
      assert.deepEqual(await only(), ['D4', 'D6', 'D9', 'NEW', 'OLDCANC', 'OLDDONE']);
      assert.deepEqual(await only('over72'), ['D4', 'D6', 'D9']);
      assert.deepEqual(await only('over120'), ['D6', 'D9']);
      assert.deepEqual(await only('over168'), ['D9']);

      // The Excel export uses the same filters.
      const exported = await createAppointmentService(pool).exportXlsx({
        search: 'TAT Customer',
        tat: 'over120',
      });
      assert.ok(exported.rows >= 2);
      assert.match(exported.fileName, /^appointments-\d{4}-\d{2}-\d{2}\.xlsx$/);
      assert.ok(exported.buffer.length > 1000);
    } finally {
      await client.query(`DELETE FROM appointments WHERE appointment_reference = ANY($1)`, [
        names.map(ref),
      ]);
      client.release();
      await pool.end();
    }
  },
);
