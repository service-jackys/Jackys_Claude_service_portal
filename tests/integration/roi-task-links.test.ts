import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createRoiService, similarWords } from '../../apps/api/src/roi-tasks/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

const authFor = (profileId: string, admin = false): ApplicationAuth => ({
  provider: 'local',
  subject: profileId,
  email: `link-${profileId}@example.test`,
  displayName: `Link User ${profileId}`,
  profileId,
  roles: [admin ? 'admin' : 'user'],
  permissions: admin ? ['*'] : ['tasks.use'],
});

test('similarWords keeps meaningful words and capital codes', () => {
  assert.deepEqual(similarWords('Mandatory setup in ORION for sales team CSOIN to DN'), [
    'Mandatory',
    'setup',
    'ORION',
    'sales',
    'team',
    'CSOIN',
    'DN',
  ]);
  assert.deepEqual(similarWords('to do it'), []);
});

test(
  'Linked tasks: rules, assign, unlink and similar hint',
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
    const service = createRoiService(pool);
    const ids: string[] = [];
    try {
      for (const name of ['a', 'b', 'c']) {
        const result = await pool.query<{ id: string }>(
          `INSERT INTO profiles (email, display_name) VALUES ($1, $2) RETURNING id`,
          [`link-${name}-${randomUUID()}@example.test`, `Link ${name}`],
        );
        ids.push(result.rows[0].id);
      }
      const [a, b, c] = ids;
      const userA = authFor(a);
      const userB = authFor(b);
      const admin = authFor(c, true);

      const one = await service.create(userA, {
        title: 'Orion issues related to S/N and invoice validation',
        status: 'in_progress',
        percentComplete: 100,
      });
      const two = await service.create(userA, {
        title: 'ORION to have mandatory changes from CSOIN to DN',
        priority: 'urgent',
      });
      const foreign = await service.create(userB, { title: 'Colleague task' });
      assert.equal(one.createdByProfileId, a);
      assert.deepEqual(one.links, []);

      // A normal user cannot link a colleague's task, or a task he does not own
      await assert.rejects(
        service.link(userA, one.id, { targetId: foreign.id }),
        /created and own/,
      );
      await assert.rejects(
        service.link(userB, one.id, { targetId: foreign.id }),
        /created and own/,
      );
      await assert.rejects(service.link(userA, one.id, { targetId: one.id }), /itself/);
      // ... and cannot assign
      await assert.rejects(
        service.link(userA, one.id, { targetId: two.id, assignToProfileId: b }),
        /administrators can assign/,
      );

      // The linkable list holds only his own created-and-owned tasks
      assert.deepEqual(
        (await service.linkable(userA, one.id)).map((t) => t.id),
        [two.id],
      );
      await assert.rejects(service.linkable(userB, one.id), /created and own/);

      // Link: both stay separate, each shows the other
      const { task, other } = await service.link(userA, one.id, { targetId: two.id });
      assert.equal(task.links.length, 1);
      assert.equal(task.links[0].taskId, two.id);
      assert.equal(other.links[0].taskId, one.id);
      assert.equal(other.priority, 'urgent');
      assert.equal(task.status, 'in_progress');
      assert.equal(task.percentComplete, 100);
      await assert.rejects(service.link(userA, two.id, { targetId: one.id }), /already linked/);
      assert.deepEqual((await service.linkable(userA, one.id)).length, 0);

      // The links come back on the normal list
      const listed = await service.list(userA, {});
      assert.equal(listed.find((t) => t.id === two.id)?.links[0].title, one.title);

      // Completing one task does not change the other
      await service.update(userA, one.id, { status: 'completed' });
      const afterDone = (await service.list(userA, {})).find((t) => t.id === two.id)!;
      assert.equal(afterDone.status, 'not_started');
      assert.equal(afterDone.links.length, 1);

      // Only the person who linked them, or an admin, can unlink
      await assert.rejects(service.unlink(userB, one.id, two.id), /linked them|administrator/);
      await service.unlink(userA, one.id, two.id);
      assert.equal(
        (await service.list(userA, {})).every((t) => t.links.length === 0),
        true,
      );
      await assert.rejects(service.unlink(userA, one.id, two.id), /not linked/);

      // Admin can link anyone's tasks and assign the linked task; the new owner sees who assigned
      const done = await service.link(admin, one.id, {
        targetId: foreign.id,
        assignToProfileId: a,
      });
      assert.equal(done.other.ownerProfileId, a);
      assert.equal(done.other.assignedByProfileId, c);
      assert.equal(done.other.createdByProfileId, b);
      assert.equal(done.other.assignedByName, 'Link c');
      await assert.rejects(
        service.link(admin, one.id, { targetId: two.id, assignToProfileId: '999999999' }),
        /not found/,
      );
      // User A now owns the assigned task but did not create it: cannot link it himself
      await assert.rejects(
        service.link(userA, two.id, { targetId: foreign.id }),
        /already linked|created and own/,
      );
      assert.equal((await service.linkable(admin, one.id)).length >= 1, true);
      await service.unlink(admin, one.id, foreign.id);

      // Deleting a linked task removes its link only
      await service.link(userA, one.id, { targetId: two.id });
      await service.remove(userA, two.id);
      assert.equal((await service.list(userA, {})).find((t) => t.id === one.id)!.links.length, 0);

      // Similar hint: words in common, own tasks only, completed and unrelated ones left out
      const open = await service.create(userA, {
        title: 'ORION to have mandatory changes from CSOIN to DN',
      });
      const hint = await service.similar(userA, {
        title: 'Mandatory setup in ORION for sales team CSOIN to DN',
      });
      assert.equal(hint.length, 1);
      assert.equal(hint[0].id, open.id);
      assert.deepEqual(hint[0].matched, ['Mandatory', 'ORION', 'CSOIN', 'DN']);
      assert.deepEqual(
        await service.similar(userB, { title: 'Mandatory setup in ORION CSOIN' }),
        [],
      );
      assert.deepEqual(await service.similar(userA, { title: 'Unrelated warehouse cleaning' }), []);
    } finally {
      for (const id of ids) {
        await pool.query(
          'DELETE FROM roi_tasks WHERE owner_profile_id = $1 OR created_by_profile_id = $1',
          [id],
        );
        await pool.query('DELETE FROM audit_events WHERE actor_profile_id = $1', [id]);
        await pool.query('DELETE FROM profiles WHERE id = $1', [id]);
      }
      await pool.end();
    }
  },
);
