import type { RequestHandler } from 'express';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { FormLayoutServiceError, type FormLayoutService } from './service.js';

export function createFormLayoutHandlers(
  service: FormLayoutService,
  requirePermission: (permission: string) => RequestHandler,
  requireSignedIn: () => RequestHandler,
): Record<string, RequestHandler[]> {
  return {
    // Every signed-in person needs the layouts to draw the forms, so no extra permission.
    list: [
      requireSignedIn(),
      async (_request, response, next) => {
        try {
          response.json(await service.list());
        } catch (error) {
          next(error);
        }
      },
    ],
    set: [
      requirePermission('admin.users'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const body = (request.body ?? {}) as Record<string, unknown>;
          response.json(
            await service.set(
              String(request.params.page),
              String(body.layout ?? ''),
              auth.profileId,
              request.header('x-request-id') ?? undefined,
            ),
          );
        } catch (error) {
          if (error instanceof FormLayoutServiceError) {
            problem(response, 400, 'form-layout-invalid', 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
  };
}
