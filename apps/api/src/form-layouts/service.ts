import type { Pool } from 'pg';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  isFormLayout,
  isFormPageKey,
  listFormLayouts,
  setFormLayout,
} from '../../../../packages/db/src/form-layouts.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';

export class FormLayoutServiceError extends Error {
  constructor(
    public readonly code: 'invalid',
    message: string,
  ) {
    super(message);
  }
}

export function createFormLayoutService(pool: Pool) {
  return {
    async list() {
      const client = await pool.connect();
      try {
        return { layouts: await listFormLayouts(client) };
      } finally {
        client.release();
      }
    },
    async set(pageKey: string, layout: string, profileId: string, requestId?: string) {
      if (!isFormPageKey(pageKey)) {
        throw new FormLayoutServiceError('invalid', 'That form is not one of the long forms.');
      }
      if (!isFormLayout(layout)) {
        throw new FormLayoutServiceError(
          'invalid',
          'Choose Classic, Step bar, Side rail or Focus.',
        );
      }
      return withTransaction(pool, async (client) => {
        const { previous } = await setFormLayout(client, pageKey, layout, profileId);
        if (previous !== layout) {
          await insertAuditEvent(client, {
            actorProfileId: profileId,
            action: 'form_layout.changed',
            targetType: 'form_layout',
            targetId: pageKey,
            metadata: { page: pageKey, from: previous, to: layout },
            requestId,
          });
        }
        return { layouts: await listFormLayouts(client) };
      });
    },
  };
}
export type FormLayoutService = ReturnType<typeof createFormLayoutService>;
