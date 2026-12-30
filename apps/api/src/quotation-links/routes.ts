import type { RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import {
  createFromJobsSchema,
  jobChargesSchema,
  linkExistingSchema,
  markNoJobSchema,
  QuotationLinkError,
  switchSchema,
  unlinkSchema,
  type QuotationLinkService,
} from './service.js';

function fail(error: unknown, response: Response): boolean {
  if (error instanceof QuotationLinkError) {
    if (error.code === 'not-found') problem(response, 404, 'not-found', 'Not Found', error.message);
    else if (error.code === 'forbidden')
      problem(response, 403, 'forbidden', 'Forbidden', error.message);
    else if (error.code === 'conflict')
      problem(response, 409, 'conflict', 'Conflict', error.message);
    else problem(response, 400, 'invalid', 'Bad Request', error.message);
    return true;
  }
  if (error instanceof ZodError) {
    problem(
      response,
      400,
      'invalid',
      'Bad Request',
      error.issues[0]?.message ?? 'Please check the details.',
    );
    return true;
  }
  return false;
}

export function createQuotationLinkHandlers(
  service: QuotationLinkService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission: (permissions: string[]) => RequestHandler,
): Record<string, RequestHandler[]> {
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
  const readers = requireAnyPermission([
    'quotation.read',
    'quotation.write',
    'quotation_link.link',
    'quotation_link.unlink',
    'quotation_link.manage',
  ]);
  const id = (request: Parameters<RequestHandler>[0]) => String(request.params.id ?? '');
  return {
    overview: [
      readers,
      wrap(async (auth, _q, response) => void response.json(await service.overview(auth))),
    ],
    state: [
      readers,
      wrap(async (_auth, request, response) => {
        const ids = String(request.query.ids ?? '')
          .split(',')
          .filter(Boolean);
        response.json({ state: await service.stateFor(ids) });
      }),
    ],
    pickJobs: [
      requirePermission('quotation.write'),
      wrap(
        async (_auth, request, response) =>
          void response.json(await service.pickList(String(request.query.search ?? ''))),
      ),
    ],
    jobCharges: [
      requirePermission('quotation.write'),
      wrap(
        async (_auth, request, response) =>
          void response.json(
            await service.jobCharges(jobChargesSchema.parse(request.body).jobCardIds),
          ),
      ),
    ],
    createFromJobs: [
      requirePermission('quotation.write'),
      wrap(async (auth, request, response) => {
        const quotation = await service.createFromJobs(
          auth,
          createFromJobsSchema.parse(request.body),
        );
        response.status(201).json({ quotation });
      }),
    ],
    suggestions: [
      requirePermission('quotation_link.link'),
      wrap(
        async (_auth, request, response) =>
          void response.json(
            await service.suggestions(id(request), String(request.query.search ?? '')),
          ),
      ),
    ],
    linkJob: [
      requirePermission('quotation_link.link'),
      wrap(
        async (auth, request, response) =>
          void response.json({
            state: await service.linkExisting(
              auth,
              id(request),
              linkExistingSchema.parse(request.body),
            ),
          }),
      ),
    ],
    unlinkJob: [
      requirePermission('quotation_link.unlink'),
      wrap(
        async (auth, request, response) =>
          void response.json({
            state: await service.unlink(auth, id(request), unlinkSchema.parse(request.body)),
          }),
      ),
    ],
    noJob: [
      requirePermission('quotation_link.link'),
      wrap(
        async (auth, request, response) =>
          void response.json({
            state: await service.markNoJob(
              auth,
              id(request),
              markNoJobSchema.parse(request.body).noJob,
            ),
          }),
      ),
    ],
    setSwitch: [
      requirePermission('quotation_link.manage'),
      wrap(
        async (auth, request, response) =>
          void response.json(
            await service.setSwitch(auth, switchSchema.parse(request.body).enabled),
          ),
      ),
    ],
    log: [
      readers,
      wrap(
        async (_auth, request, response) =>
          void response.json(
            await service.log(
              request.query.quotationId ? String(request.query.quotationId) : undefined,
            ),
          ),
      ),
    ],
  };
}
