import type { AppointmentRecord } from '../../../../packages/db/src/appointments.js';

// Messages prepared from an appointment. The portal never sends anything: it
// builds the text and a wa.me / mailto link, staff press Send in their own app.
// Text is plain English so it reads the same in WhatsApp and in email.

export type MessageTemplate = 'customer_booked' | 'customer_rescheduled' | 'technician_assigned';
export type MessageChannel = 'whatsapp' | 'email';

export type MessageTechnician = {
  name: string;
  phone: string | null;
  email: string | null;
} | null;

export type MessageDraft = {
  template: MessageTemplate;
  label: string;
  recipientType: 'customer' | 'technician';
  recipientName: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  email: string | null;
  subject: string;
  /** WhatsApp wording (and the technician message). */
  body: string;
  /** Email wording: contact details instead of "reply to this message". */
  emailBody: string;
  /**
   * The Out Warranty note, as plain text, when this message carries one. The WhatsApp
   * wording has it wrapped in underscores (italic in WhatsApp); the email wording has
   * it plain. The screen uses this to show the note italic and smaller.
   */
  note: string | null;
  // Why a channel cannot be used, so the screen can say it instead of just greying out.
  whatsappUnavailableReason: string | null;
  emailUnavailableReason: string | null;
};

const COMPANY = "Jacky's Distribution Service Centre";
// Where a customer reaches us to change a date (printed in the email wording).
const SERVICE_PHONE = '+971 4 336 1695';
const SERVICE_EMAIL = 'service@jackys.com';

// UAE numbers as typed in the portal ("0501234567", "050 123 4567", "+971 50 ...",
// or two numbers joined with " / ") -> digits with country code for wa.me.
// Only the first number is used. Returns null when it cannot be placed.
export function toWhatsAppNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const first = value.split(/\s*(?:\/|,|;|\n|\bor\b|&)\s*/i)[0] ?? '';
  let digits = first.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('971')) {
    digits = digits.slice(3);
    if (digits.startsWith('0')) digits = digits.slice(1);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length > 9) {
    // Already international with another country code.
    return digits.length <= 15 ? digits : null;
  }
  if (digits.length === 9 || digits.length === 8) return `971${digits}`;
  return null;
}

