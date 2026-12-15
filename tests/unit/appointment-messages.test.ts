import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMessageDrafts,
  canSendMessages,
  messageLink,
  toWhatsAppNumber,
} from '../../apps/api/src/appointments/messages.js';
import type { AppointmentRecord } from '../../packages/db/src/appointments.js';

function appointment(overrides: Partial<AppointmentRecord> = {}): AppointmentRecord {
  return {
    id: '1',
    appointmentReference: 'APT-2026-00001',
    customerName: 'Aisha Khan',
    contactNumber: '050 123 4567',
    customerEmail: 'aisha@example.test',
    address: 'Villa 4, Al Barsha',
    region: 'Dubai',
    brand: 'VENUS',
    model: 'VW550',
    faultDescription: 'Not cooling',
    jobWarranty: 'In Warranty',
    appointmentDate: '2026-10-12',
    status: 'Scheduled',
    technicianId: '7',
    ...overrides,
  } as AppointmentRecord;
}

test('toWhatsAppNumber turns local UAE numbers into wa.me numbers', () => {
  assert.equal(toWhatsAppNumber('0501234567'), '971501234567');
  assert.equal(toWhatsAppNumber('050 123 4567'), '971501234567');
  assert.equal(toWhatsAppNumber('501234567'), '971501234567');
  assert.equal(toWhatsAppNumber('+971 50 123 4567'), '971501234567');
  assert.equal(toWhatsAppNumber('00971501234567'), '971501234567');
  assert.equal(toWhatsAppNumber('0501234567 / 0559876543'), '971501234567');
  assert.equal(toWhatsAppNumber('043211234'), '97143211234');
});

test('toWhatsAppNumber refuses numbers it cannot place', () => {
  assert.equal(toWhatsAppNumber(null), null);
  assert.equal(toWhatsAppNumber(''), null);
  assert.equal(toWhatsAppNumber('N/A'), null);
  assert.equal(toWhatsAppNumber('123'), null);
});

test('only Scheduled and In Progress appointments can be messaged', () => {
  assert.equal(canSendMessages('Scheduled'), true);
  assert.equal(canSendMessages('In Progress'), true);
  assert.equal(canSendMessages('Completed'), false);
  assert.equal(canSendMessages('Cancelled'), false);
});

test('customer drafts carry reference, product and date, and never name the technician', () => {
  const drafts = buildMessageDrafts(appointment(), {
    name: 'Siva',
    phone: '0559876543',
    email: 'siva@example.test',
  });
  const booked = drafts.find((d) => d.template === 'customer_booked')!;
  for (const text of [booked.body, booked.emailBody]) {
    assert.match(text, /Dear Aisha Khan,/);
    assert.match(text, /APT-2026-00001/);
    assert.match(text, /Product: VENUS VW550/);
    assert.match(text, /12 October 2026/);
    assert.match(text, /Our technician will contact you soon/);
    assert.doesNotMatch(text, /Siva/);
  }
  assert.equal(booked.whatsappNumber, '971501234567');
  // WhatsApp keeps "reply to this message"; the email gives the service centre contact instead.
  assert.match(booked.body, /simply reply to this message/);
  assert.doesNotMatch(booked.emailBody, /reply to this message/i);
  assert.match(booked.emailBody, /\+971 4 336 1695/);
  assert.match(booked.emailBody, /service@jackys\.com/);
  assert.match(booked.emailBody, /Kind regards,/);
  const rescheduled = drafts.find((d) => d.template === 'customer_rescheduled')!;
  assert.match(rescheduled.body, /has been rescheduled/);
  assert.match(rescheduled.emailBody, /New appointment date: Monday, 12 October 2026/);
});

test('the brand is not repeated when the model already starts with it', () => {
  const draft = buildMessageDrafts(
    appointment({ brand: 'VENUS', model: 'VENUS WASHING MACHINE,7 KG, FRONT LOAD' }),
    null,
  )[0]!;
  assert.match(draft.emailBody, /Product: VENUS WASHING MACHINE, 7 KG, FRONT LOAD\n/);
  assert.doesNotMatch(draft.emailBody, /VENUS VENUS/);
});

