import type { RequestHandler, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { problem } from '../api/problem.js';
import { MAX_ATTACHMENT_BYTES } from '../attachments/storage.js';
import { canSeeLicences } from './common.js';
import { FleetError, type FleetService, type FleetUpload } from './service.js';

const sides = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 2 },
}).fields([
  { name: 'file', maxCount: 1 },
  { name: 'front', maxCount: 1 },
  { name: 'back', maxCount: 1 },
]);

const sideFiles = (request: unknown) => {
  const files = (request as { files?: Record<string, FleetUpload[]> }).files ?? {};
  return { file: files.file?.[0], front: files.front?.[0], back: files.back?.[0] };
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

function fail(error: unknown, response: Response): boolean {
  if (error instanceof FleetError) {
    if (error.code === 'not-found') problem(response, 404, 'not-found', 'Not Found', error.message);
    else if (error.code === 'duplicate')
      problem(response, 409, 'duplicate', 'Conflict', error.message);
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

export function createFleetHandlers(
  service: FleetService,
  requirePermission: (permission: string) => RequestHandler,
  requireAnyPermission: (permissions: string[]) => RequestHandler,
): Record<string, RequestHandler[]> {
  const see = requireAnyPermission(['fleet.read', 'fleet.write']);
  const write = requirePermission('fleet.write');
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
  const check = requireAnyPermission(['fleet.check', 'fleet.write']);
  const admin = requirePermission('fleet.admin');
  const id = (request: Parameters<RequestHandler>[0]) => String(request.params.id);
  return {
    checkList: [
      check,
      wrap(async (auth, _request, response) => {
        response.json(await service.checkList(auth));
      }),
    ],
    createCheck: [
      check,
      upload.single('file'),
      wrap(async (auth, request, response) => {
        const file = (
          request as typeof request & { file?: Parameters<FleetService['addCheck']>[2] }
        ).file;
        response.status(201).json(await service.addCheck(auth, request.body, file));
      }),
    ],
    removeCheck: [
      write,
      wrap(async (auth, request, response) => {
        await service.removeCheck(auth, id(request));
        response.status(204).send();
      }),
    ],
    downloadCheckFile: [
      wrap(async (_auth, request, response) => {
        const { document, buffer } = await service.downloadCheckFile(
          id(request),
          String(request.query.token ?? ''),
          String(request.query.expires ?? ''),
        );
        response
          .set('Content-Type', document.contentType)
          .set(
            'Content-Disposition',
            `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
          )
          .send(buffer);
      }),
    ],
    exportFleet: [
      see,
      wrap(async (_auth, _request, response) => {
        response
          .set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          .set('Content-Disposition', 'attachment; filename="fleet.xlsx"')
          .send(await service.exportWorkbook());
      }),
    ],
    overview: [
      see,
      wrap(async (_auth, _request, response) => void response.json(await service.overview())),
    ],
    vehicle: [
      see,
      wrap(async (auth, request, response) => {
        response.json(await service.vehicle(id(request), canSeeLicences(auth)));
      }),
    ],
    createVehicle: [
      write,
      wrap(async (auth, request, response) => {
        response.status(201).json({ vehicle: await service.saveVehicle(auth, null, request.body) });
      }),
    ],
    updateVehicle: [
      write,
      wrap(async (auth, request, response) => {
        response.json({ vehicle: await service.saveVehicle(auth, id(request), request.body) });
      }),
    ],
    servicePlans: [
      admin,
      wrap(async (_auth, _request, response) => void response.json(await service.servicePlans())),
    ],
    savePlan: [
      admin,
      wrap(async (auth, request, response) => {
        const { vehicleType, fuelType } = request.params;
        await service.savePlan(auth, String(vehicleType), String(fuelType), request.body);
        response.status(204).send();
      }),
    ],
    saveIntervals: [
      admin,
      wrap(async (auth, request, response) => {
        await service.saveIntervals(auth, id(request), request.body);
        response.status(204).send();
      }),
    ],
    createService: [
      write,
      wrap(async (auth, request, response) => {
        response
          .status(201)
          .json({ service: await service.addService(auth, id(request), request.body) });
      }),
    ],
    updateService: [
      write,
      wrap(async (auth, request, response) => {
        response.json({ service: await service.changeService(auth, id(request), request.body) });
      }),
    ],
    removeService: [
      write,
      wrap(async (auth, request, response) => {
        await service.removeService(auth, id(request));
        response.status(204).send();
      }),
    ],
    uploadDocument: [
      write,
      sides,
      wrap(async (auth, request, response) => {
        const docType = String(request.body?.docType ?? '');
        response
          .status(201)
          .json(await service.addDocument(auth, id(request), docType, sideFiles(request)));
      }),
    ],
    uploadLicence: [
      write,
      requirePermission('fleet.licence'),
      sides,
      wrap(async (auth, request, response) => {
        response.status(201).json(await service.addLicence(auth, id(request), sideFiles(request)));
      }),
    ],
    removeDocument: [
      write,
      wrap(async (auth, request, response) => {
        await service.removeDocument(auth, id(request));
        response.status(204).send();
      }),
    ],
    drivers: [
      see,
      wrap(async (auth, _request, response) => {
        const canWrite = auth.permissions.some((p) => p === '*' || p === 'fleet.write');
        response.json(await service.drivers(canWrite, canSeeLicences(auth)));
      }),
    ],
    createDriver: [
      write,
      wrap(async (auth, request, response) => {
        response.status(201).json({ driver: await service.saveDriver(auth, null, request.body) });
      }),
    ],
    updateDriver: [
      write,
      wrap(async (auth, request, response) => {
        response.json({ driver: await service.saveDriver(auth, id(request), request.body) });
      }),
    ],
    createChange: [
      write,
      wrap(async (auth, request, response) => {
        response.status(201).json(await service.addChange(auth, request.body));
      }),
    ],
    removeChange: [
      write,
      wrap(async (auth, request, response) => {
        await service.removeChange(auth, id(request));
        response.status(204).send();
      }),
    ],
    fines: [
      see,
      wrap(async (_auth, _request, response) => void response.json(await service.fines())),
    ],
    createFine: [
      write,
      upload.single('file'),
      wrap(async (auth, request, response) => {
        const file = (request as typeof request & { file?: Parameters<FleetService['addFine']>[2] })
          .file;
        response.status(201).json(await service.addFine(auth, request.body, file));
      }),
    ],
    confirmFine: [
      write,
      wrap(async (auth, request, response) => {
        await service.confirmFine(auth, id(request), request.body);
        response.status(204).send();
      }),
    ],
    payFine: [
      write,
      wrap(async (auth, request, response) => {
        await service.payFine(auth, id(request));
        response.status(204).send();
      }),
    ],
    removeFine: [
      write,
      wrap(async (auth, request, response) => {
        await service.removeFine(auth, id(request));
        response.status(204).send();
      }),
    ],
    downloadFineFile: [
      wrap(async (_auth, request, response) => {
        const { document, buffer } = await service.downloadFineFile(
          id(request),
          String(request.query.token ?? ''),
          String(request.query.expires ?? ''),
        );
        response
          .set('Content-Type', document.contentType)
          .set(
            'Content-Disposition',
            `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
          )
          .send(buffer);
      }),
    ],
    // Signed-URL download, authorised by token and expiry like job-card attachments.
    downloadDocument: [
      wrap(async (_auth, request, response) => {
        const { document, buffer } = await service.downloadDocument(
          id(request),
          String(request.query.token ?? ''),
          String(request.query.expires ?? ''),
        );
        response
          .set('Content-Type', document.contentType)
          .set(
            'Content-Disposition',
            `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
          )
          .send(buffer);
      }),
    ],
  };
}