export function formatMessageDate(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(value.valueOf())) return date;
  const weekday = value.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  return `${weekday}, ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

function productLine(a: AppointmentRecord): string {
  const brand = (a.brand ?? '').trim();
  // Models often start with the brand already ("VENUS WASHING MACHINE"): do not repeat it.
  const model = (a.model ?? '').trim().replace(/,(?=\S)/g, ', ');
  const both =
    brand && model && !model.toUpperCase().startsWith(brand.toUpperCase())
      ? `${brand} ${model}`
      : model || brand;
  return both || 'your product';
}

// Only Out Warranty jobs carry the note. The fee is the Rate card's "OOW inspection"
// line (VAT inclusive), read by the caller; without it the note still goes out, just
// without an amount.
export function isOutWarranty(warranty: string | null | undefined): boolean {
  return /^out[\s-]*(of\s+)?warranty$/i.test((warranty ?? '').trim());
}

export function outWarrantyNote(inspectionFee: number | null | undefined): string {
  const amount =
    typeof inspectionFee === 'number' && Number.isFinite(inspectionFee) && inspectionFee > 0
      ? `An inspection fee of AED ${Number.isInteger(inspectionFee) ? inspectionFee : inspectionFee.toFixed(2)} (inclusive of VAT)`
      : 'A standard inspection fee';
  return `Note: As this product is out of warranty, we will share a quotation with you for approval before any repair work begins. ${amount} applies only if you choose not to proceed with the repair.`;
}

function customerBody(
  a: AppointmentRecord,
  kind: 'booked' | 'rescheduled',
  channel: MessageChannel,
  note: string | null = null,
) {
  const email = channel === 'email';
  const lines = [
    `Dear ${a.customerName},`,
    '',
    email ? `Thank you for contacting ${COMPANY}.` : `Thank you for choosing ${COMPANY}.`,
    '',
    kind === 'booked'
      ? email
        ? 'We are pleased to confirm your service appointment with the following details:'
        : 'We are pleased to confirm your service appointment:'
      : email
        ? 'Your service appointment has been rescheduled. The new details are:'
        : 'Your service appointment has been rescheduled:',
    '',
    `${email ? 'Appointment reference' : 'Reference'}: ${a.appointmentReference}`,
    `Product: ${productLine(a)}`,
    `${kind === 'booked' ? (email ? 'Appointment date' : 'Date') : email ? 'New appointment date' : 'New date'}: ${formatMessageDate(a.appointmentDate)}`,
    '',
    'Our technician will contact you soon to confirm the visit. Please keep your phone reachable on that day.',
  ];
  if (email) {
    lines.push(
      '',
      `Should you need to change the ${kind === 'booked' ? 'appointment date' : 'date again'}, please call our Service Centre on ${SERVICE_PHONE} or email us at ${SERVICE_EMAIL}, quoting the reference above.`,
      ...(note ? ['', note] : []),
      '',
      'Kind regards,',
      COMPANY,
      `Tel: ${SERVICE_PHONE} | Email: ${SERVICE_EMAIL}`,
    );
  } else {
    // The sentence continues the paragraph above, as in the approved wording.
    lines[lines.length - 1] += ' If you need to change the date, simply reply to this message.';
    if (note) lines.push('', `_${note}_`);
    lines.push('', 'Kind regards,', COMPANY);
  }
  return lines.join('\n');
}

function technicianBody(a: AppointmentRecord, tech: NonNullable<MessageTechnician>) {
  const place = [a.address, a.region].filter(Boolean).join(', ');
  const lines = [
    `Hi ${tech.name}, new job for you.`,
    '',
    `Job: ${a.appointmentReference}`,
    `Date: ${formatMessageDate(a.appointmentDate)}`,
    `Customer: ${a.customerName}${a.contactNumber ? ` (${a.contactNumber})` : ''}`,
  ];
  if (place) lines.push(`Address: ${place}`);
  lines.push(`Product: ${productLine(a)}`);
  if (a.faultDescription) lines.push(`Fault: ${a.faultDescription}`);
  if (a.jobWarranty) lines.push(`Warranty: ${a.jobWarranty}`);
  lines.push('', COMPANY);
  return lines.join('\n');
}

export function buildMessageDrafts(
  appointment: AppointmentRecord,
  technician: MessageTechnician,
  options: { inspectionFee?: number | null } = {},
): MessageDraft[] {
  const note = isOutWarranty(appointment.jobWarranty)
    ? outWarrantyNote(options.inspectionFee)
    : null;
  const customerWa = toWhatsAppNumber(appointment.contactNumber);
  const customerEmail = appointment.customerEmail || null;
  const customer = (
    template: 'customer_booked' | 'customer_rescheduled',
    label: string,
    kind: 'booked' | 'rescheduled',
  ): MessageDraft => ({
    template,
    label,
    recipientType: 'customer',
    recipientName: appointment.customerName,
    phone: appointment.contactNumber,
    whatsappNumber: customerWa,
    email: customerEmail,
    subject: `Service appointment ${appointment.appointmentReference} ${kind === 'booked' ? 'confirmed' : 'rescheduled'}`,
    body: customerBody(appointment, kind, 'whatsapp', note),
    emailBody: customerBody(appointment, kind, 'email', note),
    note,
    whatsappUnavailableReason: customerWa
      ? null
      : appointment.contactNumber
        ? 'The customer phone number does not look like a valid number.'
        : 'No customer phone number on this appointment.',
    emailUnavailableReason: customerEmail ? null : 'No customer email on this appointment.',
  });

  const drafts: MessageDraft[] = [
    customer('customer_booked', 'Customer: appointment booked', 'booked'),
    customer('customer_rescheduled', 'Customer: appointment rescheduled', 'rescheduled'),
  ];

  const techWa = toWhatsAppNumber(technician?.phone);
  drafts.push({
    template: 'technician_assigned',
    label: 'Technician: new job assigned',
    recipientType: 'technician',
    recipientName: technician?.name ?? null,
    phone: technician?.phone ?? null,
    whatsappNumber: techWa,
    email: technician?.email || null,
    subject: `New service job ${appointment.appointmentReference} on ${appointment.appointmentDate}`,
    body: technician ? technicianBody(appointment, technician) : '',
    emailBody: technician ? technicianBody(appointment, technician) : '',
    note: null,
    whatsappUnavailableReason: !technician
      ? 'Assign a technician first.'
      : techWa
        ? null
        : 'The technician has no valid phone number.',
    emailUnavailableReason: !technician
      ? 'Assign a technician first.'
      : technician.email
        ? null
        : 'The technician has no email address.',
  });
  return drafts;
}

export function messageLink(
  channel: MessageChannel,
  draft: MessageDraft,
): { url: string; recipient: string } | null {
  if (channel === 'whatsapp') {
    if (!draft.whatsappNumber) return null;
    return {
      url: `https://wa.me/${draft.whatsappNumber}?text=${encodeURIComponent(draft.body)}`,
      recipient: `+${draft.whatsappNumber}`,
    };
  }
  if (!draft.email) return null;
  return {
    url: `mailto:${draft.email}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.emailBody)}`,
    recipient: draft.email,
  };
}

// Only open appointments get message actions.
export function canSendMessages(status: string): boolean {
  return status === 'Scheduled' || status === 'In Progress';
}