test('technician draft needs an assigned technician', () => {
  const without = buildMessageDrafts(appointment({ technicianId: null }), null).find(
    (d) => d.template === 'technician_assigned',
  )!;
  assert.equal(without.body, '');
  assert.match(without.whatsappUnavailableReason ?? '', /Assign a technician/);
  assert.equal(messageLink('whatsapp', without), null);

  const withTech = buildMessageDrafts(appointment(), {
    name: 'Siva',
    phone: '0559876543',
    email: null,
  }).find((d) => d.template === 'technician_assigned')!;
  assert.match(withTech.body, /Address: Villa 4, Al Barsha, Dubai/);
  assert.match(withTech.body, /Fault: Not cooling/);
  assert.equal(withTech.whatsappNumber, '971559876543');
  assert.equal(messageLink('email', withTech), null);
  assert.match(withTech.emailUnavailableReason ?? '', /no email/);
});

test('links are encoded for wa.me and mailto', () => {
  const draft = buildMessageDrafts(appointment(), null)[0]!;
  const wa = messageLink('whatsapp', draft)!;
  assert.ok(wa.url.startsWith('https://wa.me/971501234567?text='));
  assert.ok(wa.url.includes('Dear%20Aisha%20Khan'));
  assert.ok(wa.url.includes('simply%20reply'));
  assert.equal(wa.recipient, '+971501234567');
  const mail = messageLink('email', draft)!;
  assert.ok(mail.url.startsWith('mailto:aisha@example.test?subject='));
  assert.ok(mail.url.includes('&body='));
  assert.ok(mail.url.includes('%2B971%204%20336%201695'));
  assert.ok(!mail.url.includes('simply%20reply'));
});

test('missing customer phone or email explains why', () => {
  const draft = buildMessageDrafts(
    appointment({ contactNumber: null, customerEmail: null }),
    null,
  )[0]!;
  assert.match(draft.whatsappUnavailableReason ?? '', /No customer phone/);
  assert.match(draft.emailUnavailableReason ?? '', /No customer email/);
});

test('Out Warranty customer messages carry the italic note with the Rate card fee', () => {
  const drafts = buildMessageDrafts(appointment({ jobWarranty: 'Out Warranty' }), null, {
    inspectionFee: 60,
  });
  const note =
    'Note: As this product is out of warranty, we will share a quotation with you for approval before any repair work begins. An inspection fee of AED 60 (inclusive of VAT) applies only if you choose not to proceed with the repair.';
  for (const template of ['customer_booked', 'customer_rescheduled']) {
    const draft = drafts.find((d) => d.template === template)!;
    assert.equal(draft.note, note);
    // Email: plain note between the "change the date" paragraph and "Kind regards".
    assert.ok(draft.emailBody.includes(`quoting the reference above.\n\n${note}\n\nKind regards,`));
    // WhatsApp: underscores make it italic.
    assert.ok(draft.body.includes(`\n\n_${note}_\n\nKind regards,`));
  }
  assert.equal(drafts.find((d) => d.template === 'technician_assigned')!.note, null);
  assert.doesNotMatch(note, /included in the repair/i);
});

test('the Out Warranty note falls back to no amount when the Rate card line is missing', () => {
  const draft = buildMessageDrafts(appointment({ jobWarranty: 'Out Warranty' }), null)[0]!;
  assert.match(
    draft.emailBody,
    /A standard inspection fee applies only if you choose not to proceed/,
  );
  assert.doesNotMatch(draft.emailBody, /AED/);
});

test('In Warranty and unknown warranty messages are unchanged', () => {
  for (const jobWarranty of ['In Warranty', null, '']) {
    const draft = buildMessageDrafts(appointment({ jobWarranty }), null, { inspectionFee: 60 })[0]!;
    assert.equal(draft.note, null);
    assert.doesNotMatch(draft.emailBody, /Note:/);
    assert.doesNotMatch(draft.body, /Note:/);
  }
});
