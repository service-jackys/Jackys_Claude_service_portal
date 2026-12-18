import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createLeaveService,
  daysInYear,
  leaveDays,
} from '../../apps/api/src/staff-leave/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const authFor = (profileId: string, permissions: string[]): ApplicationAuth => ({
  provider: 'local',
  subject: profileId,
  email: `leave-${profileId}@example.test`,
  displayName: `Leave ${profileId}`,
  profileId,
  roles: ['user'],
  permissions,
});

test('leave days are calendar days and split by year', () => {
  assert.equal(leaveDays('2027-06-01', '2027-06-15'), 15);
  assert.equal(leaveDays('2027-02-01', '2027-03-02'), 30);
  assert.equal(daysInYear('2027-12-25', '2028-01-05', 2027), 7);
  assert.equal(daysInYear('2027-12-25', '2028-01-05', 2028), 5);
});

test(
  'Leave planner: role limit, balance, approval, visibility',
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
    const service = createLeaveService(pool);
    const staffIds: string[] = [];
    let profileId = '';
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Leave tester') RETURNING id`,
        [`leave-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      const admin = authFor(profileId, ['*']);
      const planner = authFor(profileId, ['leave_planner.read', 'leave_planner.write']);
      const mk = async (name: string, teamRole: string, extra: Record<string, unknown> = {}) => {
        const s = await service.saveStaff(admin, null, { name, teamRole, ...extra });
        staffIds.push(s.id);
        return s;
      };
      const h1 = await mk('Test Helper 1', 'helper');
      const h2 = await mk('Test Helper 2', 'helper');
      const tech = await mk('Test Technician', 'technician');
      const head = await mk('Test Head', 'management', { managementOnly: true });
      await service.saveLimits(admin, { limits: { helper: 1 } });

      // Planner role adds leave; nobody else of the role is off
      const first = await service.create(planner, {
        staffId: h1.id,
        startsOn: '2031-06-01',
        endsOn: '2031-06-15',
      });
      assert.equal(first.status, 'planned');

      // Same role overlapping: warning, planner cannot save it
      const clash = await service.check(planner, {
        staffId: h2.id,
        startsOn: '2031-06-01',
        endsOn: '2031-06-12',
      });
      assert.equal(clash.overLimit, true);
      assert.equal(clash.clashes[0].name, 'Test Helper 1');
      assert.equal(clash.clashes[0].overlapFrom, '2031-06-01');
      assert.equal(clash.clashes[0].overlapTo, '2031-06-12');
      assert.equal(clash.days, 12);
      assert.equal(clash.leftAfter, 18);
      await assert.rejects(
        service.create(planner, { staffId: h2.id, startsOn: '2031-06-01', endsOn: '2031-06-12' }),
        /same team role/,
      );

      // A different role never clashes
      const fine = await service.check(planner, {
        staffId: tech.id,
        startsOn: '2031-06-01',
        endsOn: '2031-06-12',
      });
      assert.equal(fine.overLimit, false);

      // An approver can go past the limit, but only with a reason
      await assert.rejects(
        service.create(admin, { staffId: h2.id, startsOn: '2031-06-01', endsOn: '2031-06-12' }),
        /reason is needed/,
      );
      const forced = await service.create(admin, {
        staffId: h2.id,
        startsOn: '2031-06-01',
        endsOn: '2031-06-12',
        overrideReason: 'Family emergency, approved by HR',
      });
      assert.equal(forced.status, 'approved');
      assert.equal(forced.overLimit, true);

      // A higher limit removes the clash
      await service.saveLimits(admin, { limits: { helper: 2 } });
      assert.equal(
        (
          await service.check(planner, {
            staffId: h2.id,
            startsOn: '2031-06-13',
            endsOn: '2031-06-14',
          })
        ).overLimit,
        false,
      );
      await service.saveLimits(admin, { limits: { helper: 1 } });

      // Days left: 30 a year, calendar days
      const tooLong = await service.check(planner, {
        staffId: tech.id,
        startsOn: '2031-08-01',
        endsOn: '2031-09-15',
      });
      assert.equal(tooLong.exceeds, true);
      assert.equal(tooLong.leftAfter, -16);

      // Approved leave is changed only by an approver, with a reason; planned leave can be approved
      await assert.rejects(
        service.update(planner, first.id, { status: 'approved' }),
        /Only an approver/,
      );
      // Helper 2 is already approved over the same days, so approving needs a reason too
      await assert.rejects(
        service.update(admin, first.id, { status: 'approved' }),
        /reason is needed/,
      );
      const approved = await service.update(admin, first.id, {
        status: 'approved',
        overrideReason: 'HR agreed',
      });
      assert.equal(approved.status, 'approved');
      assert.equal(approved.overLimit, true);
      await assert.rejects(
        service.update(planner, first.id, { endsOn: '2031-06-10', reason: 'shorter' }),
        /Only an approver/,
      );
      await assert.rejects(
        service.update(admin, first.id, { status: 'cancelled' }),
        /reason is needed/,
      );
      const cancelled = await service.update(admin, first.id, {
        status: 'cancelled',
        reason: 'Plans changed',
      });
      assert.equal(cancelled.status, 'cancelled');
      // Cancelled leave frees the slot
      assert.equal(
        (
          await service.check(planner, {
            staffId: h2.id,
            startsOn: '2031-06-13',
            endsOn: '2031-06-14',
          })
        ).overLimit,
        false,
      );

      // Visibility: management-only staff are hidden from a planner but seen by Administrator
      await service.create(admin, {
        staffId: head.id,
        startsOn: '2031-02-01',
        endsOn: '2031-02-10',
      });
      const seen = await service.planner(planner, 2031);
      assert.equal(
        seen.staff.some((s) => s.id === head.id),
        false,
      );
      assert.equal(
        seen.staff.some((s) => s.id === h1.id),
        true,
      );
      const all = await service.planner(admin, 2031);
      assert.equal(
        all.staff.some((s) => s.id === head.id),
        true,
      );
      await assert.rejects(
        service.create(planner, { staffId: head.id, startsOn: '2031-03-01', endsOn: '2031-03-02' }),
        /not found/,
      );

      // A staff member with a login and only "own leave" sees just himself
      await service.saveStaff(admin, h1.id, {
        name: 'Test Helper 1',
        teamRole: 'helper',
        profileId,
      });
      const own = await service.planner(authFor(profileId, ['leave_planner.self']), 2031);
      assert.deepEqual(
        own.staff.map((s) => s.id),
        [h1.id],
      );

      // Own leave: a user with only the own-leave permission adds and changes his own row, nobody else's
      const self = authFor(profileId, ['leave_planner.self']);
      assert.equal(own.ownStaffId, h1.id);
      assert.equal(own.canWrite, false);
      const mine = await service.create(self, {
        staffId: h1.id,
        startsOn: '2031-09-01',
        endsOn: '2031-09-05',
      });
      assert.equal(mine.status, 'planned');
      await assert.rejects(
        service.create(self, { staffId: h2.id, startsOn: '2031-09-01', endsOn: '2031-09-02' }),
        /not found|only your own/i,
      );
      // Someone who also sees others (read) still cannot act on another row
      const readSelf = authFor(profileId, ['leave_planner.read', 'leave_planner.self']);
      await assert.rejects(
        service.create(readSelf, { staffId: h2.id, startsOn: '2031-09-01', endsOn: '2031-09-02' }),
        /only your own/,
      );
      // Past the role limit he cannot save; an approver must
      await assert.rejects(
        service.create(self, { staffId: h1.id, startsOn: '2031-06-05', endsOn: '2031-06-06' }),
        /same team role/,
      );
      // He can change and cancel his planned leave, but not approve it
      const moved = await service.update(self, mine.id, { endsOn: '2031-09-07' });
      assert.equal(moved.endsOn, '2031-09-07');
      await assert.rejects(
        service.update(self, mine.id, { status: 'approved' }),
        /Only an approver/,
      );
      const dropped = await service.update(self, mine.id, { status: 'cancelled' });
      assert.equal(dropped.status, 'cancelled');
      // Read-only users still cannot add
      await assert.rejects(
        service.create(authFor(profileId, ['leave_planner.read']), {
          staffId: h1.id,
          startsOn: '2031-10-01',
          endsOn: '2031-10-02',
        }),
        /only your own/,
      );

      // The Excel download follows the same visibility
      const file = await service.downloadPlanner(planner, 2031);
      assert.match(file.fileName, /Leave_planner_2031\.xlsx/);
      assert.ok(file.buffer.length > 500);
    } finally {
      if (staffIds.length)
        await pool.query(`DELETE FROM service_staff WHERE id = ANY($1::bigint[])`, [staffIds]);
      if (profileId) await pool.query(`DELETE FROM profiles WHERE id = $1`, [profileId]);
      await pool.query(`UPDATE leave_role_limits SET max_off = 1`);
      await pool.end();
    }
  },
);
