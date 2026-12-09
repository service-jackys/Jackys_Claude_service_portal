import type { RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import {
  MAX_STOCK_FILE_BYTES,
  StockMasterServiceError,
  type StockMasterService,
} from './service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_STOCK_FILE_BYTES, files: 1 },
});

export function createStockMasterHandlers(
  service: StockMasterService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission: (permissions: string[]) => RequestHandler = (permissions) =>
    requirePermission(permissions[0]),
): Record<string, RequestHandler[]> {
  return {
    upload: [
      requirePermission('stock.write'),
      upload.single('file'),
      async (request, response, next) => {
        try {
          const file = (request as unknown as { file?: Express.Multer.File }).file;
          if (!file) {
            problem(response, 400, 'invalid-file', 'Bad Request', 'No file was uploaded.');
            return;
          }
          const auth = response.locals.auth as ApplicationAuth;
          const result = await service.upload(
            { originalname: file.originalname, size: file.size, buffer: file.buffer },
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response.status(201).json({ upload: result });
        } catch (error) {
          if (error instanceof StockMasterServiceError) {
            problem(response, 400, error.code, 'Bad Request', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    download: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const file = await service.download(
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
          if (error instanceof StockMasterServiceError) {
            problem(
              response,
              error.code === 'no-data' ? 404 : 400,
              error.code,
              error.code === 'no-data' ? 'Not Found' : 'Bad Request',
              error.message,
            );
            return;
          }
          next(error);
        }
      },
    ],
    supplierTemplate: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const file = await service.supplierTemplate(
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', `attachment; filename="${file.fileName}"`)
            .set('Cache-Control', 'no-store')
            .send(file.buffer);
        } catch (error) {
          if (error instanceof StockMasterServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    status: [
      requirePermission('stock.write'),
      async (_request, response, next) => {
        try {
          response.setHeader('Cache-Control', 'no-store');
          response.json(await service.status());
        } catch (error) {
          next(error);
        }
      },
    ],
    facets: [
      requirePermission('stock.read'),
      async (_request, response, next) => {
        try {
          response.setHeader('Cache-Control', 'private, max-age=300');
          response.json(await service.facets());
        } catch (error) {
          next(error);
        }
      },
    ],
    search: [
      // Also used by the Quotation / Inspection product pickers.
      requireAnyPermission(['stock.read', 'quotation.write', 'inspection.write']),
      async (request, response, next) => {
        try {
          response.setHeader('Cache-Control', 'no-store');
          response.json(await service.search(request.query));
        } catch (error) {
          if (error instanceof ZodError) {
            problem(response, 400, 'invalid-query', 'Bad Request', 'Invalid search query.');
            return;
          }
          next(error);
        }
      },
    ],
    capacityList: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          response.setHeader('Cache-Control', 'no-store');
          response.json(await service.capacityList(request.query));
        } catch (error) {
          if (error instanceof ZodError) {
            problem(response, 400, 'invalid-query', 'Bad Request', 'Invalid query.');
            return;
          }
          next(error);
        }
      },
    ],
    capacityDownload: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const file = await service.capacityDownload(
            request.query,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response
            .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .set('Content-Disposition', `attachment; filename="${file.fileName.replace(/"/g, '')}"`)
            .set('Cache-Control', 'no-store')
            .send(file.buffer);
        } catch (error) {
          if (error instanceof ZodError) {
            problem(response, 400, 'invalid-query', 'Bad Request', 'Invalid query.');
            return;
          }
          if (error instanceof StockMasterServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    capacitySet: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          const item = await service.capacitySet(
            String(request.params.itemCode ?? ''),
            request.body,
            auth.profileId,
            request.header('x-request-id') ?? undefined,
          );
          response.json({ item });
        } catch (error) {
          if (error instanceof ZodError) {
            problem(
              response,
              400,
              'invalid-body',
              'Bad Request',
              'Litres must be a number from 1 to 5000, or empty to work it out again.',
            );
            return;
          }
          if (error instanceof StockMasterServiceError) {
            problem(response, 404, error.code, 'Not Found', error.message);
            return;
          }
          next(error);
        }
      },
    ],
    capacityRecalculate: [
      requirePermission('stock.write'),
      async (request, response, next) => {
        try {
          const auth = response.locals.auth as ApplicationAuth;
          response.json(
            await service.capacityRecalculate(
              auth.profileId,
              request.header('x-request-id') ?? undefined,
            ),
          );
        } catch (error) {
          next(error);
        }
      },
    ],
  };
}
