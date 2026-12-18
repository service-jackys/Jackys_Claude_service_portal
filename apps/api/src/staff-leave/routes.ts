import type { RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { LeaveServiceError, type LeaveService } from './service.js';

function fail(error: unknown, response: Response): boolean {
  if (error instanceof LeaveServiceError) {
    if (error.code === 'not-found') problem(response, 404, 'not-found', 'Not Found', error.message);
    else if (error.code === 'forbidden')
      problem(response, 403, 'forbidden', 'Forbidden', error.message);
    else problem(response, 400, error.code, 'Bad Request', error.message);
    return true;
  }
  if (error instanceof ZodError) {
    problem(response, 400, 'invalid', 'Bad Request', 'Please check the details and try again.');
    return true;
  }
  return false;
}

export function createLeaveHandlers(
  service: LeaveService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission: (permissions: string[]) => RequestHandler,
): Record<string, RequestHandler[]> {
  const see = requireAnyPermission([
    'leave_planner.read',
    'leave_planner.self',
    'leave_planner.write',
  ]);
  // Own-leave users pass here; the service lets them act on their own row only.
  const write = requireAnyPermission(['leave_planner.write', 'leave_planner.self']);
  const manage = requirePermission('leave_planner.manage');
  const wrap =
    (
      run: (
        auth: ApplicationAuth,
        request: Parameters<RequestHandler>[0],
        response: Parameters<RequestHandler>[1],
      ) => Promise<void>,
    ): RequestHandler =>
    async (request, response, next) => {
      try {
        await run(response.locals.auth as ApplicationAuth, request, response);
      } catch (error) {
        if (fail(error, response)) return;
        next(error);
      }
    };
  const year = (value: unknown) => Number(value ?? new Date().getFullYear());
  return {
    planner: [
      see,
      wrap(async (auth, request, response) => {
        response.json(await service.planner(auth, year(request.query.year)));
      }),
    ],
    plannerXlsx: [
      see,
      wrap(async (auth, request, response) => {
        const file = await service.downloadPlanner(auth, year(request.query.year));
        response
          .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          .set('Content-Disposition', `attachment; filename="${file.fileName}"`)
          .set('Access-Control-Expose-Headers', 'Content-Disposition')
          .send(file.buffer);
      }),
    ],
    check: [
      write,
      wrap(async (auth, request, response) => {
        response.json(await service.check(auth, request.query));
      }),
    ],
    create: [
      write,
      wrap(async (auth, request, response) => {
        response.status(201).json({ leave: await service.create(auth, request.body) });
      }),
    ],
    update: [
      write,
      wrap(async (auth, request, response) => {
        response.json({
          leave: await service.update(auth, String(request.params.id), request.body),
        });
      }),
    ],
    staff: [
      manage,
      wrap(async (_auth, _request, response) => {
        response.json(await service.staffMaster());
      }),
    ],
    staffCreate: [
      manage,
      wrap(async (auth, request, response) => {
        response.status(201).json({ staff: await service.saveStaff(auth, null, request.body) });
      }),
    ],
    staffUpdate: [
      manage,
      wrap(async (auth, request, response) => {
        response.json({
          staff: await service.saveStaff(auth, String(request.params.id), request.body),
        });
      }),
    ],
    limits: [
      manage,
      wrap(async (auth, request, response) => {
        response.json({ limits: await service.saveLimits(auth, request.body) });
      }),
    ],
  };
}
