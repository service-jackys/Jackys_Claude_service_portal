import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  countOpenServiceTypeRequests,
  findServiceTypeRequest,
  isServiceType,
  listModelServiceTypes,
  listServiceTypeRequests,
  resolveServiceTypeRequest,
  setModelServiceType,
  type ServiceType,
} from '../../../../packages/db/src/model-service-types.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';

export class ServiceTypeServiceError extends Error {
  constructor(
    public readonly code: 'not-found' | 'already-resolved' | 'invalid',
    message: string,
  ) {
    super(message);
  }
}

export type ResolveInput = {
  action: 'verify' | 'change' | 'reject';
  serviceType?: string | null;
  note?: string | null;
};

export function createServiceTypeService(pool: Pool) {
  async function list(view: 'open' | 'resolved' | 'verified' | 'all') {
    const client = await pool.connect();
    try {
      return {
        requests:
          view === 'verified'
            ? []
            : await listServiceTypeRequests(client, view === 'resolved' ? 'resolved' : 'open'),
        models: view === 'verified' ? await listModelServiceTypes(client, 'verified') : [],
        openCount: await countOpenServiceTypeRequests(client),
        serviceTypes: ['SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'],
      };
    } finally {
      client.release();
    }
  }

  /**
   * Admin or Service Head decides a request. Verify keeps the type the request asked for as the model's
   * type; Change sets another type; Reject leaves the model's type as it was. Jobs already saved keep
   * their own type; only later jobs follow the model row.
   */
  async function resolve(
    id: string,
    input: ResolveInput,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    return withTransaction(pool, async (client) => {
      const request = await findServiceTypeRequest(client, id);
      if (!request) throw new ServiceTypeServiceError('not-found', 'The request was not found.');
      if (request.status !== 'open') {
        throw new ServiceTypeServiceError('already-resolved', 'This request is already resolved.');
      }
      let finalType: ServiceType | null = null;
      if (input.action === 'verify') finalType = request.requestedType;
      if (input.action === 'change') {
        if (!isServiceType(input.serviceType)) {
          throw new ServiceTypeServiceError('invalid', 'Choose the service type for this model.');
        }
        finalType = input.serviceType;
      }
      if (finalType) await setModelServiceType(client, request.modelKey, finalType, profileId);
      // A model that was only ever rejected stays as it is on file.
      await resolveServiceTypeRequest(
        client,
        id,
        input.action === 'verify' ? 'verified' : input.action === 'change' ? 'changed' : 'rejected',
        profileId,
        input.note?.trim() || null,
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: `service_type.${input.action}`,
        targetType: 'model_service_type',
        requestId,
        metadata: {
          requestId: request.id,
          modelNo: request.modelNo,
          requestedType: request.requestedType,
          masterType: request.masterType,
          finalType,
          jobReference: request.jobReference,
        },
      });
      return (await findServiceTypeRequest(client, id))!;
    });
  }

  /** The bell: what needs the person, newest first. Model reviews now; other sections add items here. */
  async function notifications(permissions: Set<string>) {
    const items: {
      id: string;
      kind: string;
      title: string;
      detail: string;
      at: Date;
      link: string;
      level: 'attention' | 'info';
    }[] = [];
    if (permissions.has('*') || permissions.has('service_types.review')) {
      const client = await pool.connect();
      try {
        const open = await listServiceTypeRequests(client, 'open');
        for (const r of open) {
          const title =
            r.kind === 'conflict'
              ? 'Conflicting service types'
              : r.kind === 'change'
                ? 'Model needs a service type review'
                : 'New model, not in the master';
          items.push({
            id: `service-type:${r.id}`,
            kind: 'service_type',
            title,
            detail: `${r.modelNo} set as ${r.requestedType}${
              r.requestedByName ? ` by ${r.requestedByName}` : ''
            }${r.jobReference ? ` (${r.jobReference})` : ''}`,
            at: r.createdAt,
            link: 'service-types',
            level: 'attention',
          });
        }
      } finally {
        client.release();
      }
    }
    items.sort((a, b) => +new Date(b.at) - +new Date(a.at));
    return { count: items.filter((i) => i.level === 'attention').length, items };
  }

  return { list, resolve, notifications };
}

export type ServiceTypeService = ReturnType<typeof createServiceTypeService>;
