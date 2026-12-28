export class FleetError extends Error {
  constructor(
    public readonly code: 'not-found' | 'invalid' | 'duplicate' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

export type FleetUpload = { originalname: string; mimetype: string; size: number; buffer: Buffer };

/** Driving licence copies are personal documents and have their own permission. */
export const canSeeLicences = (auth: { permissions: string[] }) =>
  auth.permissions.some((p) => p === '*' || p === 'fleet.licence');

export function requireLicenceAccess(auth: { permissions: string[] }) {
  if (!canSeeLicences(auth))
    throw new FleetError('forbidden', 'You do not have permission for driving licence copies.');
}

export const idOf = (value: string) => {
  if (!/^\d+$/.test(value)) throw new FleetError('not-found', 'Not found.');
  return value;
};
