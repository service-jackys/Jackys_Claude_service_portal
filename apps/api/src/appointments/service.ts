import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { z } from 'zod';
import { buildAppointmentsWorkbook } from './export.js';
import { createAppointmentIcs } from './ics.js';
import { buildMessageDrafts, canSendMessages, isOutWarranty, messageLink } from './messages.js';
import { createPricingConfigService } from '../pricing-config/service.js';
import {
  appointmentAssignmentSchema,
  appointmentMessageCreateSchema,
  appointmentCreateSchema,
  appointmentVisitCreateSchema,
  appointmentVisitDraftSchema,
  appointmentListQuerySchema,
  appointmentScheduleUpdateSchema,
  appointmentStatusSchema,
  appointmentStatusUpdateSchema,
  appointmentTransitions,
  type AppointmentStatus,
} from '../../../../packages/contracts/src/index.js';
import {
  findActiveAppointmentForComplaint,
  findAppointmentById,
  insertAppointment,
  insertAppointmentHistory,
  lookupCustomerAppointments,
  insertVisitGroup,
  listAppointmentHistory,
  insertAppointmentMessage,
  appointmentWasRescheduled,
  listAppointmentMessages,
  listAppointments,
  updateAppointmentAssignment,
  updateAppointmentSchedule,
  updateAppointmentStatus,
} from '../../../../packages/db/src/appointments.js';
import { findB2bBranchByName } from '../../../../packages/db/src/b2b-branches.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  findComplaintById,
  insertComplaintHistory,
  updateComplaintStatus,
} from '../../../../packages/db/src/complaints.js';
import { isPastBookingDate, PAST_DATE_MESSAGE } from './booking-date.js';
import { allocateAppointmentReference } from '../../../../packages/db/src/references.js';
import {
  countTechnicianAppointmentsOnDate,
  findTechnicianById,
} from '../../../../packages/db/src/technicians.js';
import {
  deleteVisitDraft,
  findVisitDraft,
  insertVisitDraft,
  listVisitDrafts,
  updateVisitDraft,
} from '../../../../packages/db/src/visit-drafts.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';

export class AppointmentServiceError extends Error {
  constructor(
    public readonly code:
      | 'not-found'
      | 'invalid-transition'
      | 'technician-unavailable'
      | 'technician-conflict'
      | 'technician-daily-cap-reached'
      | 'active-appointment-conflict'
      | 'complaint-not-schedulable'
      | 'terminal-appointment'
      | 'message-unavailable'
      | 'past-date',
    message: string,
  ) {
    super(message);
  }
}

