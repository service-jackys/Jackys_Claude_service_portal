import type { RequestHandler, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { MAX_ATTACHMENT_BYTES } from '../attachments/storage.js';
import {
  MAX_EXPENSE_FILES,
  PettyCashError,
  type PettyCashService,
  type UploadedFile,
} from './service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});
const receipts = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_EXPENSE_FILES },
});

function fail(error: unknown, response: Response): boolean {
  if (error instanceof PettyCashError) {
    if (error.code === 'not-found') problem(response, 404, 'not-found', 'Not Found', error.message);
    else if (error.code === 'forbidden')
      problem(response, 403, 'forbidden', 'Forbidden', error.message);
    else if (error.code === 'locked') problem(response, 409, 'locked', 'Conflict', error.message);
    else problem(response, 400, error.code, 'Bad Request', error.message);
    return true;
  }
  if (error instanceof ZodError) {
    problem(response, 400, 'invalid', 'Bad Request', 'Please check the details and try again.');
    return true;
  }
  return false;
}

const fileOf = (request: Parameters<RequestHandler>[0]): UploadedFile | undefined => {
  const file = (request as unknown as { file?: Express.Multer.File }).file;
  return file
    ? {
        originalname: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
        buffer: file.buffer,
      }
    : undefined;
};
const filesOf = (request: Parameters<RequestHandler>[0]): UploadedFile[] =>
  ((request as unknown as { files?: Express.Multer.File[] }).files ?? []).map((file) => ({
    originalname: file.originalname,
    mimetype: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  }));
// Multipart forms carry the fields as one JSON string in "data" next to the file.
const dataOf = (request: Parameters<RequestHandler>[0]): unknown => {
  const raw = (request.body as { data?: string } | undefined)?.data;
  if (typeof raw !== 'string') return request.body;
  try {
    return JSON.parse(raw);
  } catch {
    throw new PettyCashError('invalid', 'The form could not be read.');
  }
};

export function createPettyCashHandlers(
  service: PettyCashService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission: (permissions: string[]) => RequestHandler,
): Record<string, RequestHandler[]> {
  const see = requireAnyPermission([
    'petty_cash.read',
    'petty_cash.write',
    'petty_cash.check',
    'petty_cash.approve',
    'petty_cash.release',
    'petty_cash.manage',
  ]);
  const act = requireAnyPermission([
    'petty_cash.write',
    'petty_cash.check',
    'petty_cash.approve',
    'petty_cash.release',
  ]);
  const manage = requirePermission('petty_cash.manage');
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
  const month = (request: Parameters<RequestHandler>[0]) => String(request.query.month ?? '');
  const send = (
    response: Response,
    result: { buffer: Buffer; file: { fileName: string; contentType: string } },
  ) => {
    response.setHeader('Content-Type', result.file.contentType);
    response.setHeader('Content-Length', String(result.buffer.length));
    response.setHeader(
      'Content-Disposition',
      `inline; filename="${result.file.fileName.replaceAll('"', '')}"`,
    );
    response.setHeader('Cache-Control', 'private, max-age=60');
    response.send(result.buffer);
  };
  return {
    overview: [
      see,
      wrap(
        async (auth, request, response) =>
          void response.json(
            await service.overview(auth, month(request), String(request.query.voucher ?? '')),
          ),
      ),
    ],
    xlsx: [
      see,
      wrap(async (auth, request, response) => {
        const file = await service.downloadMonth(auth, month(request));
        response
          .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          .set('Content-Disposition', `attachment; filename="${file.fileName}"`)
          .set('Access-Control-Expose-Headers', 'Content-Disposition')
          .send(file.buffer);
      }),
    ],
    createExpense: [
      act,
      receipts.array('file', MAX_EXPENSE_FILES),
      wrap(async (auth, request, response) => {
        response
          .status(201)
          .json({ expense: await service.createExpense(auth, dataOf(request), filesOf(request)) });
      }),
    ],
    updateExpense: [
      act,
      receipts.array('file', MAX_EXPENSE_FILES),
      wrap(async (auth, request, response) => {
        response.json({
          expense: await service.updateExpense(
            auth,
            String(request.params.id),
            dataOf(request),
            filesOf(request),
          ),
        });
      }),
    ],
    removeExpense: [
      act,
      wrap(async (auth, request, response) => {
        await service.removeExpense(auth, String(request.params.id));
        response.status(204).send();
      }),
    ],
    voucherAction: [
      act,
      wrap(async (auth, request, response) => {
        response.json(
          await service.voucherAction(auth, String(request.params.month), request.body),
        );
      }),
    ],
    uploadScan: [
      act,
      upload.single('file'),
      wrap(async (auth, request, response) => {
        response.json(
          await service.uploadScan(
            auth,
            String(request.params.month),
            String(request.query.voucher ?? ''),
            fileOf(request),
          ),
        );
      }),
    ],
    // Signed-URL downloads, authorised by token and expiry like job-card attachments.
    downloadFile: [
      wrap(async (_auth, request, response) => {
        send(
          response,
          await (async () => {
            const r = await service.downloadFile(
              String(request.params.id),
              String(request.query.token ?? ''),
              String(request.query.expires ?? ''),
            );
            return {
              buffer: r.buffer,
              file: { fileName: r.file.fileName, contentType: r.file.contentType },
            };
          })(),
        );
      }),
    ],
    downloadScan: [
      wrap(async (_auth, request, response) => {
        const r = await service.downloadScan(
          String(request.params.id),
          String(request.query.token ?? ''),
          String(request.query.expires ?? ''),
        );
        send(response, {
          buffer: r.buffer,
          file: { fileName: r.file.fileName, contentType: r.file.contentType },
        });
      }),
    ],
    settings: [
      manage,
      wrap(async (_auth, _request, response) => void response.json(await service.settingsView())),
    ],
    saveSettings: [
      manage,
      wrap(async (auth, request, response) => {
        response.json(await service.saveSettings(auth, request.body));
      }),
    ],
  };
}
