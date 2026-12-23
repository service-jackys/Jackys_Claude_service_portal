import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuotationHandlers } from '../../apps/api/src/quotations/routes.js';

const dubaiToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());

function fakeService() {
  const calls: { create?: Record<string, unknown>; update?: Record<string, unknown> } = {};
  const service = {
    create: async (input: Record<string, unknown>) => {
      calls.create = input;
      return { id: '1' };
    },
    update: async (_id: string, input: Record<string, unknown>) => {
      calls.update = input;
      return { id: '1' };
    },
  };
  return { service: service as never, calls };
}

async function run(handlers: unknown[], body: Record<string, unknown>) {
  const last = handlers[handlers.length - 1] as (
    req: unknown,
    res: unknown,
    next: unknown,
  ) => Promise<void>;
  const response = {
    locals: { auth: { profileId: 'p1' } },
    status() {
      return this;
    },
    json() {
      return this;
    },
  };
  await last({ body, params: { id: '1' }, header: () => undefined }, response, (error: unknown) => {
    throw error;
  });
}

test('A quotation cannot be created on its own any more (job cards first)', async () => {
  const { service, calls } = fakeService();
  const handlers = createQuotationHandlers(
    service,
    (() => (_q: unknown, _r: unknown, next: () => void) => next()) as never,
  ) as unknown as { create: unknown[] };
  const statuses: number[] = [];
  const last = handlers.create[handlers.create.length - 1] as (...a: unknown[]) => Promise<void>;
  const response = {
    locals: { auth: { profileId: 'p1' } },
    status(code: number) {
      statuses.push(code);
      return this;
    },
    type() {
      return this;
    },
    set() {
      return this;
    },
    json() {
      return this;
    },
    send() {
      return this;
    },
  };
  await last({ body: { customerName: 'A' }, header: () => undefined }, response, () => {});
  assert.deepEqual(statuses, [409]);
  assert.equal(calls.create, undefined);
});

test('Editing a quotation never changes its date', async () => {
  const { service, calls } = fakeService();
  const handlers = createQuotationHandlers(
    service,
    (() => (_q: unknown, _r: unknown, next: () => void) => next()) as never,
  ) as unknown as { update: unknown[] };
  await run(handlers.update, { customerName: 'A', quotationDate: '2001-01-01' });
  assert.equal('quotationDate' in (calls.update ?? {}), false);
  assert.equal(calls.update?.customerName, 'A');
});
