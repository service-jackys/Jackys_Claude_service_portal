export class FleetError extends Error {
  constructor(
    public readonly code: 'not-found' | 'invalid' | 'duplicate',
    message: string,
  ) {
    super(message);
  }
}

export type FleetUpload = { originalname: string; mimetype: string; size: number; buffer: Buffer };

export const idOf = (value: string) => {
  if (!/^\d+$/.test(value)) throw new FleetError('not-found', 'Not found.');
  return value;
};
