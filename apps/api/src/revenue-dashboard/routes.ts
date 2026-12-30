import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import multer from 'multer';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import {
  MAX_WORKBOOK_BYTES,
  RevenueDashboardServiceError,
  type RevenueDashboardService,
} from './service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_WORKBOOK_BYTES, files: 1 },
});

// Without the Transport rules tab (modification #463) a user still gets the one line the other tabs
// show about trip charges, never the rules, the day list or the workbook comparison.
function transportNoticeOnly(data: unknown) {
  const full = data as Record<string, unknown> & {
    summary?: { byJobType?: { key: string }[] } | null;
  };
  return {
    batch: full.batch,
    label: full.label,
    preset: full.preset,
    installTier: full.installTier,
    rules: {},
    matchesWorkbook: true,
    appliedToActive: true,
    notRecalculated: false,
    summary: {
      byJobType: (full.summary?.byJobType ?? []).filter((row) => row.key === 'TRANSPORT'),
    },
  };
}

export function createRevenueDashboardHandlers(
  service: RevenueDashboardService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission?: (permissions: string[]) => RequestHandler,
): Record<string, RequestHandler[]> {
  // The Rate card tab (its own permission) reads the same rules as Logic applied (modification #372).
  const logicOrRateCard = requireAnyPermission
    ? requireAnyPermission(['revenue_dashboard.tab_logic', 'revenue_dashboard.tab_rate_card'])
    : requirePermission('revenue_dashboard.tab_logic');
  // Excel downloads follow the same setting as the screens (modification #463).
  const hides = async (response: Parameters<RequestHandler>[1]) =>
    (await service.workbookDisplay((response.locals.auth as ApplicationAuth).permissions)).hidden;
  return {
    importWorkbook: [
      requirePermission('revenue_dashboard.write'),
      upload.single('file'),
      async (request, response, next) => {
        try {
          const file = (request as unknown as { file?: Express.Multer.File }).file;
          if (!file) {
            problem(response, 400, 'invalid-file', 'Bad Request', 'No file was uploaded.');
            return;
          }
          const auth = response.locals.auth as ApplicationAuth;
          const batch = await service.importWorkbook(
            (request.body as { kind?: unknown } | undefined)?.kind,
            { originalname: file.originalname, size: file.size, buffer: file.buffer },
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response.status(201).json({ batch });
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    downloadBatch: [
      requirePermission('revenue_dashboard.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const file = await service.downloadBatch(
            request.params.id,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', `attachment; filename="${file.fileName.replace(/"/g, '')}"`)
            .set('X-Download-Source', file.source)
            .set('Cache-Control', 'no-store')
            .send(file.buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    batches: [
      requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          response.json(await service.batches());
        } catch (error) {
          next(error);
        }
      },
    ],
    summary: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.summary(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    lpoPending: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.lpoPending(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    invoiceCheck: [
      requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          response.json(await service.invoiceCheck());
        } catch (error) {
          next(error);
        }
      },
    ],
    lpoPendingDetail: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.lpoPendingDetail(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    lpoPendingByMonth: [
      requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          response.json(await service.lpoPendingByMonth());
        } catch (error) {
          next(error);
        }
      },
    ],
    lines: [
      requirePermission('revenue_dashboard.tab_explorer'),
      async (request, response, next) => {
        try {
          const result = await service.lines(request.query);
          response.json({
            batch: result.batch,
            lines: result.items,
            revenue: result.revenue,
            pagination: {
              page: result.page,
              pageSize: result.pageSize,
              total: result.total,
              totalPages: Math.ceil(result.total / result.pageSize),
            },
          });
        } catch (error) {
          next(error);
        }
      },
    ],
    group: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.group(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    matrix: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.matrix(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    exceptions: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.exceptions(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    logic: [
      logicOrRateCard,
      async (_request, response, next) => {
        try {
          response.json(await service.logic());
        } catch (error) {
          next(error);
        }
      },
    ],
    salespersonTransport: [
      requirePermission('revenue_dashboard.tab_logic'),
      async (request, response, next) => {
        try {
          response.json(await service.salespersonTransport(request.query));
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    salespersonTransportExport: [
      requirePermission('revenue_dashboard.tab_logic'),
      async (request, response, next) => {
        try {
          const buffer = await service.salespersonTransportExport(
            request.query,
            await hides(response),
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', 'attachment; filename="transport-not-charged.xlsx"')
            .send(buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    logicInvoices: [
      logicOrRateCard,
      async (request, response, next) => {
        try {
          response.json(await service.logicInvoices(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    getDisplay: [
      requireAnyPermission
        ? requireAnyPermission([
            'revenue_dashboard.read',
            'revenue_dashboard.budget_actual',
            'revenue_dashboard.budget_variance',
          ])
        : requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(await service.workbookDisplay(auth.permissions));
        } catch (error) {
          next(error);
        }
      },
    ],
    saveDisplay: [
      requirePermission('revenue_dashboard.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          if (!auth.permissions.includes('*')) {
            problem(response, 403, 'forbidden', 'Forbidden', 'Only the Admin can change this.');
            return;
          }
          await service.saveWorkbookDisplay(
            (request.body as { workbookInfo?: unknown } | undefined)?.workbookInfo,
            auth.profileId,
          );
          response.json(await service.workbookDisplay(auth.permissions));
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    transportRules: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const full = await service.transportRules(request.query as Record<string, unknown>);
          const allowed =
            auth.permissions.includes('*') ||
            auth.permissions.includes('revenue_dashboard.tab_transport');
          response.json(allowed ? full : transportNoticeOnly(full));
        } catch (error) {
          next(error);
        }
      },
    ],
    saveTransportRules: [
      requirePermission('revenue_dashboard.transport_rules'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(await service.saveTransportRulesAndApply(request.body, auth.profileId));
        } catch (error) {
          if (error instanceof Error && error.name === 'ZodError') {
            problem(
              response,
              400,
              'invalid-transport-rules',
              'Bad Request',
              'Send dailyCap, deliveryOnlyCap and mixedInvoiceTransport as true or false.',
            );
            return;
          }
          next(error);
        }
      },
    ],
    rateCard: [
      requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          response.json(await service.rateCard());
        } catch (error) {
          next(error);
        }
      },
    ],
    rateStatus: [
      requirePermission('revenue_dashboard.read'),
      async (_request, response, next) => {
        try {
          response.json(await service.rateStatus());
        } catch (error) {
          next(error);
        }
      },
    ],
    lockRateCard: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(await service.lockRateCard(request.body, auth.profileId));
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          if (error instanceof Error && error.name === 'ZodError') {
            problem(
              response,
              400,
              'invalid-rates',
              'Bad Request',
              'Send every rate as a number of 0 or more.',
            );
            return;
          }
          next(error);
        }
      },
    ],
    resetRateCard: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (_request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(await service.resetRateCard(auth.profileId));
        } catch (error) {
          next(error);
        }
      },
    ],
    applyRateCardToMasters: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(
            await service.applyRateCardToMasters(request.body, auth.profileId, randomUUID()),
          );
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    restoreMastersToWorkbookRates: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(
            await service.restoreMastersToWorkbookRates(request.body, auth.profileId, randomUUID()),
          );
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    saveFridgeLogic: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(await service.saveFridgeLogicSettings(request.body, auth.profileId));
        } catch (error) {
          if (error instanceof Error && error.name === 'ZodError') {
            problem(
              response,
              400,
              'invalid-fridge-logic',
              'Bad Request',
              'Send every fridge rate as a number of 0 or more, and the switch as true or false.',
            );
            return;
          }
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    freezerPreview: [
      requirePermission('revenue_dashboard.rate_card_edit'),
      async (_request, response, next) => {
        try {
          response.json(await service.freezerPreview());
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    scenarioDefaults: [
      requirePermission('revenue_dashboard.tab_scenario'),
      async (_request, response, next) => {
        try {
          response.json(await service.scenarioDefaults());
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    scenarioRun: [
      requirePermission('revenue_dashboard.tab_scenario'),
      async (request, response, next) => {
        try {
          response.json(await service.scenarioRun(request.body));
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    scenarioExport: [
      requirePermission('revenue_dashboard.export'),
      requirePermission('revenue_dashboard.tab_scenario'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const buffer = await service.scenarioExport(
            request.body,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
            await hides(response),
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', 'attachment; filename="fridge-scenario-comparison.xlsx"')
            .send(buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    logicExample: [
      logicOrRateCard,
      async (request, response, next) => {
        try {
          response.json(await service.logicExample(request.query));
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    exportWorkbook: [
      requirePermission('revenue_dashboard.export'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const buffer = await service.exportWorkbook(
            request.query,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
            await hides(response),
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', 'attachment; filename="service-revenue-report.xlsx"')
            .send(buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    clubbedJobs: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          response.json(await service.clubbedJobsReport(request.query));
        } catch (error) {
          next(error);
        }
      },
    ],
    exportClubbedJobs: [
      requirePermission('revenue_dashboard.export'),
      async (request, response, next) => {
        try {
          const buffer = await service.exportClubbedJobs(request.query, await hides(response));
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', 'attachment; filename="clubbed-jobs.xlsx"')
            .send(buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    exportView: [
      requirePermission('revenue_dashboard.export'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const buffer = await service.exportView(
            request.query,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
            await hides(response),
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', 'attachment; filename="service-revenue-view.xlsx"')
            .send(buffer);
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    activity: [
      requirePermission('revenue_dashboard.read'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          await service.recordActivity(
            request.query,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response.status(204).end();
        } catch (error) {
          if (error instanceof RevenueDashboardServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    budget: [
      requirePermission('revenue_dashboard.budget_actual'),
      async (_request, response, next) => {
        try {
          response.json(await service.budget());
        } catch (error) {
          next(error);
        }
      },
    ],
  };
}
