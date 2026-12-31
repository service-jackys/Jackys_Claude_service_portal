import type { Request, RequestHandler, Response } from 'express';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { NotificationError, type NotificationService } from './service.js';

export function createNotificationHandlers(
  service: NotificationService,
  requireSignedIn: () => RequestHandler,
): Record<string, RequestHandler[]> {
  const wrap =
    (
      run: (auth: ApplicationAuth, request: Request, response: Response) => Promise<void>,
    ): RequestHandler =>
    async (request, response, next) => {
      try {
        await run(response.locals.auth as ApplicationAuth, request, response);
      } catch (error) {
        if (error instanceof NotificationError)
          problem(response, 400, 'invalid', 'Bad Request', error.message);
        else next(error);
      }
    };
  return {
    list: [
      requireSignedIn(),
      wrap(async (auth, _request, response) => void response.json(await service.list(auth))),
    ],
    clear: [
      requireSignedIn(),
      wrap(async (auth, _request, response) => void response.json(await service.clear(auth))),
    ],
    subscribe: [
      requireSignedIn(),
      wrap(async (auth, request, response) => {
        await service.subscribe(auth, request.body, request.header('user-agent') ?? null);
        response.status(204).send();
      }),
    ],
    unsubscribe: [
      requireSignedIn(),
      wrap(async (auth, request, response) => {
        await service.unsubscribe(auth, request.body);
        response.status(204).send();
      }),
    ],
    status: [
      requireSignedIn(),
      wrap(
        async (auth, request, response) =>
          void response.json(await service.status(auth, request.body)),
      ),
    ],
  };
}
