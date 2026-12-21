import type { RequestHandler } from 'express';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { ServiceTypeServiceError, type ServiceTypeService } from './service.js';

function fail(
  error: unknown,
  response: Parameters<RequestHandler>[1],
  next: (e?: unknown) => void,
) {
  if (error instanceof ServiceTypeServiceError) {
    if (error.code === 'not-found') problem(response, 404, 'not-found', 'Not Found', error.message);
    else if (error.code === 'invalid')
      problem(response, 400, 'service-type-invalid', 'Bad Request', error.message);
    else problem(response, 409, `service-type-${error.code}`, 'Conflict', error.message);
    return;
  }
  next(error);
}

export type BellItem = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: Date;
  link: string;
  level: 'attention' | 'info';
};

export function createServiceTypeHandlers(
  service: ServiceTypeService,
  requirePermission: (permission: string) => RequestHandler,
  requireSignedIn: () => RequestHandler,
  extraBellItems?: (auth: ApplicationAuth) => Promise<BellItem[]>,
): Record<string, RequestHandler[]> {
  return {
    list: [
      requirePermission('service_types.review'),
      async (request, response, next) => {
        try {
          const raw = String(request.query.view ?? 'open');
          const view = (['open', 'resolved', 'verified'] as const).find((v) => v === raw) ?? 'open';
          response.json(await service.list(view));
        } catch (error) {
          next(error);
        }
      },
    ],
    resolve: [
      requirePermission('service_types.review'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const body = (request.body ?? {}) as Record<string, unknown>;
          const action = ['verify', 'change', 'reject'].includes(String(body.action))
            ? (String(body.action) as 'verify' | 'change' | 'reject')
            : null;
          if (!action) {
            problem(
              response,
              400,
              'service-type-invalid',
              'Bad Request',
              'Choose verify, change or reject.',
            );
            return;
          }
          response.json({
            request: await service.resolve(
              String(request.params.id),
              {
                action,
                serviceType: typeof body.serviceType === 'string' ? body.serviceType : null,
                note: typeof body.note === 'string' ? body.note : null,
              },
              auth.profileId,
              request.header('x-request-id') ?? undefined,
            ),
          });
        } catch (error) {
          fail(error, response, next);
        }
      },
    ],
    reapplyPreview: [
      requirePermission('service_types.review'),
      async (_request, response, next) => {
        try {
          response.json(await service.reapplyPreview());
        } catch (error) {
          next(error);
        }
      },
    ],
    reapplyApply: [
      requirePermission('service_types.review'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(
            await service.reapplyApply(auth.profileId, request.header('x-request-id') ?? undefined),
          );
        } catch (error) {
          next(error);
        }
      },
    ],
    cleanupPreview: [
      requirePermission('service_types.review'),
      async (_request, response, next) => {
        try {
          response.json(await service.cleanupPreview());
        } catch (error) {
          next(error);
        }
      },
    ],
    cleanupApply: [
      requirePermission('service_types.review'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(
            await service.cleanupApply(auth.profileId, request.header('x-request-id') ?? undefined),
          );
        } catch (error) {
          next(error);
        }
      },
    ],
    lookup: [
      async (request, response, next) => {
        try {
          const modelNo = String(request.query.modelNo ?? '').trim();
          response.json({ model: modelNo ? await service.lookup(modelNo) : null });
        } catch (error) {
          next(error);
        }
      },
    ],
    notifications: [
      requireSignedIn(),
      async (_request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const bell = await service.notifications(new Set(auth.permissions ?? []));
          const more = extraBellItems ? await extraBellItems(auth) : [];
          const items = [...bell.items, ...more].sort((a, b) => +new Date(b.at) - +new Date(a.at));
          response.json({ count: items.filter((i) => i.level === 'attention').length, items });
        } catch (error) {
          next(error);
        }
      },
    ],
  };
}
