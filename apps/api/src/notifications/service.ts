import type { Pool, PoolClient } from 'pg';
import {
  chatPushSubscribeSchema,
  chatPushUnsubscribeSchema,
} from '../../../../packages/contracts/src/index.js';
import {
  deleteChatPushSubscription,
  hasChatPushSubscription,
  listChatPushSubscriptions,
  saveChatPushSubscription,
} from '../../../../packages/db/src/chat.js';
import {
  dismissNotifications,
  listDismissedNotifications,
  listPushPeople,
  listSentNotifications,
  recordSentNotifications,
} from '../../../../packages/db/src/notifications.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { pushEnabled, sendPush, vapidPublicKey } from '../chat/push.js';
import { createPettyCashService } from '../petty-cash/service.js';
import { createQuotationLinkService } from '../quotation-links/service.js';
import { createServiceTypeService } from '../service-types/service.js';

export class NotificationError extends Error {}

export type BellItem = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: Date | string;
  link: string;
  level: 'attention' | 'info';
};

type Sender = typeof sendPush;

export function createNotificationService(pool: Pool, send: Sender = sendPush) {
  async function collect(auth: ApplicationAuth): Promise<BellItem[]> {
    const items: BellItem[] = [
      ...(await createServiceTypeService(pool).notifications(new Set(auth.permissions))).items,
      ...(await createPettyCashService(pool).bellItems(auth)),
      ...(await createQuotationLinkService(pool).bellItems(auth)),
    ];
    return items.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }
  async function using<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      return await run(client);
    } finally {
      client.release();
    }
  }
  const waiting = (items: BellItem[]) => items.filter((item) => item.level === 'attention');

  async function list(auth: ApplicationAuth) {
    const items = await collect(auth);
    const cleared = await using((client) => listDismissedNotifications(client, auth.profileId));
    // Work still waiting for this person is never hidden.
    const shown = items.filter((item) => item.level === 'attention' || !cleared.has(item.id));
    return {
      count: waiting(shown).length,
      items: shown,
      pushPublicKey: pushEnabled() ? vapidPublicKey() : null,
    };
  }

  async function clear(auth: ApplicationAuth) {
    const items = await collect(auth);
    const ids = items.filter((item) => item.level !== 'attention').map((item) => item.id);
    await using((client) => dismissNotifications(client, auth.profileId, ids));
    return list(auth);
  }

  async function subscribe(auth: ApplicationAuth, body: unknown, userAgent: string | null) {
    const data = chatPushSubscribeSchema.safeParse(body);
    if (!data.success) throw new NotificationError('This browser could not be registered.');
    if (!pushEnabled())
      throw new NotificationError('Desktop notifications are not set up on the server yet.');
    const items = waiting(await collect(auth));
    await using(async (client) => {
      await saveChatPushSubscription(client, {
        profileId: auth.profileId,
        endpoint: data.data.endpoint,
        p256dh: data.data.keys.p256dh,
        auth: data.data.keys.auth,
        userAgent: userAgent?.slice(0, 300) ?? null,
      });
      // What is already waiting is on screen in the bell; only later items pop up.
      await recordSentNotifications(
        client,
        auth.profileId,
        items.map((item) => item.id),
      );
    });
  }

  async function unsubscribe(auth: ApplicationAuth, body: unknown) {
    const data = chatPushUnsubscribeSchema.safeParse(body);
    if (!data.success) throw new NotificationError('This browser could not be removed.');
    await using((client) => deleteChatPushSubscription(client, data.data.endpoint, auth.profileId));
  }

  // Whether this browser's alerts go to the person signed in now. A browser holds one
  // registration, so it may still belong to someone who used it before.
  async function status(auth: ApplicationAuth, body: unknown) {
    const data = chatPushUnsubscribeSchema.safeParse(body);
    if (!data.success) throw new NotificationError('This browser could not be checked.');
    return {
      registered: await using((client) =>
        hasChatPushSubscription(client, data.data.endpoint, auth.profileId),
      ),
    };
  }

  // One pass: a pop-up for each item that has newly started waiting for someone.
  async function pushNewItems() {
    const people = await using(listPushPeople);
    for (const person of people) {
      const permissions = person.localRole === 'admin' ? ['*'] : person.permissions;
      // A driver login opens only the weekly check, so it gets no bell items.
      if (permissions.length > 0 && permissions.every((code) => code === 'fleet.check')) continue;
      const items = waiting(
        await collect({
          provider: 'local',
          subject: person.profileId,
          email: person.email,
          displayName: person.displayName,
          profileId: person.profileId,
          roles: person.roles,
          permissions,
        }),
      );
      const sent = await using((client) => listSentNotifications(client, person.profileId));
      const fresh = person.primed ? items.filter((item) => !sent.has(item.id)) : [];
      // An item no browser could be reached for is tried again next time.
      const missed = new Set<string>();
      if (fresh.length) {
        const browsers = await using((client) =>
          listChatPushSubscriptions(client, [person.profileId]),
        );
        for (const browser of browsers) {
          for (const item of fresh) {
            const result = await send(
              browser,
              { title: item.title, body: item.detail, tag: item.id, link: item.link },
              86_400,
            );
            if (result === 'failed' && browsers.length === 1) missed.add(item.id);
            if (result === 'gone') {
              await using((client) => deleteChatPushSubscription(client, browser.endpoint));
              break;
            }
          }
        }
      }
      await using((client) =>
        recordSentNotifications(
          client,
          person.profileId,
          items.filter((item) => !missed.has(item.id)).map((item) => item.id),
        ),
      );
    }
  }

  return { list, clear, subscribe, unsubscribe, status, pushNewItems };
}
export type NotificationService = ReturnType<typeof createNotificationService>;

// Runs one check at a time: soon after a nudge, but never more often than every few
// seconds. A nudge that arrives during a check asks for one more afterwards.
export function createPushScheduler(run: () => Promise<void>, delayMs = 1000, gapMs = 5000) {
  let timer: NodeJS.Timeout | null = null;
  let busy = false;
  let again = false;
  let lastStart = 0;
  function nudge() {
    if (busy) {
      again = true;
      return;
    }
    if (timer) return;
    timer = setTimeout(start, Math.max(delayMs, lastStart + gapMs - Date.now()));
    timer.unref();
  }
  async function start() {
    timer = null;
    busy = true;
    lastStart = Date.now();
    try {
      await run();
    } catch (error) {
      console.error('Desktop notification check failed', error);
    } finally {
      busy = false;
      if (again) {
        again = false;
        nudge();
      }
    }
  }
  return nudge;
}

// Checks straight after anything is saved in the portal, and once a minute as a backup.
// Off until the VAPID keys are set.
export function startNotificationPush(pool: Pool) {
  if (!pushEnabled()) return null;
  const service = createNotificationService(pool);
  const nudge = createPushScheduler(() => service.pushNewItems());
  setInterval(nudge, 60_000).unref();
  return nudge;
}
