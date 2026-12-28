// Fleet files: vehicle documents, and driving licences kept against the driver.
import type { Pool, PoolClient } from 'pg';
import { FLEET_DOCUMENT_TYPES } from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import { findFleetDriver } from '../../../../packages/db/src/fleet-drivers.js';
import {
  deleteFleetDocument,
  findFleetDocument,
  findFleetVehicle,
  insertFleetDocument,
  listFleetSideDocuments,
  type FleetDocument,
  type FleetSide,
} from '../../../../packages/db/src/fleet.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { createSignedDownloadToken, verifySignedDownloadToken } from '../attachments/signed-url.js';
import {
  deleteAttachmentFile,
  readAttachmentFile,
  saveAttachmentFile,
  validateAttachment,
} from '../attachments/storage.js';
import { FleetError, idOf, requireLicenceAccess, type FleetUpload } from './common.js';

export type FleetFiles = { file?: FleetUpload; front?: FleetUpload; back?: FleetUpload };

/** The stored document with a signed link in place of its storage key. */
export function withDocumentLink({ storageKey: _key, ...document }: FleetDocument) {
  const { token, expiresAt } = createSignedDownloadToken(`fleet-${document.id}`);
  return {
    ...document,
    url: `/api/fleet/files/${document.id}/download?token=${token}&expires=${expiresAt}`,
  };
}

function check(file: FleetUpload) {
  try {
    validateAttachment(file);
  } catch (error) {
    throw new FleetError('invalid', (error as Error).message);
  }
}

/** Front and back of a card. The older single "file" field counts as the front. */
function sidesOf(files: FleetFiles): [FleetSide, FleetUpload][] {
  const front = files.front ?? files.file;
  if (!front && !files.back) throw new FleetError('invalid', 'Choose the front or the back.');
  if (files.back?.mimetype === 'application/pdf')
    throw new FleetError(
      'invalid',
      'Back must be a photo. A PDF with both sides goes under Front.',
    );
  const sides: [FleetSide, FleetUpload][] = [];
  if (front) sides.push(['front', front]);
  if (files.back) sides.push(['back', files.back]);
  sides.forEach(([, file]) => check(file));
  return sides;
}

export function createFleetDocumentService(pool: Pool) {
  type Owner = { vehicleId: string | null; driverId: string | null };
  const audit = (
    client: PoolClient,
    auth: ApplicationAuth,
    action: string,
    owner: Owner,
    metadata: Record<string, unknown>,
  ) =>
    insertAuditEvent(client, {
      actorProfileId: auth.profileId,
      action,
      targetType: owner.driverId ? 'fleet_driver' : 'fleet_vehicle',
      targetId: (owner.driverId ?? owner.vehicleId) as string,
      metadata,
    });

  async function store(
    client: PoolClient,
    auth: ApplicationAuth,
    owner: Owner,
    docType: string,
    side: FleetSide | null,
    file: FleetUpload,
  ) {
    const id = await insertFleetDocument(client, {
      ...owner,
      docType,
      side,
      fileName: file.originalname,
      contentType: file.mimetype,
      sizeBytes: file.size,
      storageKey: await saveAttachmentFile(file.buffer, file.mimetype),
      uploadedBy: auth.profileId,
    });
    await audit(client, auth, 'fleet.document.added', owner, {
      documentId: id,
      type: docType,
      ...(side ? { side } : {}),
    });
    return id;
  }

  /** A side uploaded again replaces that side only. Returns the replaced files to delete. */
  async function storeSides(
    client: PoolClient,
    auth: ApplicationAuth,
    owner: Owner,
    docType: 'mulkiya' | 'licence',
    sides: [FleetSide, FleetUpload][],
  ) {
    const existing = await listFleetSideDocuments(client, docType, owner);
    const ids: string[] = [];
    const replaced: string[] = [];
    for (const [side, file] of sides) {
      for (const old of existing.filter((d) => d.side === side)) {
        await deleteFleetDocument(client, old.id);
        replaced.push(old.storageKey);
      }
      ids.push(await store(client, auth, owner, docType, side, file));
    }
    return { ids, replaced };
  }

  async function addDocument(
    auth: ApplicationAuth,
    vehicleId: string,
    docType: string,
    files: FleetFiles,
  ) {
    const type = FLEET_DOCUMENT_TYPES.find((t) => t === docType);
    if (!type) throw new FleetError('invalid', 'Choose the document type.');
    const sides = type === 'mulkiya' ? sidesOf(files) : null;
    if (!sides) {
      if (!files.file) throw new FleetError('invalid', 'Choose a photo or PDF.');
      check(files.file);
    }
    const result = await withTransaction(pool, async (client) => {
      const vehicle = await findFleetVehicle(client, idOf(vehicleId));
      if (!vehicle) throw new FleetError('not-found', 'Vehicle not found.');
      const owner = { vehicleId: vehicle.id, driverId: null };
      if (sides) return storeSides(client, auth, owner, 'mulkiya', sides);
      const id = await store(client, auth, owner, type, null, files.file as FleetUpload);
      return { ids: [id], replaced: [] };
    });
    await Promise.all(result.replaced.map(deleteAttachmentFile));
    return { id: result.ids[0] };
  }

  async function addLicence(auth: ApplicationAuth, driverId: string, files: FleetFiles) {
    requireLicenceAccess(auth);
    const sides = sidesOf(files);
    const result = await withTransaction(pool, async (client) => {
      const driver = await findFleetDriver(client, idOf(driverId));
      if (!driver) throw new FleetError('not-found', 'Driver not found.');
      return storeSides(client, auth, { vehicleId: null, driverId: driver.id }, 'licence', sides);
    });
    await Promise.all(result.replaced.map(deleteAttachmentFile));
    return { id: result.ids[0] };
  }

  async function removeDocument(auth: ApplicationAuth, id: string) {
    const key = await withTransaction(pool, async (client) => {
      const document = await findFleetDocument(client, idOf(id));
      if (!document) throw new FleetError('not-found', 'Document not found.');
      if (document.driverId) requireLicenceAccess(auth);
      await deleteFleetDocument(client, document.id);
      await audit(client, auth, 'fleet.document.removed', document, {
        fileName: document.fileName,
      });
      return document.storageKey;
    });
    await deleteAttachmentFile(key);
  }

  async function downloadDocument(id: string, token: string, expires: string) {
    if (!verifySignedDownloadToken(`fleet-${id}`, token, Number(expires)))
      throw new FleetError('not-found', 'This link has expired. Open the page again.');
    const client = await pool.connect();
    try {
      const document = await findFleetDocument(client, idOf(id));
      if (!document) throw new FleetError('not-found', 'Document not found.');
      return { document, buffer: await readAttachmentFile(document.storageKey) };
    } finally {
      client.release();
    }
  }

  return { addDocument, addLicence, removeDocument, downloadDocument };
}