function assertBookingDate(date: string, allowPast: boolean): void {
  if (!allowPast && isPastBookingDate(date))
    throw new AppointmentServiceError('past-date', PAST_DATE_MESSAGE);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

// A unique violation on the appointment_reference column is a reference
// *numbering* collision (two allocations landing on the same formatted
// reference -- see migration 016 / modification.md #22), not a scheduling
// conflict. Only treat the insert failure as "already has an active
// appointment" when we can positively tell it came from that constraint;
// otherwise surface the real underlying error so a numbering bug can never
// be mistaken for a business rule again.
function isAppointmentReferenceViolation(error: unknown): boolean {
  return (
    isUniqueViolation(error) &&
    typeof error === 'object' &&
    error !== null &&
    'constraint' in error &&
    typeof (error as { constraint?: unknown }).constraint === 'string' &&
    (error as { constraint: string }).constraint.includes('appointment_reference')
  );
}

function complaintStatusForAppointment(
  status: AppointmentStatus,
): 'Scheduled' | 'Ready for Scheduling' | 'Closed' {
  if (status === 'Cancelled') return 'Ready for Scheduling';
  if (status === 'Completed') return 'Closed';
  return 'Scheduled';
}

export function createAppointmentService(pool: Pool) {
  const pricing = createPricingConfigService(pool);

  // The Rate card's "OOW inspection" line (VAT inclusive), quoted in the Out Warranty
  // note of the customer messages. Null when the line is missing.
  async function oowInspectionFee(): Promise<number | null> {
    const rateCard = await pricing.get('rate_card');
    const sections = (rateCard.payload ?? []) as {
      activities?: { name: string; rate: number }[];
    }[];
    for (const section of sections) {
      for (const activity of section.activities ?? []) {
        const name = String(activity.name).toLowerCase();
        if (name.includes('oow') && name.includes('inspection')) {
          const rate = Number(activity.rate);
          return Number.isFinite(rate) && rate > 0 ? rate : null;
        }
      }
    }
    return null;
  }

  async function create(
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
    allowPast = false,
  ) {
    const data = appointmentCreateSchema.parse(input);
    assertBookingDate(data.appointmentDate, allowPast);
    return withTransaction(pool, (client) =>
      createWithClient(client, data, profileId, requestId, null),
    );
  }

  // One customer visit with several items: every item is its own appointment
  // (own number, own job card later) and they share a visit group. All or
  // nothing: one full technician or invalid item rolls the whole visit back.
  async function createVisit(
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
    allowPast = false,
  ) {
    const visit = appointmentVisitCreateSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const visitGroupId = await insertVisitGroup(client, profileId);
      const created = [];
      for (const [index, item] of visit.items.entries()) {
        const { items: _items, ...shared } = visit;
        const data = appointmentCreateSchema.parse({
          ...shared,
          ...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)),
        });
        try {
          assertBookingDate(data.appointmentDate, allowPast);
          created.push(await createWithClient(client, data, profileId, requestId, visitGroupId));
        } catch (error) {
          if (error instanceof AppointmentServiceError) {
            throw new AppointmentServiceError(
              error.code,
              `Item ${index + 1} of ${visit.items.length}: ${error.message}`,
            );
          }
          throw error;
        }
      }
      // Re-read so every item carries its final "Visit n of N" position.
      const items = [];
      for (const appointment of created) {
        const fresh = await findAppointmentById(client, appointment.id);
        if (fresh) items.push(fresh);
      }
      return { visitGroupId, items };
    });
  }

  async function saveVisitDraft(input: unknown, profileId: string, id?: string) {
    const data = appointmentVisitDraftSchema.parse(input);
    return withTransaction(pool, async (client) => {
      if (id) {
        if (!(await findVisitDraft(client, id, true)))
          throw new AppointmentServiceError('not-found', 'The draft was not found.');
        await updateVisitDraft(client, id, data, data.customerName, data.items.length);
        return (await findVisitDraft(client, id))!;
      }
      const newId = await insertVisitDraft(
        client,
        data,
        data.customerName,
        data.items.length,
        profileId,
      );
      return (await findVisitDraft(client, newId))!;
    });
  }

  async function customerLookup(input: { phone?: unknown; name?: unknown }) {
    const client = await pool.connect();
    try {
      return await lookupCustomerAppointments(client, {
        phone: typeof input.phone === 'string' ? input.phone.slice(0, 40) : undefined,
        name: typeof input.name === 'string' ? input.name.slice(0, 80) : undefined,
      });
    } finally {
      client.release();
    }
  }

  async function listDrafts() {
    const client = await pool.connect();
    try {
      return await listVisitDrafts(client);
    } finally {
      client.release();
    }
  }

  async function removeDraft(id: string) {
    const client = await pool.connect();
    try {
      if (!(await deleteVisitDraft(client, id)))
        throw new AppointmentServiceError('not-found', 'The draft was not found.');
    } finally {
      client.release();
    }
  }

  async function createWithClient(
    client: PoolClient,
    data: z.infer<typeof appointmentCreateSchema>,
    profileId: string,
    requestId: string,
    visitGroupId: string | null,
  ) {
    {
      let complaint = null;
      if (data.complaintId) {
        complaint = await findComplaintById(client, data.complaintId, true);
        if (!complaint)
          throw new AppointmentServiceError('not-found', 'The complaint was not found.');
        if (await findActiveAppointmentForComplaint(client, data.complaintId)) {
          throw new AppointmentServiceError(
            'active-appointment-conflict',
            'The complaint already has an active appointment.',
          );
        }
        if (complaint.status !== 'Ready for Scheduling') {
          throw new AppointmentServiceError(
            'complaint-not-schedulable',
            `A complaint in ${complaint.status} cannot receive an appointment.`,
          );
        }
      }

      if (data.technicianId) {
        const technician = await findTechnicianById(client, data.technicianId, true);
        if (!technician)
          throw new AppointmentServiceError('not-found', 'The technician was not found.');
        if (!technician.active)
          throw new AppointmentServiceError(
            'technician-unavailable',
            'The technician is inactive.',
          );
        const dailyCount = await countTechnicianAppointmentsOnDate(
          client,
          data.technicianId,
          data.appointmentDate,
        );
        if (dailyCount >= technician.maxAppointmentsPerDay) {
          throw new AppointmentServiceError(
            'technician-daily-cap-reached',
            `Assignment limit for the day reached: ${technician.name} already has ${dailyCount} of ${technician.maxAppointmentsPerDay} appointments on ${data.appointmentDate}.`,
          );
        }
      }

      let input: Record<string, unknown> = data;
      if (complaint) {
        input = {
          ...data,
          customerId: complaint.customerId,
          branchId: complaint.branchId,
          customerType: complaint.customerType,
          customerName: complaint.customerName,
          contactNumber: data.contactNumber ?? complaint.contactNumber,
          customerEmail: complaint.customerEmail,
          address: complaint.address,
          region: complaint.region,
          brand: complaint.brand,
          model: complaint.model,
          itemCode: complaint.serialOrItemCode,
          faultDescription: complaint.description,
          jobWarranty: complaint.warrantyClassification,
          // These five are NOT in appointmentCreateSchema's "standaloneFields"
          // block list, so staff scheduling from a complaint may legitimately
          // send their own value for one of these alongside a complaintId
          // (e.g. a Sales Order No. that only became known at scheduling
          // time, or a site contact that changed). Default to the complaint's
          // captured value, but let the staff's own form input win when they
          // provided one — same "always editable, never gated" rule the live
          // Scheduler uses. See docs/PARITY_REVIEW_2026-09-28.md, gap #1.
          salesOrderNumber: data.salesOrderNumber ?? complaint.salesOrderNumber,
          b2bBranchSchool: data.b2bBranchSchool ?? complaint.b2bBranchSchool,
          schoolContactPerson: data.schoolContactPerson ?? complaint.schoolContactPerson,
          schoolContactNumber: data.schoolContactNumber ?? complaint.schoolContactNumber,
          customerNumber: data.customerNumber ?? complaint.customerNumber,
        };
      }
      const reference = await allocateAppointmentReference(client, data.appointmentDate);
      let appointment;
      try {
        appointment = await insertAppointment(client, {
          ...input,
          appointmentReference: reference,
          createdBy: profileId,
          visitGroupId,
        });
      } catch (error) {
        if (isAppointmentReferenceViolation(error)) {
          // Extremely unlikely after migration 016, but if it ever
          // recurs (e.g. concurrent allocations), this is a data problem
          // with the reference counter, not a scheduling conflict -- don't
          // relabel it as one.
          throw new Error(
            'Could not allocate a unique appointment reference. Please try again; if this keeps happening, the reference counter needs attention.',
          );
        }
        throw error;
      }
      await insertAppointmentHistory(
        client,
        appointment.id,
        null,
        'Scheduled',
        profileId,
        'Created',
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'appointment.created',
        targetType: 'appointment',
        targetId: appointment.id,
        metadata: {
          appointmentReference: appointment.appointmentReference,
          complaintId: data.complaintId ?? null,
        },
        requestId,
      });
      if (complaint) {
        const updated = await updateComplaintStatus(
          client,
          complaint.id,
          { status: 'Scheduled' },
          profileId,
        );
        if (!updated)
          throw new AppointmentServiceError('not-found', 'The complaint was not found.');
        await insertComplaintHistory(
          client,
          complaint.id,
          complaint.status,
          'Scheduled',
          profileId,
          'Appointment created',
        );
        await insertAuditEvent(client, {
          actorProfileId: profileId,
          action: 'complaint.status_changed',
          targetType: 'complaint',
          targetId: complaint.id,
          metadata: {
            fromStatus: complaint.status,
            toStatus: 'Scheduled',
            appointmentId: appointment.id,
          },
          requestId,
        });
      }
      return appointment;
    }
  }

  async function list(input: unknown) {
    const query = appointmentListQuerySchema.parse(input);
    const client = await pool.connect();
    try {
      return await listAppointments(client, query);
    } finally {
      client.release();
    }
  }

  const EXPORT_LIMIT = 5000;
  const TAT_TEXT = { over72: '72 hours', over120: '5 days', over168: '7 days' } as const;

  /** The appointment list as an Excel file: every appointment matching the list's filters (up to 5,000). */
  async function exportXlsx(input: unknown) {
    const query = appointmentListQuerySchema.parse({
      ...(input as Record<string, unknown>),
      page: '1',
      pageSize: '100',
    });
    const client = await pool.connect();
    try {
      const items: Awaited<ReturnType<typeof listAppointments>>['items'] = [];
      let total = 0;
      for (let page = 1; items.length < EXPORT_LIMIT; page += 1) {
        const result = await listAppointments(client, { ...query, page, pageSize: 100 });
        total = result.total;
        items.push(...result.items);
        if (!result.items.length || items.length >= total) break;
      }
      const filter =
        [
          query.status ? `Status ${query.status}` : null,
          query.from || query.to ? `dates ${query.from ?? '…'} to ${query.to ?? '…'}` : 'all dates',
          query.technicianId ? 'one technician' : null,
          query.tat ? `open over ${TAT_TEXT[query.tat]}` : null,
          query.search ? `search "${query.search}"` : null,
        ]
          .filter(Boolean)
          .join(', ') || 'none';
      const now = new Date();
      const buffer = await buildAppointmentsWorkbook(items, { filter, total, now });
      const day = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
      return { buffer, fileName: `appointments-${day}.xlsx`, rows: items.length };
    } finally {
      client.release();
    }
  }

  async function detail(id: string) {
    const client = await pool.connect();
    try {
      const appointment = await findAppointmentById(client, id);
      if (!appointment)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      const history = await listAppointmentHistory(client, id);
      return { appointment, history };
    } finally {
      client.release();
    }
  }

  async function history(id: string) {
    const client = await pool.connect();
    try {
      if (!(await findAppointmentById(client, id)))
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      return listAppointmentHistory(client, id);
    } finally {
      client.release();
    }
  }

  async function ics(id: string) {
    const client = await pool.connect();
    try {
      const appointment = await findAppointmentById(client, id);
      if (!appointment)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      return createAppointmentIcs(appointment);
    } finally {
      client.release();
    }
  }

  // Advisory only: a B2B request that came through a salesman should name the
  // salesman the B2B branch master lists for that school. A mismatch never
  // blocks the booking (billing runs from the service job card), it just
  // tells staff to double check.
  async function sourceWarnings(appointment: {
    customerType: string;
    complaintSource: string | null;
    salesman: string | null;
    b2bBranchSchool: string | null;
  }): Promise<string[]> {
    if (
      appointment.complaintSource !== 'Salesman' ||
      !appointment.salesman ||
      !appointment.b2bBranchSchool ||
      appointment.customerType === 'B2C'
    ) {
      return [];
    }
    const client = await pool.connect();
    try {
      const branch = await findB2bBranchByName(client, appointment.b2bBranchSchool);
      if (!branch?.salesman) return [];
      if (branch.salesman.trim().toLowerCase() === appointment.salesman.trim().toLowerCase()) {
        return [];
      }
      return [
        `The B2B branch master lists ${branch.salesman} as the salesman for ${branch.branchName}, but this request came through ${appointment.salesman}. The request was saved; please check the source.`,
      ];
    } finally {
      client.release();
    }
  }

  async function messageContext(client: PoolClient, id: string) {
    const appointment = await findAppointmentById(client, id);
    if (!appointment)
      throw new AppointmentServiceError('not-found', 'The appointment was not found.');
    const technician = appointment.technicianId
      ? await findTechnicianById(client, appointment.technicianId)
      : null;
    const rescheduled = await appointmentWasRescheduled(client, id);
    const inspectionFee = isOutWarranty(appointment.jobWarranty) ? await oowInspectionFee() : null;
    const drafts = buildMessageDrafts(
      appointment,
      technician
        ? { name: technician.name, phone: technician.phone, email: technician.email }
        : null,
      { inspectionFee },
    ).filter((draft) => rescheduled || draft.template !== 'customer_rescheduled');
    return { appointment, drafts };
  }

  // Drafts + history for the Send message panel. Closed appointments get no
  // drafts (the screen shows no actions for them); history stays readable.
  async function messages(id: string) {
    const client = await pool.connect();
    try {
      const { appointment, drafts } = await messageContext(client, id);
      return {
        canSend: canSendMessages(appointment.status),
        drafts: canSendMessages(appointment.status) ? drafts : [],
        history: await listAppointmentMessages(client, id),
      };
    } finally {
      client.release();
    }
  }

  // Records that a message was prepared and opened, and returns the link to open.
  async function prepareMessage(
    id: string,
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = appointmentMessageCreateSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const { appointment, drafts } = await messageContext(client, id);
      if (!canSendMessages(appointment.status)) {
        throw new AppointmentServiceError(
          'terminal-appointment',
          `A ${appointment.status} appointment cannot be messaged.`,
        );
      }
      const draft = drafts.find((item) => item.template === data.template);
      const link = draft ? messageLink(data.channel, draft) : null;
      if (!draft || !link) {
        throw new AppointmentServiceError(
          'message-unavailable',
          (data.channel === 'whatsapp'
            ? draft?.whatsappUnavailableReason
            : draft?.emailUnavailableReason) ?? 'This message cannot be prepared.',
        );
      }
      const message = await insertAppointmentMessage(client, {
        appointmentId: id,
        template: draft.template,
        channel: data.channel,
        recipientType: draft.recipientType,
        recipient: link.recipient,
        subject: data.channel === 'email' ? draft.subject : null,
        body: data.channel === 'email' ? draft.emailBody : draft.body,
        sentBy: profileId,
      });
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'appointment.message_prepared',
        targetType: 'appointment',
        targetId: id,
        metadata: {
          appointmentReference: appointment.appointmentReference,
          template: draft.template,
          channel: data.channel,
          recipientType: draft.recipientType,
        },
        requestId,
      });
      return { message, url: link.url };
    });
  }

  async function assign(
    id: string,
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = appointmentAssignmentSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const current = await findAppointmentById(client, id, true);
      if (!current)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      if (data.technicianId) {
        const technician = await findTechnicianById(client, data.technicianId, true);
        if (!technician)
          throw new AppointmentServiceError('not-found', 'The technician was not found.');
        if (!technician.active)
          throw new AppointmentServiceError(
            'technician-unavailable',
            'The technician is inactive.',
          );
        const dailyCount = await countTechnicianAppointmentsOnDate(
          client,
          data.technicianId,
          current.appointmentDate,
          id,
        );
        if (dailyCount >= technician.maxAppointmentsPerDay) {
          throw new AppointmentServiceError(
            'technician-daily-cap-reached',
            `Assignment limit for the day reached: ${technician.name} already has ${dailyCount} of ${technician.maxAppointmentsPerDay} appointments on ${current.appointmentDate}.`,
          );
        }
      }
      const appointment = await updateAppointmentAssignment(
        client,
        id,
        data.technicianId,
        profileId,
      );
      if (!appointment)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'appointment.assignment_changed',
        targetType: 'appointment',
        targetId: id,
        metadata: { technicianId: data.technicianId },
        requestId,
      });
      return appointment;
    });
  }

  async function reschedule(
    id: string,
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
    allowPast = false,
  ) {
    const data = appointmentScheduleUpdateSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const current = await findAppointmentById(client, id, true);
      if (!current)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      if (current.status === 'Completed' || current.status === 'Cancelled') {
        throw new AppointmentServiceError(
          'terminal-appointment',
          `A ${current.status.toLowerCase()} appointment cannot be rescheduled.`,
        );
      }
      // Keeping the date a visit already has is not booking a past one.
      if (data.appointmentDate !== current.appointmentDate)
        assertBookingDate(data.appointmentDate, allowPast);
      if (current.technicianId) {
        const technician = await findTechnicianById(client, current.technicianId, true);
        if (!technician)
          throw new AppointmentServiceError('not-found', 'The technician was not found.');
        if (!technician.active) {
          throw new AppointmentServiceError(
            'technician-unavailable',
            'The assigned technician is inactive.',
          );
        }
        const dailyCount = await countTechnicianAppointmentsOnDate(
          client,
          current.technicianId,
          data.appointmentDate,
          id,
        );
        if (dailyCount >= technician.maxAppointmentsPerDay) {
          throw new AppointmentServiceError(
            'technician-daily-cap-reached',
            `Assignment limit for the day reached: ${technician.name} already has ${dailyCount} of ${technician.maxAppointmentsPerDay} appointments on ${data.appointmentDate}.`,
          );
        }
      }
      const appointment = await updateAppointmentSchedule(
        client,
        id,
        data.appointmentDate,
        profileId,
      );
      if (!appointment)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'appointment.schedule_changed',
        targetType: 'appointment',
        targetId: id,
        metadata: {
          fromDate: current.appointmentDate,
          toDate: data.appointmentDate,
          technicianId: current.technicianId,
        },
        requestId,
      });
      return appointment;
    });
  }

  async function changeStatus(
    id: string,
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = appointmentStatusUpdateSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const current = await findAppointmentById(client, id, true);
      if (!current)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      if (!appointmentTransitions[current.status].includes(data.status)) {
        throw new AppointmentServiceError(
          'invalid-transition',
          `An appointment in ${current.status} cannot transition to ${data.status}.`,
        );
      }
      const appointmentResult = await updateAppointmentStatus(client, id, data, profileId);
      if (!appointmentResult)
        throw new AppointmentServiceError('not-found', 'The appointment was not found.');
      await insertAppointmentHistory(
        client,
        id,
        appointmentResult.previousStatus,
        data.status,
        profileId,
        data.reason,
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'appointment.status_changed',
        targetType: 'appointment',
        targetId: id,
        metadata: { fromStatus: appointmentResult.previousStatus, toStatus: data.status },
        requestId,
      });
      if (current.complaintId && (data.status === 'Cancelled' || data.status === 'Completed')) {
        const complaint = await findComplaintById(client, current.complaintId, true);
        if (complaint) {
          const complaintStatus = complaintStatusForAppointment(data.status);
          const updated = await updateComplaintStatus(
            client,
            complaint.id,
            { status: complaintStatus },
            profileId,
          );
          if (updated) {
            await insertComplaintHistory(
              client,
              complaint.id,
              updated.previousStatus,
              complaintStatus,
              profileId,
              `Appointment ${data.status.toLowerCase()}`,
            );
            await insertAuditEvent(client, {
              actorProfileId: profileId,
              action: 'complaint.status_changed',
              targetType: 'complaint',
              targetId: complaint.id,
              metadata: {
                fromStatus: updated.previousStatus,
                toStatus: complaintStatus,
                appointmentId: id,
              },
              requestId,
            });
          }
        }
      }
      return appointmentResult.appointment;
    });
  }

  return {
    create,
    createVisit,
    saveVisitDraft,
    customerLookup,
    listDrafts,
    removeDraft,
    list,
    exportXlsx,
    detail,
    history,
    ics,
    messages,
    prepareMessage,
    sourceWarnings,
    assign,
    reschedule,
    changeStatus,
  };
}

export type AppointmentService = ReturnType<typeof createAppointmentService>;
