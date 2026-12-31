import { z } from 'zod';

// Matches the live system's three customer types exactly (see
// docs/PARITY_REVIEW_2026-09-28.md, gap #3). 'B2B-SalesChannel' is a real,
// reporting-relevant tier in the live Revenue Dashboard (different margin/
// commission treatment from a direct B2B job) — it is not the same as B2B
// and must not be collapsed into it.
export const customerTypes = ['B2C', 'B2B', 'B2B-SalesChannel'] as const;
export const complaintStatuses = [
  'New',
  'Under Review',
  'Pending Information',
  'Ready for Scheduling',
  'Scheduled',
  'Closed',
  'Cancelled',
] as const;

export const complaintStatusSchema = z.enum(complaintStatuses);
export const customerTypeSchema = z.enum(customerTypes);

const optionalText = (maximum: number) => z.string().trim().min(1).max(maximum).optional();

// The 8 emirates the live public complaint form offers as a fixed dropdown
// (see docs/PARITY_REVIEW_2026-09-28.md, gap #4). Exported so the web UI can
// build its <select> from one source of truth instead of a hardcoded list.
// Not enforced server-side as a strict enum — the live backend never
// validates region against this list either, only its own front-end select
// constrains it; keeping this field as free text here avoids breaking any
// other flow (branch admin form, standalone staff-created appointments) that
// may send a region this list doesn't cover.
export const uaeRegions = [
  'Dubai',
  'Sharjah',
  'Ajman',
  'Ras Al Khaimah',
  'Fujairah',
  'Umm Al Quwain',
  'Abu Dhabi',
  'Al Ain',
] as const;

export const publicComplaintSchema = z
  .object({
    customerType: customerTypeSchema,
    customerName: z.string().trim().min(1).max(200),
    // Required by default (B2C and B2B-SalesChannel); optional only for a
    // B2B corporate account, which rarely has one relevant mobile number to
    // collect on a public form -- enforced conditionally below, see
    // modification.md #1.
    contactNumber: optionalText(50),
    customerEmail: z.string().trim().email().max(320).optional(),
    address: optionalText(500),
    region: optionalText(120),
    brand: optionalText(120),
    model: optionalText(120),
    serialOrItemCode: optionalText(120),
    description: z.string().trim().min(1).max(10000),
    // B2B/school workflow fields — see docs/PARITY_REVIEW_2026-09-28.md, gap #1.
    // Plain optional text, exactly like the live ComplaintRegistration_26.html
    // public form: never gated, no picker required, blank for a B2C submission.
    // Plain free text (see modification.md #2 -- the public form never
    // offers the master list itself, to avoid exposing the whole B2B
    // customer roster publicly). Staff match it to the b2b_branches master
    // list afterwards via PATCH /api/complaints/{id}/b2b-branch.
    b2bBranchSchool: optionalText(500),
    schoolContactPerson: optionalText(500),
    schoolContactNumber: optionalText(100),
    customerNumber: optionalText(100),
    salesOrderNumber: optionalText(100),
    // Staff set the warranty status when they register the request (the
    // public form never sends it; the public route drops it).
    warrantyClassification: z.enum(['In Warranty', 'Out Warranty']).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Required by default (including a B2C submission); only a B2B
    // corporate account skips it, since the site contact person/number
    // already cover that case and a corporate account rarely has one
    // relevant mobile number to collect here. See modification.md #1.
    if (value.customerType !== 'B2B' && !value.contactNumber) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contactNumber'],
        message: 'Contact number is required for this customer type.',
      });
    }
  });

export type PublicComplaintInput = z.infer<typeof publicComplaintSchema>;

const queryNumber = (defaultValue: number, minimum: number, maximum: number) =>
  z.preprocess(
    (value) => (value === undefined || value === '' ? defaultValue : Number(value)),
    z.number().int().min(minimum).max(maximum),
  );

export const complaintListQuerySchema = z
  .object({
    status: complaintStatusSchema.optional(),
    region: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

export type ComplaintListQuery = z.infer<typeof complaintListQuerySchema>;

export const complaintWarrantyClassifications = ['In Warranty', 'Out Warranty'] as const;

// Either field may be sent on its own; an empty warrantyClassification clears it.
export const complaintNotesSchema = z
  .object({
    notes: z.string().trim().min(1).max(10000).optional(),
    warrantyClassification: z.enum(['', ...complaintWarrantyClassifications]).optional(),
  })
  .strict()
  .refine((value) => value.notes !== undefined || value.warrantyClassification !== undefined, {
    message: 'Send notes, a warranty classification, or both.',
  });

export type ComplaintNotesInput = z.infer<typeof complaintNotesSchema>;

export const complaintStatusUpdateSchema = z
  .object({
    status: complaintStatusSchema,
    reason: z.string().trim().max(1000).optional(),
  })
  .strict();

export type ComplaintStatusUpdateInput = z.infer<typeof complaintStatusUpdateSchema>;

// Staff-only linking of a complaint's free-text "B2B Branch / School" to the
// authenticated master list (see modification.md #2) -- the public form
// never sees or picks from that list, only staff do, after the complaint is
// registered. custCode: null unlinks (keeps the customer's original typed
// text, just clears the link).
export const b2bBranchLinkSchema = z
  .object({
    custCode: z.string().trim().regex(/^\d+$/).max(40).nullable(),
  })
  .strict();

export type B2bBranchLinkInput = z.infer<typeof b2bBranchLinkSchema>;

export type ComplaintStatus = (typeof complaintStatuses)[number];
export type CustomerType = (typeof customerTypes)[number];

export const appointmentStatuses = ['Scheduled', 'In Progress', 'Completed', 'Cancelled'] as const;
export const appointmentStatusSchema = z.enum(appointmentStatuses);
export type AppointmentStatus = (typeof appointmentStatuses)[number];

export const serviceJobCardStatuses = ['Open', 'In Progress', 'Completed', 'Cancelled'] as const;
export const serviceJobCardStatusSchema = z.enum(serviceJobCardStatuses);
export type ServiceJobCardStatus = (typeof serviceJobCardStatuses)[number];

export const serviceJobCardStatusTransitions: Record<
  ServiceJobCardStatus,
  readonly ServiceJobCardStatus[]
> = {
  Open: ['In Progress', 'Cancelled'],
  'In Progress': ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
};

export const serviceJobCardStatusUpdateSchema = z
  .object({
    status: serviceJobCardStatusSchema,
    reason: z.string().trim().max(1000).optional(),
  })
  .strict();
export type ServiceJobCardStatusUpdateInput = z.infer<typeof serviceJobCardStatusUpdateSchema>;

// Matches the live system's JOB_FINAL_STATUS_OPTIONS exactly (docs/code.gs).
export const customerWriteSchema = z
  .object({
    customerType: customerTypeSchema,
    name: z.string().trim().min(1).max(200),
    contactNumber: z.string().trim().min(1).max(50),
    email: z.string().trim().email().max(320).optional(),
    address: optionalText(500),
    region: optionalText(120),
  })
  .strict();

export const branchWriteSchema = z
  .object({
    customerId: z.string().regex(/^\d+$/).optional(),
    name: z.string().trim().min(1).max(200),
    contactPerson: optionalText(120),
    contactNumber: z.string().trim().min(1).max(50).optional(),
    address: optionalText(500),
    region: optionalText(120),
    customerNumber: optionalText(120),
  })
  .strict();

export const technicianWriteSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    region: optionalText(120),
    phone: optionalText(50),
    email: z.string().trim().email().max(320).optional(),
    active: z.boolean().optional(),
    // Max appointments this technician can be assigned on a single calendar
    // day; admin-changeable (see modification.md #8). Defaults to 10 at the
    // database level when omitted on create.
    maxAppointmentsPerDay: z.number().int().min(1).max(999).optional(),
  })
  .strict();

// Salesmen and Sales Channels: small admin-managed master lists (see
// modification.md #8). Sales Channel write is deliberately restricted to
// the admin role only at the permission-grant level (super-admin option).
export const billingRuleWriteSchema = z
  .object({
    salesman: z.string().trim().min(1).max(200).nullish(),
    branchKeyword: z.string().trim().min(1).max(200).nullish(),
    brand: z.string().trim().min(1).max(200).nullish(),
    brandMatch: z.enum(['is', 'is_not']).optional(),
    billToChannel: z.string().trim().min(1).max(200),
    active: z.boolean().optional(),
    notes: z.string().trim().max(500).nullish(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.salesman) || Boolean(value.branchKeyword) || Boolean(value.brand),
    { message: 'Enter a salesman, a branch keyword, a brand, or a mix of them.' },
  );
export type BillingRuleWriteInput = z.infer<typeof billingRuleWriteSchema>;

export const salesmanWriteSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    active: z.boolean().optional(),
    salesChannel: z.string().trim().min(1).max(200).optional(),
  })
  .strict();
export type SalesmanWriteInput = z.infer<typeof salesmanWriteSchema>;

export const salesChannelWriteSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    active: z.boolean().optional(),
    // The channel's name in the master workbook (JDI -> HAA, JER-C/INS -> INS).
    // Omitted = leave as is; an empty string clears it.
    reportingName: z.string().trim().max(50).optional(),
  })
  .strict();
export type SalesChannelWriteInput = z.infer<typeof salesChannelWriteSchema>;

// Delivery & installation category mapping: item group -> installable -> pricing
// category. A group that is installable needs a pricing category.
export const categoryMappingWriteSchema = z
  .object({
    groupName: z.string().trim().min(1).max(200),
    installable: z.boolean(),
    pricingCategory: z.string().trim().min(1).max(200).nullish(),
    active: z.boolean().optional(),
    notes: z.string().trim().max(500).nullish(),
  })
  .strict()
  .refine((value) => !value.installable || Boolean(value.pricingCategory), {
    message: 'Choose the pricing category for an installable group.',
    path: ['pricingCategory'],
  });
export type CategoryMappingWriteInput = z.infer<typeof categoryMappingWriteSchema>;

export const masterDataListQuerySchema = z
  .object({
    active: z.enum(['true', 'false']).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    // Master data lists (salesmen, sales channels) have no pagination UI --
    // the frontend fetches the whole list in one request (pageSize=200), so
    // the cap here has to be at least that high or every such fetch fails
    // Zod validation with a generic "request body is invalid" error.
    pageSize: queryNumber(25, 1, 500),
  })
  .strict();

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use HH:mm format.');
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, 'Date must be a real calendar date.');

// A separate concept from serviceJobCardStatuses above: this is the outcome/
// diagnostic field a CCE sets as work progresses, not the workflow-lock state.
//
// A job card carries two statuses (modifications #125 and #127):
//   Job status   (jobFinalStatus) -- the stage the work is in, or how it ended: BER,
//                                    Rejected or Cancelled.
//   Final status (finalStatus)    -- Delivered once the unit is back with the customer;
//                                    empty while the job is open.
// Keeping them apart means a BER job is still a BER job after it is delivered.
export const jobFinalStatuses = [
  'Customer approval pending',
  'WIP',
  'Spare pending',
  'BER',
  'Rejected',
  'Cancelled',
  'Repair Completed',
] as const;
export const finalStatuses = ['Delivered'] as const;
export type FinalStatus = (typeof finalStatuses)[number];
export const finalStatusSchema = z.enum(finalStatuses);

// Why a BER, Rejected or Cancelled job is being delivered back.
export const finalStatusReasons = [
  'Parts fitted, written off',
  'Parts returned to stock',
  'Diagnosis charge only',
  'Customer declined the quote',
  'No charge',
  'Duplicate job card',
  'Entered by mistake',
  'Customer cancelled the job',
  'Other',
] as const;
export type FinalStatusReason = (typeof finalStatusReasons)[number];

// Job statuses that end the work without a repair. The unit is handed back and a
// reason is recorded when the job is delivered.
export const jobOutcomeStatuses = ['BER', 'Rejected', 'Cancelled'] as const;

// The flat charge an out-of-warranty B2B job bills when it ends as BER or Rejected,
// used only if the rate card has no "OOW Inspection" line.
export const BER_HANDLING_CHARGE = 60;

/** A BER, Rejected or Cancelled job needs a reason when it is delivered. */
export function finalStatusNeedsReason(input: {
  jobStatus: string;
  finalStatus: string | null | undefined;
}): boolean {
  return (
    Boolean(input.finalStatus) &&
    (jobOutcomeStatuses as readonly string[]).includes(input.jobStatus)
  );
}

export const closureApprovalStatuses = ['Pending', 'Approved', 'Declined'] as const;
export type ClosureApprovalStatus = (typeof closureApprovalStatuses)[number];

// How an approval was given: the customer's own link, or recorded by staff
// when the customer approved by another channel.
export const approvalMethods = [
  'Customer link',
  'Phone',
  'Email',
  'WhatsApp',
  'In person',
  'Other',
] as const;
export const manualApprovalMethods = ['Phone', 'Email', 'WhatsApp', 'In person', 'Other'] as const;
export type ApprovalMethod = (typeof approvalMethods)[number];

export const warrantyStatuses = ['In Warranty', 'Out Warranty'] as const;
export const paymentByOptions = ['Sales channel', 'Customer'] as const;
export const paymentModes = ['Cash', 'Online', 'Bank transfer', 'Card'] as const;
export const billingJobTypes = ['CSIJW', 'CSIJO'] as const;

export const jobFinalStatusSchema = z.enum(jobFinalStatuses);
export type JobFinalStatus = (typeof jobFinalStatuses)[number];

// Delivered and Cancelled lock the card: after that only an administrator can edit it.
export const finalStatusesLocked: readonly FinalStatus[] = ['Delivered'];
// Job statuses a job must be in before it can be marked Delivered: the repair is done, or
// the job ended as BER, Rejected or Cancelled and the unit goes back to the customer.
export const jobFinalStatusesReadyToDeliver: readonly JobFinalStatus[] = [
  'Repair Completed',
  'BER',
  'Rejected',
  'Cancelled',
];
// Jobs that sit ready to hand back without a final status for this many days show on
// the dashboard as awaiting a final status.
export const AWAITING_FINAL_STATUS_DAYS = 3;

// The internal workflow status (used by the dashboard and TAT) follows the
// job status and final status; nobody sets it by hand any more.
export function serviceJobCardStatusForFinal(
  job: JobFinalStatus,
  final: FinalStatus | null,
  current: ServiceJobCardStatus,
): ServiceJobCardStatus {
  if (job === 'Cancelled') return 'Cancelled';
  if (final === 'Delivered') return 'Completed';
  if (job === 'Customer approval pending' || job === 'WIP' || job === 'Spare pending') {
    return current === 'Open' ? 'Open' : 'In Progress';
  }
  return 'Completed';
}

export const jobCardPartSchema = z
  .object({
    partNo: z.string().trim().max(120).optional().default(''),
    description: z.string().trim().max(300).optional().default(''),
    qty: z.number().min(0).max(100000).optional().default(0),
    unitPrice: z.number().min(0).max(10000000).optional().default(0),
  })
  .strict();
export type JobCardPart = z.infer<typeof jobCardPartSchema>;

// The content fields a job card carries, matching the live system's
// HEADERS_BY_TYPE['service-job-card'] (docs/code.gs). Shared between create
// (where these values start out pulled from the source appointment, then are
// whatever the CCE edited before saving) and update (editing an existing,
// non-terminal job card as work progresses) -- both accept the same shape,
// all optional, because a create call only needs to override what the
// pre-fill got wrong and an update call only needs to change what's new.
const jobCardContentFields = {
  jobCardDate: dateSchema.optional(),
  customerName: optionalText(200),
  customerContact: optionalText(50),
  customerAddress: optionalText(500),
  itemDescription: optionalText(300),
  modelNo: optionalText(120),
  warrantyStatus: optionalText(50),
  complaint: optionalText(10000),
  serviceRendered: optionalText(10000),
  // Free-form datetime strings (matches the live <input type="datetime-local">
  // field) rather than a strict ISO schema -- time_consumed_hours is derived
  // server-side from these two when both are present and parseable.
  periodFrom: optionalText(40),
  periodTo: optionalText(40),
  parts: z.array(jobCardPartSchema).max(50).optional(),
  serviceCharge: z.number().min(0).max(10000000).optional(),
  amountChargeable: z.number().min(0).max(10000000).optional(),
  invoiceNo: optionalText(120),
  deliveryDate: dateSchema.optional(),
  technicianName: optionalText(120),
  brand: optionalText(120),
  // A final-status name sent here (Delivered, Rejected, Cancelled) is accepted as the
  // older single-status form and treated as finalStatus; the stored job status is unchanged.
  jobFinalStatus: z.union([jobFinalStatusSchema, finalStatusSchema]).optional(),
  // Final status: how the job was closed. null (admin only) reopens a closed job.
  finalStatus: finalStatusSchema.nullable().optional(),
  finalStatusReason: z.enum(finalStatusReasons).nullable().optional(),
  // Stock-master item fields (modification.md #59) -- filled by the item
  // lookup, always editable. itemInMaster is false when the item was typed in
  // by hand because it is not in the ERP stock master.
  itemCode: optionalText(120),
  mainGroup: optionalText(120),
  // Modification #383: the model's service type picks the automatic service charge (this job only).
  serviceType: z
    .enum(['SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'])
    .nullable()
    .optional(),
  serviceTypeReason: optionalText(300),
  groupName: optionalText(120),
  subGroup: optionalText(120),
  itemInMaster: z.boolean().optional(),
  serialNo: optionalText(120),
  purchaseDate: dateSchema.optional(),
  accessoriesReceived: optionalText(1000),
  conditionNotes: optionalText(2000),
  schoolContactPerson: optionalText(500),
  schoolContactNumber: optionalText(100),
  customerNumber: optionalText(100),
  customerType: z.enum(['B2C', 'B2B']).optional(),
  customerEmail: optionalText(320),
  region: optionalText(80),
  b2bBranchSchool: optionalText(300),
  salesOrderNumber: optionalText(100),
  // Picked from the salesmen / sales_channels master lists on the UI, both
  // stored as plain text -- see modification.md #8.
  salesman: optionalText(200),
  salesChannel: optionalText(200),
  // Warranty and billing (migration 034). The warranty status above is what
  // was registered at the start; the final status is what the technician
  // confirms after inspecting the item and is what billing follows.
  finalWarrantyStatus: z.enum(['In Warranty', 'Out Warranty']).optional(),
  warrantyOverrideReason: optionalText(1000),
  paymentBy: z.enum(['Sales channel', 'Customer']).optional(),
  // Empty string = clear a manual override and go back to the automatic rule.
  billToChannel: z.string().trim().max(200).optional(),
  invoiceDate: dateSchema.optional(),
  paymentMode: z.enum(['Cash', 'Online', 'Bank transfer', 'Card']).optional(),
  paymentReference: optionalText(200),
  // true records that the payment was received (stamped with who and when);
  // false clears a confirmation made in error.
  paymentConfirmed: z.boolean().optional(),
  // Optional free-text reference to a corresponding document in the legacy
  // Google Sheets/Apps Script system, printed alongside this record's own
  // reference (see "Add print views and legacy-reference preservation",
  // Phase 5).
  legacyReference: optionalText(120),
};

export const serviceJobCardCreateSchema = z.object(jobCardContentFields).strict();
export type ServiceJobCardCreateInput = z.infer<typeof serviceJobCardCreateSchema>;

// A walk-in job card has no complaint, appointment or quotation behind it, so
// the counter staff must capture who the customer is, what they brought and
// what is wrong with it.
export const walkInJobCardCreateSchema = z
  .object(jobCardContentFields)
  .strict()
  .superRefine((value, context) => {
    if (!value.customerName) {
      context.addIssue({
        code: 'custom',
        path: ['customerName'],
        message: 'Customer name is required.',
      });
    }
    if (!value.customerType) {
      context.addIssue({
        code: 'custom',
        path: ['customerType'],
        message: 'Select the customer type (B2C or B2B).',
      });
    }
    if (value.customerType === 'B2B') {
      if (!value.customerContact && !value.b2bBranchSchool) {
        context.addIssue({
          code: 'custom',
          path: ['b2bBranchSchool'],
          message: 'Enter the B2B branch / school or a contact number.',
        });
      }
    } else if (!value.customerContact) {
      context.addIssue({
        code: 'custom',
        path: ['customerContact'],
        message: 'Customer contact is required.',
      });
    }
    if (!value.modelNo && !value.itemDescription && !value.itemCode) {
      context.addIssue({
        code: 'custom',
        path: ['modelNo'],
        message: 'Enter the model, item code or item description.',
      });
    }
    if (!value.complaint) {
      context.addIssue({
        code: 'custom',
        path: ['complaint'],
        message: 'Describe the fault the customer reported.',
      });
    }
  });
export type WalkInJobCardCreateInput = z.infer<typeof walkInJobCardCreateSchema>;

// Walk-in visit (modification #317): one customer, several item lines, one job card per unit.
// The customer fields are the same as a single walk-in; each line carries the item and a
// quantity; units[] holds the per-unit serial number / purchase date / invoice / fault.
const walkInUnitSchema = z
  .object({
    serialNo: optionalText(120),
    purchaseDate: dateSchema.optional(),
    invoiceNo: optionalText(120),
    complaint: optionalText(10000),
    // The counter staff confirmed this S/N is a different repair from the open card holding it.
    allowDuplicateSerial: z.boolean().optional(),
  })
  .strict();
const walkInLineSchema = z
  .object({
    itemDescription: optionalText(300),
    modelNo: optionalText(120),
    brand: optionalText(120),
    itemCode: optionalText(120),
    mainGroup: optionalText(120),
    serviceType: z
      .enum(['SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'])
      .nullable()
      .optional(),
    serviceTypeReason: optionalText(300),
    groupName: optionalText(120),
    subGroup: optionalText(120),
    itemInMaster: z.boolean().optional(),
    warrantyStatus: optionalText(50),
    complaint: optionalText(10000),
    accessoriesReceived: optionalText(1000),
    conditionNotes: optionalText(2000),
    quantity: z.number().int().min(1).max(500),
    units: z.array(walkInUnitSchema).max(500).optional(),
  })
  .strict();
export const walkInVisitCreateSchema = z
  .object({
    ...jobCardContentFields,
    // Item and unit fields live in the lines, not at the top level.
    lines: z.array(walkInLineSchema).min(1).max(100),
    // One random key per press of the button: a retry or double press cannot open the cards twice.
    requestKey: z.string().trim().min(8).max(100),
  })
  .strict();
export type WalkInVisitCreateInput = z.infer<typeof walkInVisitCreateSchema>;
export const walkInSerialCheckSchema = z
  .object({ serials: z.array(z.string().trim().max(120)).max(500) })
  .strict();
export const walkInSettingsSchema = z
  .object({ maxUnitsPerVisit: z.number().int().min(1).max(500) })
  .strict();

// The floating "My notes" panel: every field optional, only what changed is sent.
export const userNoteSchema = z
  .object({
    body: z.string().max(20000),
    color: z.enum(['navy', 'slate', 'teal', 'plum', 'sand']),
    width: z.number().int().min(300).max(900),
    height: z.number().int().min(240).max(900),
    tabPosition: z.number().int().min(0).max(100),
    open: z.boolean(),
  })
  .partial()
  .strict();

// approvalMethod / approvalNotes accompany a manual move from "Customer approval
// pending" to WIP: how the customer approved when they did not use the link.
export const serviceJobCardUpdateSchema = z
  .object({
    ...jobCardContentFields,
    approvalMethod: z.enum(manualApprovalMethods).optional(),
    approvalNotes: optionalText(2000),
    stickerAttached: z.boolean().optional(),
    // Required when a job leaves Spare pending or Customer approval pending (TAT, mod #399): the
    // real date (spare received, customer approved or decided) and a remark.
    pendingExit: z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.'),
        remark: z.string().trim().min(1, 'Enter a remark.').max(1000),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ServiceJobCardUpdateInput = z.infer<typeof serviceJobCardUpdateSchema>;

// Quotation and inspection records (Phase 5 -- docs/DEVELOPMENT_PLAN.md),
// matching the live system's HEADERS_BY_TYPE['quotation'] and
// ['inspection'] (docs/code.gs). Unlike job cards, neither has an enforced
// workflow status in the live system -- Prepared/Approved and
// Inspected/Reviewed by/date are plain fields the CCE fills in, so these
// schemas carry no status field and no transition rules.
// A quotation is made of units (one appliance each, with its own location and complaint) and
// charges (parts, labour, service, other). A charge belongs to a unit through unitKey, or to the
// whole quotation when unitKey is empty. Both are stored in the existing products / parts JSON.
export const quotationChargeTypes = ['Part', 'Labour', 'Service', 'Other'] as const;
export const quotationUnitSchema = z
  .object({
    unitKey: z.string().trim().max(40).optional().default(''),
    partNo: z.string().trim().max(120).optional().default(''),
    description: z.string().trim().max(300).optional().default(''),
    brand: z.string().trim().max(120).optional().default(''),
    serialNo: z.string().trim().max(80).optional().default(''),
    warranty: z.string().trim().max(20).optional().default(''),
    location: z.string().trim().max(500).optional().default(''),
    complaint: z.string().trim().max(2000).optional().default(''),
    diagnosis: z.string().trim().max(2000).optional().default(''),
    qty: z.number().min(0).max(100000).optional().default(1),
    unitPrice: z.number().min(0).max(10000000).optional().default(0),
  })
  .strict();
export type QuotationUnit = z.infer<typeof quotationUnitSchema>;
export const quotationChargeSchema = z
  .object({
    unitKey: z.string().trim().max(40).optional().default(''),
    type: z.enum(quotationChargeTypes).optional().default('Part'),
    partNo: z.string().trim().max(120).optional().default(''),
    description: z.string().trim().max(300).optional().default(''),
    qty: z.number().min(0).max(100000).optional().default(0),
    unitPrice: z.number().min(0).max(10000000).optional().default(0),
  })
  .strict();
export type QuotationCharge = z.infer<typeof quotationChargeSchema>;

export const quotationVatRate = 0.05;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** One function for the screen's maths and the API's: subtotal excludes VAT, grand total is what
 *  the customer pays. The old portal added 5% VAT to every line and to labour; so does this. */
export function computeQuotationTotals<
  P extends { qty?: number; unitPrice?: number },
  C extends { qty?: number; unitPrice?: number },
>(input: { products?: P[]; parts?: C[]; labourAmount?: number; vatRate?: number }) {
  const rate = input.vatRate ?? quotationVatRate;
  const lines = [...(input.products ?? []), ...(input.parts ?? [])].reduce(
    (sum, line) => sum + (line.qty || 0) * (line.unitPrice || 0),
    0,
  );
  const subtotal = round2(lines + (input.labourAmount || 0));
  const vat = round2(subtotal * rate);
  return { subtotal, vat, grandTotal: round2(subtotal + vat), vatRate: rate };
}

export const quotationStatuses = ['Pending', 'Approved', 'Rejected'] as const;
export type QuotationStatus = (typeof quotationStatuses)[number];

// ERP / ORION status: whether the work has been invoiced in the ERP yet.
export const quotationErpStatuses = ['Pending invoice', 'Invoiced'] as const;
export type QuotationErpStatus = (typeof quotationErpStatuses)[number];

export const quotationWriteSchema = z
  .object({
    appointmentId: z.string().regex(/^\d+$/).optional(),
    quotationDate: dateSchema.optional(),
    customerName: optionalText(200),
    contactNumber: optionalText(50),
    customerType: customerTypeSchema.optional(),
    b2bBranchSchool: optionalText(300),
    quotationStatus: z.enum(quotationStatuses).optional(),
    erpStatus: z.enum(quotationErpStatuses).optional(),
    erpInvoiceNo: z.string().trim().max(60).optional(),
    projectName: optionalText(200),
    siteLocation: optionalText(500),
    dateOfCollection: dateSchema.optional(),
    technicianName: optionalText(120),
    customerComplaint: optionalText(10000),
    technicalDiagnosis: optionalText(10000),
    warrantyStatus: z.enum(warrantyStatuses).optional(),
    products: z.array(quotationUnitSchema).max(50).optional(),
    parts: z.array(quotationChargeSchema).max(100).optional(),
    labourAmount: z.number().min(0).max(10000000).optional(),
    // 0.05 = VAT at 5%; 0 = no VAT. New quotations default to 5%.
    vatRate: z.number().min(0).max(0.25).optional(),
    preparedBy: optionalText(120),
    preparedDate: dateSchema.optional(),
    approvedBy: optionalText(120),
    approvedDate: dateSchema.optional(),
    customerSignature: optionalText(200),
    signatureDate: dateSchema.optional(),
    legacyReference: optionalText(120),
  })
  .strict();
export type QuotationWriteInput = z.infer<typeof quotationWriteSchema>;

export const quotationListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    appointmentId: z.string().regex(/^\d+$/).optional(),
    // "true" excludes quotations that already have a service job card --
    // used by the "create job card from Quotation" picker (modification.md #18).
    unused: z.enum(['true', 'false']).optional(),
    quotationStatus: z.enum(quotationStatuses).optional(),
    erpStatus: z.enum(quotationErpStatuses).optional(),
    customerType: customerTypeSchema.optional(),
    // Old-quotation clean-up (modification #420): whether the quotation has a linked job card.
    linkState: z.enum(['not-linked', 'linked', 'no-job']).optional(),
    // Quotation month, YYYY-MM.
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

/** The management report takes the same filters as the list, without paging. */
export const quotationReportQuerySchema = quotationListQuerySchema.omit({
  page: true,
  pageSize: true,
  appointmentId: true,
  unused: true,
});

export const inspectionWriteSchema = z
  .object({
    appointmentId: z.string().regex(/^\d+$/).optional(),
    inspectionDate: dateSchema.optional(),
    customerName: optionalText(200),
    contactNumber: optionalText(50),
    projectName: optionalText(200),
    siteLocation: optionalText(500),
    dateOfCollection: dateSchema.optional(),
    technicianName: optionalText(120),
    customerComplaint: optionalText(10000),
    visualFindings: optionalText(10000),
    technicalDiagnosis: optionalText(10000),
    products: z.array(jobCardPartSchema).max(50).optional(),
    faultyParts: z.array(jobCardPartSchema).max(50).optional(),
    recommendedAction: optionalText(10000),
    refQuotationNo: optionalText(120),
    warrantyStatus: optionalText(50),
    customerType: customerTypeSchema.optional(),
    b2bBranchSchool: optionalText(300),
    estRepairCost: z.number().min(0).max(10000000).optional(),
    inspectedBy: optionalText(120),
    inspectedDate: dateSchema.optional(),
    reviewedBy: optionalText(120),
    reviewedDate: dateSchema.optional(),
    customerSignature: optionalText(200),
    signatureDate: dateSchema.optional(),
    legacyReference: optionalText(120),
  })
  .strict();
export type InspectionWriteInput = z.infer<typeof inspectionWriteSchema>;

export const inspectionListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    appointmentId: z.string().regex(/^\d+$/).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// VAS sale + printable certificate (modification.md #35 -- "Issue a VAS
// Sale -- Customer Certificate", docs/index.html's VAS Sales tab /
// docs/code.gs HEADERS_BY_TYPE['vas-sale']). planKey is not in the legacy
// sheet -- added so the certificate's plan-specific legal text
// (apps/web/src/app.js VAS_PLAN_CONTENT) can be looked up exactly by key on
// any future reprint, rather than fuzzy-matching the stored plan label.
export const vasSalePlanKeys = ['ew1', 'ew2', 'di1', 'premium'] as const;
export const vasSalePlanKeySchema = z.enum(vasSalePlanKeys);

export const vasSaleWriteSchema = z
  .object({
    saleDate: dateSchema.optional(),
    customerName: optionalText(200),
    contactNumber: optionalText(50),
    address: optionalText(500),
    invoiceNumber: optionalText(120),
    purchaseDate: dateSchema.optional(),
    itemCode: optionalText(120),
    itemDescription: optionalText(300),
    planKey: vasSalePlanKeySchema,
    vasProduct: z.string().trim().min(1).max(200),
    sellingPrice: z.number().min(0).max(10000000),
    planFee: z.number().min(0).max(10000000),
    deductible: z.number().min(0).max(10000000).optional(),
    serviceFeeText: optionalText(300),
    contractRef: optionalText(120),
  })
  .strict();
export type VasSaleWriteInput = z.infer<typeof vasSaleWriteSchema>;

export const vasSaleListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// AMC contract + printable certificate (modification.md #38 -- "Issue an
// AMC Contract -- Customer Certificate", docs/code.gs
// HEADERS_BY_TYPE['amc-contract'] / docs/index_sep_15.html's AMC Contract
// tab). Unlike VAS (one item, one plan), an AMC contract covers a whole
// appliance schedule priced as a single contract, so `appliances` is an
// array rather than flat columns -- matching how the AMC Quote Calculator
// (modification.md #32) already represents them client-side.
export const amcContractPlanKeys = ['basic-rm', 'standard-pmc', 'premium-pmc'] as const;
export const amcContractPlanKeySchema = z.enum(amcContractPlanKeys);

const amcApplianceLineSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    qty: z.number().min(0).max(100000),
    price: z.number().min(0).max(10000000),
    // true when price is the internal Appliance Master reference value (the
    // customer gave no unit value), so printed certificates leave it out.
    ref: z.boolean().optional(),
  })
  .strict();

// One of the 3 plans computed for a saved AMC contract's appliance
// schedule (modification.md #39 -- the Excel workflow saves the full
// quote, not one chosen plan; which plan to print is picked afterwards).
const amcContractPlanComputationSchema = z
  .object({
    planKey: amcContractPlanKeySchema,
    planLabel: z.string().trim().min(1).max(100),
    coverage: optionalText(200),
    coverageDetail: optionalText(300),
    // Full "Service Scope -- Inclusions & Exclusions" wording for this
    // plan, from the Contract Quotation sheet's section 4 scope table
    // (modification.md #41) -- stored per plan (like coverage/
    // coverageDetail already were) so a reprint always shows exactly what
    // applied when this contract was saved, even if the admin text
    // changes later.
    included: optionalText(600),
    notIncluded: optionalText(600),
    visitsText: optionalText(100),
    annualVisits: z.number().min(0).max(1000),
    laborCost: z.number().min(0).max(10000000),
    transportCost: z.number().min(0).max(10000000),
    partsReserve: z.number().min(0).max(10000000),
    directCost: z.number().min(0).max(10000000),
    overhead: z.number().min(0).max(10000000),
    priceExclVat: z.number().min(0).max(10000000),
    priceInclVat: z.number().min(0).max(10000000),
    // Only for quotes made with the new AMC calculator (pricingModel 'v2'):
    // the rate per appliance, the volume discount and the call-out terms
    // that apply to this plan, kept so a reprint shows exactly what was quoted.
    unitLines: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(200),
            qty: z.number().min(0).max(100000),
            unitRate: z.number().min(0).max(10000000),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    listTotal: z.number().min(0).max(100000000).optional(),
    discountPct: z.number().min(0).max(1).optional(),
    discountAmount: z.number().min(0).max(100000000).optional(),
    capApplied: z.boolean().optional(),
    capTotal: z.number().min(0).max(100000000).optional(),
    perUnit: z.number().min(0).max(10000000).optional(),
    belowCostShortfall: z.number().min(0).max(100000000).optional(),
    callOutText: optionalText(600),
    ageBand: optionalText(50),
  })
  .strict();

export const amcContractPricingModels = ['v1', 'v2'] as const;

export const amcContractWriteSchema = z
  .object({
    contractDate: dateSchema.optional(),
    contractPeriod: optionalText(50),
    clientName: optionalText(200),
    attentionTo: optionalText(200),
    siteLocation: optionalText(500),
    appliances: z.array(amcApplianceLineSchema).min(1).max(200),
    totalCount: z.number().min(0).max(100000),
    totalValue: z.number().min(0).max(100000000),
    plans: z.array(amcContractPlanComputationSchema).min(1).max(3),
    commencementDate: dateSchema.optional(),
    contractRef: optionalText(120),
    // 'v1' = original AMC calculator (default), 'v2' = AMC Quote Calculator (New).
    // Set when a quote is created; revising a quote keeps the model it was issued with.
    pricingModel: z.enum(amcContractPricingModels).optional(),
  })
  .strict();
export type AmcContractWriteInput = z.infer<typeof amcContractWriteSchema>;

// Admin re-save of an issued AMC quote: same content as a new quote plus an
// optional reason (e.g. "management price reduction") kept with the revision.
export const amcContractReviseSchema = amcContractWriteSchema.extend({
  revisionNote: optionalText(300),
});
export type AmcContractReviseInput = z.infer<typeof amcContractReviseSchema>;
export type AmcContractPlanComputation = z.infer<typeof amcContractPlanComputationSchema>;

export const amcContractStatuses = ['Quote', 'Sold', 'Lost'] as const;

// Moves a saved AMC record between Quote, Sold (with the plan the customer
// took) and Lost. Sold copies that plan's price at that moment.
export const amcContractStatusSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('Sold'),
      planKey: amcContractPlanKeySchema,
      soldDate: dateSchema,
      contractRef: optionalText(120),
    })
    .strict(),
  z.object({ status: z.literal('Lost'), reason: optionalText(300) }).strict(),
  z.object({ status: z.literal('Quote') }).strict(),
]);
export type AmcContractStatusInput = z.infer<typeof amcContractStatusSchema>;

export const amcContractListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    status: z.enum(amcContractStatuses).optional(),
    pricingModel: z.enum(amcContractPricingModels).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// Rate Card sale + printable quotation (modification.md #43 -- "Issue a
// Rate Card Sale"). A Rate Card sale is one or more line items (section +
// activity + rate + qty) priced as a single quotation total, matching how
// the Rate Card Calculator (modification.md #32) already represents them
// client-side -- so lineItems is an array rather than flat columns, the
// same shape choice amc_contracts' appliances made.
export const rateCardSaleLineItemSchema = z
  .object({
    sectionLabel: z.string().trim().min(1).max(200),
    activityName: z.string().trim().min(1).max(200),
    rate: z.number().min(0).max(10000000),
    qty: z.number().min(0).max(100000),
  })
  .strict();

export const rateCardSaleWriteSchema = z
  .object({
    saleDate: dateSchema.optional(),
    clientName: optionalText(200),
    contactNumber: optionalText(50),
    siteLocation: optionalText(500),
    lineItems: z.array(rateCardSaleLineItemSchema).min(1).max(200),
    totalValue: z.number().min(0).max(100000000),
    contractRef: optionalText(120),
  })
  .strict();
export type RateCardSaleWriteInput = z.infer<typeof rateCardSaleWriteSchema>;
export type RateCardSaleLineItemInput = z.infer<typeof rateCardSaleLineItemSchema>;

export const rateCardSaleListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// Thomson sale + printable quotation (modification.md #44 -- "Issue a
// Thomson Sale"). Unlike Rate Card's line items (rate * qty is always
// reproducible later), a Thomson line's price depends on admin rates that
// can change (tech rate, region round-trip cost, add-on rates, team
// capacity) and the "Customer transport share %" chosen at save time -- so,
// like amcContractPlanComputationSchema, each line item carries its own
// fully computed numbers rather than just the raw inputs, so a reprint
// later always matches what the customer was quoted.
export const thomsonSaleLineItemSchema = z
  .object({
    region: z.string().trim().min(1).max(100),
    applianceName: z.string().trim().min(1).max(200),
    qty: z.number().min(0).max(100000),
    siteVisits: z.number().min(0).max(1000),
    trainingSessions: z.number().min(0).max(1000),
    unitRate: z.number().min(0).max(10000000),
    applianceSubtotal: z.number().min(0).max(100000000),
    addonRevenue: z.number().min(0).max(100000000),
    transportCost: z.number().min(0).max(100000000),
    totalPrice: z.number().min(0).max(100000000),
    totalCost: z.number().min(0).max(100000000),
    margin: z.number().min(-100000000).max(100000000),
    // 'single' = a single-unit / small-job quote (modification #179);
    // absent on older sales, which are project quotes.
    quoteMode: z.enum(['project', 'single']).optional(),
    // The unit rate was typed over the master tier rate (modification #226);
    // tierRate is the master rate it replaced.
    rateOverridden: z.boolean().optional(),
    tierRate: z.number().min(0).max(10000000).optional(),
  })
  .strict();

// The Project timeline the quote was priced on (modification #218).
export const thomsonSaleScheduleSchema = z
  .object({
    workMode: z.enum(['continuous', 'phased']),
    technicians: z.number().min(1).max(1000),
    overtimeHours: z.number().min(0).max(24),
    hoursPerDay: z.number().min(0).max(48),
    workingDays: z.number().min(0).max(100000),
    waitingDays: z.number().min(0).max(100000),
    totalDays: z.number().min(0).max(100000),
    // AED charged for each extra site visit on a phased quote (modification #302).
    extraVisitAmount: z.number().min(0).max(10000000).optional(),
    plannedStart: dateSchema.optional(),
    estimatedCompletion: dateSchema.optional(),
    phases: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(60),
            items: z.string().max(500),
            days: z.number().min(0).max(100000),
            waitBeforeDays: z.number().min(0).max(100000),
            readiness: z.enum(['confirmed', 'assumed']),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();
export type ThomsonSaleScheduleInput = z.infer<typeof thomsonSaleScheduleSchema>;

// What the calculator needs to reopen a saved quote exactly as it was built
// (modification #224). Quantities per phase follow the order of `lines`.
export const thomsonSaleEditorStateSchema = z
  .object({
    mode: z.enum(['project', 'single']),
    workMode: z.enum(['continuous', 'phased']),
    technicians: z.number().min(1).max(1000),
    overtimeHours: z.number().min(0).max(24),
    plannedStart: dateSchema.optional(),
    lines: z
      .array(
        z
          .object({
            region: z.string().trim().min(1).max(120),
            applianceName: z.string().trim().min(1).max(200),
            qty: z.number().min(0).max(1000000),
            siteVisits: z.number().min(0).max(100000),
            trainingSessions: z.number().min(0).max(100000),
            rateOverride: z.number().min(0).max(10000000).nullable().optional(),
          })
          .strict(),
      )
      .max(200),
    phases: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(60),
            gap: z.number().min(0).max(100000).nullable(),
            qty: z.array(z.number().min(0).max(1000000)).max(200),
          })
          .strict(),
      )
      .max(50),
    addons: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            rate: z.number().min(-100000000).max(100000000),
            hours: z.number().min(0).max(100000),
            on: z.boolean(),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();
export type ThomsonSaleEditorStateInput = z.infer<typeof thomsonSaleEditorStateSchema>;

export const thomsonSaleWriteSchema = z
  .object({
    saleDate: dateSchema.optional(),
    clientName: optionalText(200),
    contactNumber: optionalText(50),
    siteLocation: optionalText(500),
    transportSharePercent: z.number().min(0).max(100),
    lineItems: z.array(thomsonSaleLineItemSchema).min(1).max(200),
    totalPrice: z.number().min(0).max(100000000),
    totalCost: z.number().min(0).max(100000000),
    margin: z.number().min(-100000000).max(100000000),
    contractRef: optionalText(120),
    schedule: thomsonSaleScheduleSchema.optional(),
    editorState: thomsonSaleEditorStateSchema.optional(),
  })
  .strict();
export type ThomsonSaleWriteInput = z.infer<typeof thomsonSaleWriteSchema>;

// Saving an edit of an issued quote: the same content plus an optional reason.
export const thomsonSaleReviseSchema = thomsonSaleWriteSchema.extend({
  revisionNote: optionalText(300),
});
export type ThomsonSaleReviseInput = z.infer<typeof thomsonSaleReviseSchema>;
export type ThomsonSaleLineItemInput = z.infer<typeof thomsonSaleLineItemSchema>;

export const thomsonSaleStatuses = ['Quote', 'Sold', 'Lost'] as const;

// Outcome of an issued Thomson quote (modification #221): Sold (with the date),
// Lost (with an optional reason), or back to Quote.
export const thomsonSaleStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('Sold'), soldDate: dateSchema }).strict(),
  z.object({ status: z.literal('Lost'), reason: optionalText(300) }).strict(),
  z.object({ status: z.literal('Quote') }).strict(),
]);
export type ThomsonSaleStatusInput = z.infer<typeof thomsonSaleStatusSchema>;

export const thomsonSaleListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    status: z.enum(thomsonSaleStatuses).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// Service Revenue Dashboard + Budget vs Actual (modification.md #49, #50).
// Fed by admin uploads of the master Excel workbooks until ERP access exists.
export const revenueImportKinds = ['revenue', 'budget'] as const;
export const revenueImportKindSchema = z.enum(revenueImportKinds);

export const revenueDimensions = [
  'year',
  'month',
  'week',
  'period',
  'yearWeek',
  'jobType',
  'channel',
  'salesPerson',
  'customer',
  'costStatus',
  'billingCode',
  'jobStatus',
  'orderStatus',
  'csijoBasis',
] as const;
export const revenueDimensionSchema = z.enum(revenueDimensions);

export const revenueExceptionKeys = [
  'billingReview',
  'channelReview',
  'costReview',
  'zeroRevenue',
  'unmatchedOrder',
  'noCustomer',
] as const;

const filterText = z.string().trim().min(1).max(200).optional();
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const revenueFilterQuerySchema = z
  .object({
    year: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{4}$/)
        .optional(),
    ),
    month: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{1,2}$/)
        .optional(),
    ),
    week: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{1,2}$/)
        .optional(),
    ),
    period: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
    ),
    yearWeek: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{4}-W\d{2}$/)
        .optional(),
    ),
    jobType: z.preprocess(emptyToUndefined, filterText),
    channel: z.preprocess(emptyToUndefined, filterText),
    salesPerson: z.preprocess(emptyToUndefined, filterText),
    customer: z.preprocess(emptyToUndefined, filterText),
    costStatus: z.preprocess(emptyToUndefined, filterText),
    billingCode: z.preprocess(emptyToUndefined, filterText),
    jobStatus: z.preprocess(emptyToUndefined, filterText),
    orderStatus: z.preprocess(emptyToUndefined, filterText),
    csijoBasis: z.preprocess(
      emptyToUndefined,
      z.enum(['Original invoice', 'Channel-billed']).optional(),
    ),
    exception: z.preprocess(emptyToUndefined, z.enum(revenueExceptionKeys).optional()),
    search: z.preprocess(emptyToUndefined, filterText),
  })
  .strict();

export const revenueLinesQuerySchema = revenueFilterQuerySchema
  .extend({
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(50, 1, 200),
  })
  .strict();

export const revenueGroupQuerySchema = revenueFilterQuerySchema
  .extend({ dimension: revenueDimensionSchema })
  .strict();

// "Download this view" on Reports > Drill-down: the current filters plus what
// the person is looking at (a breakdown by one dimension, or the job list) and
// the breadcrumb text to print on the cover sheet.
export const revenueViewExportQuerySchema = revenueFilterQuerySchema
  .extend({
    groupBy: z.preprocess(emptyToUndefined, z.enum([...revenueDimensions, 'jobs']).optional()),
    viewPath: z.preprocess(emptyToUndefined, z.string().trim().max(600).optional()),
  })
  .strict();

export const revenueMatrixQuerySchema = revenueFilterQuerySchema
  .extend({ rowDimension: revenueDimensionSchema, columnDimension: revenueDimensionSchema })
  .strict();

// Out-of-warranty approval requests (Phase 5 -- docs/DEVELOPMENT_PLAN.md).
// New functionality, not a live-system parity item: staff raise a request
// against a job card or inspection that's Out of Warranty, and the customer
// approves or declines it themselves through an unauthenticated link
// (see apps/web/src/approve.html and /api/public/warranty-approvals/*).
export const warrantyApprovalStatuses = ['Pending', 'Approved', 'Declined'] as const;
export const warrantyApprovalStatusSchema = z.enum(warrantyApprovalStatuses);
export type WarrantyApprovalStatus = (typeof warrantyApprovalStatuses)[number];

export const warrantyApprovalCreateSchema = z
  .object({
    jobCardId: z.string().regex(/^\d+$/).optional(),
    inspectionId: z.string().regex(/^\d+$/).optional(),
    quotationId: z.string().regex(/^\d+$/).optional(),
    customerName: optionalText(200),
    contactNumber: optionalText(50),
    itemDescription: optionalText(300),
    warrantyStatus: optionalText(50),
    estimatedCost: z.number().min(0).max(10000000).optional(),
    notes: optionalText(2000),
  })
  .strict()
  .refine(
    (value) =>
      [value.jobCardId, value.inspectionId, value.quotationId].filter(Boolean).length === 1,
    {
      message: 'Provide exactly one of jobCardId, quotationId or inspectionId.',
      path: ['jobCardId'],
    },
  );
export type WarrantyApprovalCreateInput = z.infer<typeof warrantyApprovalCreateSchema>;

export const warrantyApprovalListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    status: warrantyApprovalStatusSchema.optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();

// Submitted by the customer through the unauthenticated approval link --
// deliberately a small, separate shape from the create schema above (no
// reference to internal record ids, no cost editing).
// Staff record an approval or refusal the customer gave outside the link.
export const warrantyApprovalManualDecisionSchema = z
  .object({
    decision: z.enum(['Approved', 'Declined']),
    method: z.enum(manualApprovalMethods),
    decidedByName: optionalText(200),
    decisionNotes: optionalText(2000),
  })
  .strict();
export type WarrantyApprovalManualDecisionInput = z.infer<
  typeof warrantyApprovalManualDecisionSchema
>;

export const warrantyApprovalDecisionSchema = z
  .object({
    decision: z.enum(['Approved', 'Declined']),
    decidedByName: z.string().trim().min(1).max(200),
    decisionNotes: optionalText(2000),
  })
  .strict();
export type WarrantyApprovalDecisionInput = z.infer<typeof warrantyApprovalDecisionSchema>;

export const availabilityWindowSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startsAt: timeSchema,
    endsAt: timeSchema,
  })
  .strict()
  .refine((value) => value.startsAt < value.endsAt, {
    message: 'Availability start time must be before its end time.',
    path: ['endsAt'],
  });

export const technicianAvailabilitySchema = z
  .object({ windows: z.array(availabilityWindowSchema).max(7) })
  .strict()
  .superRefine((value, context) => {
    const weekdays = value.windows.map((window) => window.weekday);
    if (new Set(weekdays).size !== weekdays.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only one window is allowed per weekday.',
      });
    }
  });

export const complaintSources = ['Email', 'WhatsApp', 'Phone', 'Salesman'] as const;
export const complaintSourceSchema = z.enum(complaintSources);
export type ComplaintSource = z.infer<typeof complaintSourceSchema>;

export const appointmentCreateSchema = z
  .object({
    complaintId: z.string().regex(/^\d+$/).optional(),
    customerId: z.string().regex(/^\d+$/).optional(),
    branchId: z.string().regex(/^\d+$/).optional(),
    technicianId: z.string().regex(/^\d+$/).optional(),
    customerType: customerTypeSchema.optional(),
    customerName: z.string().trim().min(1).max(200).optional(),
    contactNumber: z.string().trim().min(1).max(50).optional(),
    customerEmail: z.string().trim().email().max(320).optional(),
    address: optionalText(500),
    region: optionalText(120),
    brand: optionalText(120),
    model: optionalText(120),
    itemCode: optionalText(120),
    faultDescription: z.string().trim().min(1).max(10000).optional(),
    jobWarranty: optionalText(120),
    salesOrderNumber: optionalText(120),
    // Optional purchase details (migration 111); the technician can write them on the sheet.
    serialNo: optionalText(120),
    invoiceNumber: optionalText(120),
    invoiceDate: dateSchema.optional(),
    receivedDate: dateSchema.optional(),
    // B2B/school workflow + product-category fields — see
    // docs/PARITY_REVIEW_2026-09-28.md, gaps #1 and #2. Always optional and
    // editable regardless of customerType, matching the live Scheduler's
    // "select branch, or type it in manually, never gated" rule.
    b2bBranchSchool: optionalText(500),
    schoolContactPerson: optionalText(500),
    schoolContactNumber: optionalText(100),
    customerNumber: optionalText(100),
    subGroup: optionalText(120),
    // Free text, picked from the salesmen master list on the UI but stored
    // as plain text (matches how b2bBranchSchool works) -- see
    // modification.md #8.
    salesman: optionalText(200),
    // How the request reached the service centre (staff New request).
    complaintSource: complaintSourceSchema.optional(),
    appointmentDate: dateSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.complaintSource === 'Salesman' && !value.salesman) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pick the salesman when the complaint source is Salesman.',
      });
    }
    const standaloneFields = [
      value.customerType,
      value.customerName,
      value.contactNumber,
      value.faultDescription,
    ];
    const hasStandalone = standaloneFields.some((field) => field !== undefined);
    if (value.complaintId && hasStandalone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Linked appointments cannot include standalone customer fields.',
      });
    }
    // A B2B contact number is optional, matching the complaint form (the site
    // contact can be filled in later).
    const contactMissing = value.contactNumber === undefined && value.customerType !== 'B2B';
    if (
      !value.complaintId &&
      (value.customerType === undefined ||
        value.customerName === undefined ||
        value.faultDescription === undefined ||
        contactMissing)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Standalone appointments require customerType, customerName, contactNumber (optional for B2B), and faultDescription.',
      });
    }
  });

// One customer visit with several items (modification #274). Customer fields are
// shared; each item is its own appointment and may override date/technician.
const appointmentVisitItemSchema = z
  .object({
    brand: optionalText(120),
    model: optionalText(120),
    itemCode: optionalText(120),
    subGroup: optionalText(120),
    faultDescription: z.string().trim().min(1).max(10000).optional(),
    jobWarranty: optionalText(120),
    salesOrderNumber: optionalText(120),
    serialNo: optionalText(120),
    invoiceNumber: optionalText(120),
    invoiceDate: dateSchema.optional(),
    receivedDate: dateSchema.optional(),
    technicianId: z.string().regex(/^\d+$/).optional(),
    appointmentDate: dateSchema.optional(),
  })
  .strict();

export const appointmentVisitCreateSchema = z
  .object({
    branchId: z.string().regex(/^\d+$/).optional(),
    customerId: z.string().regex(/^\d+$/).optional(),
    technicianId: z.string().regex(/^\d+$/).optional(),
    customerType: customerTypeSchema,
    customerName: z.string().trim().min(1).max(200),
    contactNumber: z.string().trim().min(1).max(50).optional(),
    customerEmail: z.string().trim().email().max(320).optional(),
    address: optionalText(500),
    region: optionalText(120),
    b2bBranchSchool: optionalText(500),
    schoolContactPerson: optionalText(500),
    schoolContactNumber: optionalText(100),
    customerNumber: optionalText(100),
    salesman: optionalText(200),
    complaintSource: complaintSourceSchema.optional(),
    appointmentDate: dateSchema,
    items: z.array(appointmentVisitItemSchema).min(2).max(20),
  })
  .strict();

// A saved visit draft (modification #275): same shape as a visit, but only the
// customer name and one item are needed to save it; the rest is checked when
// the visit is booked.
export const appointmentVisitDraftSchema = z
  .object({
    branchId: z.string().regex(/^\d+$/).optional(),
    customerId: z.string().regex(/^\d+$/).optional(),
    technicianId: z.string().regex(/^\d+$/).optional(),
    customerType: customerTypeSchema.optional(),
    customerName: z.string().trim().min(1).max(200),
    contactNumber: z.string().trim().min(1).max(50).optional(),
    customerEmail: z.string().trim().max(320).optional(),
    address: optionalText(500),
    region: optionalText(120),
    b2bBranchSchool: optionalText(500),
    schoolContactPerson: optionalText(500),
    schoolContactNumber: optionalText(100),
    customerNumber: optionalText(100),
    salesman: optionalText(200),
    complaintSource: complaintSourceSchema.optional(),
    appointmentDate: dateSchema.optional(),
    items: z
      .array(
        z
          .object({
            brand: optionalText(120),
            model: optionalText(120),
            itemCode: optionalText(120),
            subGroup: optionalText(120),
            faultDescription: z.string().trim().max(10000).optional(),
            jobWarranty: optionalText(120),
            salesOrderNumber: optionalText(120),
            serialNo: optionalText(120),
            invoiceNumber: optionalText(120),
            invoiceDate: dateSchema.optional(),
            receivedDate: dateSchema.optional(),
            technicianId: z.string().regex(/^\d+$/).optional(),
            appointmentDate: dateSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export const appointmentAssignmentSchema = z
  .object({
    technicianId: z.string().regex(/^\d+$/).nullable(),
  })
  .strict();
export const appointmentMessageTemplates = [
  'customer_booked',
  'customer_rescheduled',
  'technician_assigned',
] as const;
export const appointmentMessageChannels = ['whatsapp', 'email'] as const;
export const appointmentMessageCreateSchema = z
  .object({
    template: z.enum(appointmentMessageTemplates),
    channel: z.enum(appointmentMessageChannels),
  })
  .strict();
export type AppointmentMessageCreateInput = z.infer<typeof appointmentMessageCreateSchema>;
export const appointmentScheduleUpdateSchema = z.object({ appointmentDate: dateSchema }).strict();
export type AppointmentScheduleUpdateInput = z.infer<typeof appointmentScheduleUpdateSchema>;
export const appointmentStatusUpdateSchema = z
  .object({ status: appointmentStatusSchema, reason: z.string().trim().max(1000).optional() })
  .strict();
export type AppointmentStatusUpdateInput = z.infer<typeof appointmentStatusUpdateSchema>;

export const appointmentListQuerySchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    technicianId: z.string().regex(/^\d+$/).optional(),
    branchId: z.string().regex(/^\d+$/).optional(),
    complaintId: z.string().regex(/^\d+$/).optional(),
    status: appointmentStatusSchema.optional(),
    region: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    // Appointments still open (Scheduled or In Progress) booked more than this long ago.
    tat: z.enum(['over72', 'over120', 'over168']).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'The from date must be before or equal to the to date.',
    path: ['to'],
  });

export const draftScheduleItemSchema = z
  .object({
    complaintId: z.string().regex(/^\d+$/),
    technicianId: z.string().regex(/^\d+$/).optional(),
    appointmentDate: dateSchema,
    appointmentTime: timeSchema,
  })
  .strict();

export const draftScheduleSchema = z
  .object({ items: z.array(draftScheduleItemSchema).min(1).max(100) })
  .strict();
export const customerListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();
export const branchListQuerySchema = z
  .object({
    customerId: z.string().regex(/^\d+$/).optional(),
    region: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    page: queryNumber(1, 1, 100000),
    pageSize: queryNumber(25, 1, 100),
  })
  .strict();
export const technicianListQuerySchema = z
  .object({
    active: z.enum(['true', 'false']).optional(),
    region: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    // "Available" now means "hasn't hit their daily appointment cap for
    // this date yet" -- there's no time-of-day component to check against
    // any more (see modification.md #8).
    availableDate: dateSchema.optional(),
    page: queryNumber(1, 1, 100000),
    // The Technicians tab has no pagination UI either -- it fetches the
    // whole roster in one request (pageSize=200), so this cap must allow
    // at least that (see masterDataListQuerySchema above for the same fix).
    pageSize: queryNumber(25, 1, 500),
  })
  .strict();

export const complaintSchedulingTransitions: Record<ComplaintStatus, readonly ComplaintStatus[]> = {
  New: ['Under Review', 'Cancelled'],
  'Under Review': ['Pending Information', 'Ready for Scheduling', 'Cancelled'],
  'Pending Information': ['Under Review', 'Ready for Scheduling', 'Cancelled'],
  'Ready for Scheduling': ['Scheduled', 'Cancelled'],
  Scheduled: ['Closed', 'Cancelled', 'Ready for Scheduling'],
  Closed: [],
  Cancelled: [],
};

// Statuses the system sets by itself. Staff can never pick these by hand:
// Scheduled is set when an appointment with a technician is booked, and
// Closed when that appointment is completed (modification.md #69).
export const complaintAutomaticStatuses: readonly ComplaintStatus[] = ['Scheduled', 'Closed'];

export const appointmentTransitions: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  Scheduled: ['In Progress', 'Cancelled'],
  'In Progress': ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
};

// ---------------------------------------------------------------------
// Phase 6 (Commercial/pricing -- see modification.md #26): admin entry for
// VAS price banding & split, Rate Card, D+I, AMC and Thomson pricing.
// Ported from the legacy Apps Script prototype's "Management" tab
// (code.gs / index_sep_15.html, attached for reference), ranked faithful
// to that business logic but not to its exact field names -- this is a
// standalone rebuild, not a port of the Apps Script data shapes.
// Defaults load from the master Excel workbook once; after that the admin
// can freely change and always revert to that Excel default, with every
// save/reset/restore versioned via audit_events (see packages/db's
// pricing-configs module).
// ---------------------------------------------------------------------

export const pricingConfigDomainSchema = z.enum([
  'vas_price_bands',
  'vas_pricing_params',
  'rate_card',
  'dandi_pricing',
  'amc_pricing',
  'amc_pricing_v2',
  'thomson_pricing',
  'appliance_master',
]);
export type PricingConfigDomain = z.infer<typeof pricingConfigDomainSchema>;

const percentSchema = z.number().min(0).max(1);
const nonNegSchema = z.number().min(0);
const positiveSchema = z.number().gt(0);

// --- VAS: price banding -------------------------------------------------
export const vasPriceBandSchema = z
  .object({
    start: nonNegSchema,
    end: z.number(),
    label: z.string().trim().max(60).optional(),
  })
  .strict()
  .refine((band) => band.end > band.start, {
    message: 'A band’s end must be greater than its start.',
  });

export const vasPriceBandsSchema = z
  .array(vasPriceBandSchema)
  .min(1)
  .superRefine((bands, ctx) => {
    for (let i = 1; i < bands.length; i += 1) {
      if (bands[i].start < bands[i - 1].end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Value bands must be sorted and must not overlap.',
        });
        break;
      }
    }
  });
export type VasPriceBandsInput = z.infer<typeof vasPriceBandsSchema>;

// --- VAS: pricing parameters (rates, minimum fees, claim fees) ---------
// Service fee / claims-allowed / coverage & terms text -- one of each per
// plan, sourced verbatim from the workbook's "VAS Pricing" sheet PLAN
// DEFINITIONS table (modification.md #33). Kept as free text because the
// sheet's own values are prose ("No service fee - parts & labour covered",
// "Unlimited", a coverage paragraph), not numbers -- the 1-Year Damage
// Insurance service fee is the one exception: its *displayed* value is
// always computed from claimFeeLow/claimFeeHigh/claimFeeThreshold instead
// of this stored text (see deriveVasServiceFeeText in app.js), matching the
// legacy calculator's dynamic override for that plan only.
const vasPlanTextSchema = z.string().trim().min(1).max(500);

export const vasPricingParamsSchema = z
  .object({
    ew1Rate: percentSchema,
    ew2Rate: percentSchema,
    di1Rate: percentSchema,
    premiumRate: percentSchema,
    ew1MinFee: nonNegSchema,
    ew2MinFee: nonNegSchema,
    di1MinFee: nonNegSchema,
    premiumMinFee: nonNegSchema,
    roundingStep: positiveSchema,
    claimFeeLow: nonNegSchema,
    claimFeeHigh: nonNegSchema,
    claimFeeThreshold: nonNegSchema,
    deductibleEw1: nonNegSchema,
    deductibleEw2: nonNegSchema,
    deductibleDi1: nonNegSchema,
    deductiblePremium: nonNegSchema,
    ew1ServiceFee: vasPlanTextSchema,
    ew2ServiceFee: vasPlanTextSchema,
    di1ServiceFee: vasPlanTextSchema,
    premiumServiceFee: vasPlanTextSchema,
    ew1Claims: vasPlanTextSchema,
    ew2Claims: vasPlanTextSchema,
    di1Claims: vasPlanTextSchema,
    premiumClaims: vasPlanTextSchema,
    ew1Coverage: vasPlanTextSchema,
    ew2Coverage: vasPlanTextSchema,
    di1Coverage: vasPlanTextSchema,
    premiumCoverage: vasPlanTextSchema,
    // Depreciation schedule for total-loss claim settlement (workbook's
    // "DEPRECIATION SCHEDULE" box, K4:L8) -- % of purchase price deducted
    // by claim year, shared across all 4 plans.
    depreciationYear1: percentSchema,
    depreciationYear2: percentSchema,
    depreciationYear3: percentSchema,
  })
  .strict();
export type VasPricingParamsInput = z.infer<typeof vasPricingParamsSchema>;

// --- Rate Card ------------------------------------------------------------
export const rateCardActivitySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    rate: nonNegSchema,
  })
  .strict();

export const rateCardSectionSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(120),
    activities: z.array(rateCardActivitySchema).min(1),
  })
  .strict();

export const rateCardSchema = z.array(rateCardSectionSchema).min(1);
export type RateCardInput = z.infer<typeof rateCardSchema>;

// --- D+I (Delivery + Install) ---------------------------------------------
export const dandiRegionSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    km: nonNegSchema,
    costPerKm: nonNegSchema,
    roundTripCost: nonNegSchema,
  })
  .strict();

export const dandiDiscountTierSchema = z
  .object({
    min: z.number().int().min(1),
    max: z.number().int(),
    label: z.string().trim().min(1).max(60),
    rate: percentSchema,
  })
  .strict()
  .refine((tier) => tier.max >= tier.min, {
    message: 'A discount tier’s max must be at least its min.',
  });

export const dandiApplianceRatesSchema = z
  .object({ batch: nonNegSchema, standard: nonNegSchema })
  .strict();

export const dandiModeSchema = z
  .object({
    label: z.string().trim().min(1).max(60),
    transportAlways: z.boolean(),
    rates: z
      .object({
        fridge: dandiApplianceRatesSchema,
        washer: dandiApplianceRatesSchema,
        cooker: dandiApplianceRatesSchema,
        dishwasher: dandiApplianceRatesSchema,
      })
      .strict(),
    discounts: z.array(dandiDiscountTierSchema).min(1),
  })
  .strict();

// Flat per-job rates of the revenue streams that are not priced per appliance,
// VAT-inclusive (modification.md #114). They used to live only in the uploaded
// workbook (CSIJO was hard-coded to 125).
export const dandiFlatRatesSchema = z
  .object({
    CSIJW: nonNegSchema,
    CSIJO: nonNegSchema,
    CSIDO: nonNegSchema,
    RWR: nonNegSchema,
  })
  .strict();
export type DandiFlatRates = z.infer<typeof dandiFlatRatesSchema>;
export const dandiFlatRateDefaults: DandiFlatRates = {
  CSIJW: 100,
  CSIJO: 125,
  CSIDO: 100,
  RWR: 60,
};

// A D+I configuration saved before Dishwasher became a rate category has no
// dishwasher entries. Dishwasher follows the Washing Machine for capacity and
// labour minutes, and has its own rates: D+I 60 special / 100 market,
// Installation only 60 special / 60 market (rate card, effective 25 Nov 2026).
export const dandiDishwasherDefaults = {
  dandi: { batch: 60, standard: 100 },
  install: { batch: 60, standard: 60 },
} as const;

export function withDandiDishwasher(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  const record = { ...(input as Record<string, unknown>) };
  const fill = (value: unknown, fallback: unknown) => {
    const base =
      value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {};
    if (base.dishwasher === undefined && fallback !== undefined) base.dishwasher = fallback;
    return base;
  };
  const washerOf = (value: unknown) =>
    value && typeof value === 'object' ? (value as Record<string, unknown>).washer : undefined;
  if (record.capacities) record.capacities = fill(record.capacities, washerOf(record.capacities));
  if (record.laborMinutes)
    record.laborMinutes = fill(record.laborMinutes, washerOf(record.laborMinutes));
  const modes = record.modes;
  if (modes && typeof modes === 'object') {
    const next: Record<string, unknown> = { ...(modes as Record<string, unknown>) };
    for (const key of ['dandi', 'install'] as const) {
      const mode = next[key];
      if (mode && typeof mode === 'object' && (mode as Record<string, unknown>).rates) {
        const m = mode as Record<string, unknown>;
        next[key] = { ...m, rates: fill(m.rates, { ...dandiDishwasherDefaults[key] }) };
      }
    }
    record.modes = next;
  }
  return record;
}

export const dandiPricingSchema = z.preprocess(
  withDandiDishwasher,
  z
    .object({
      maxUnits: z.number().int().min(1).max(500),
      minUnitRate: nonNegSchema,
      regions: z.array(dandiRegionSchema).min(1),
      groupings: z.array(z.string().trim().min(1).max(120)).min(1),
      crewFactors: z
        .object({ '1': positiveSchema, '2': positiveSchema, '3': positiveSchema })
        .strict(),
      capacities: z
        .object({
          fridge: positiveSchema,
          washer: positiveSchema,
          cooker: positiveSchema,
          dishwasher: positiveSchema,
        })
        .strict(),
      laborMinutes: z
        .object({
          fridge: nonNegSchema,
          washer: nonNegSchema,
          cooker: nonNegSchema,
          dishwasher: nonNegSchema,
        })
        .strict(),
      laborCostPerHour: nonNegSchema,
      flatRates: dandiFlatRatesSchema.default(dandiFlatRateDefaults),
      modes: z.object({ dandi: dandiModeSchema, install: dandiModeSchema }).strict(),
    })
    .strict(),
);
export type DandiPricingInput = z.infer<typeof dandiPricingSchema>;

// --- AMC ------------------------------------------------------------------
export const amcVisitTierSchema = z.tuple([z.number().int().min(1), z.number().int().min(0)]);

export const amcApplianceSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    qty: z.number().int().min(0),
    price: nonNegSchema,
    active: z.boolean(),
  })
  .strict();

export const amcPricingSchema = z
  .object({
    basicPct: percentSchema,
    standardPct: percentSchema,
    premiumPct: percentSchema,
    riskUplift: percentSchema,
    overhead: percentSchema,
    profitMarkup: percentSchema,
    standardPartsReserve: percentSchema,
    premiumPartsReserve: percentSchema,
    handledPerVisit: nonNegSchema,
    transportPerVisit: nonNegSchema,
    salary: nonNegSchema,
    technicians: nonNegSchema,
    workingDays: nonNegSchema,
    hoursPerDay: nonNegSchema,
    visitHours: nonNegSchema,
    standardVisits: nonNegSchema,
    premiumVisits: nonNegSchema,
    basicVisitTiers: z.array(amcVisitTierSchema).min(1),
    // Superseded by the shared Appliance Master (appliance_master domain).
    // Kept optional so configurations saved before the master existed still
    // validate; the AMC calculator no longer reads it.
    appliances: z.array(amcApplianceSchema).optional(),
  })
  .strict();
export type AmcPricingInput = z.infer<typeof amcPricingSchema>;

// --- AMC pricing v2 (modification.md #197) -------------------------------------
// A per-appliance annual rate model that sits next to the original AMC
// pricing: cost-plus unit rates, an appliance-age risk factor, a volume
// discount ladder, and a per-plan cap on the price as a % of equipment value.
const amcV2AgeBandSchema = z
  .object({ label: z.string().trim().min(1).max(30), riskFactor: z.number().min(0).max(10) })
  .strict();
const amcV2LadderStepSchema = z
  .object({ minQty: z.number().int().min(1), discountPct: percentSchema })
  .strict();
const amcV2PlannedPlanSchema = z
  .object({
    plannedVisits: nonNegSchema,
    partsReservePct: percentSchema,
    capPct: percentSchema,
  })
  .strict();
const amcV2OverrideSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    // null/absent = use the calculated rate for that plan
    basic: z.number().min(0).nullable().optional(),
    standard: z.number().min(0).nullable().optional(),
    premium: z.number().min(0).nullable().optional(),
  })
  .strict();
export const amcPricingV2Schema = z
  .object({
    labour: z
      .object({
        salary: nonNegSchema,
        technicians: nonNegSchema,
        workingDays: positiveSchema,
        hoursPerDay: positiveSchema,
        visitHours: nonNegSchema,
        handledPerVisit: positiveSchema,
        transportPerVisit: nonNegSchema,
      })
      .strict(),
    breakdown: z.object({ callsPerUnitPerYear: nonNegSchema, costPerCall: nonNegSchema }).strict(),
    callOut: z
      .object({
        labourCharge: nonNegSchema,
        basicDiscountPct: percentSchema,
        handlingCharge: nonNegSchema,
        // Discount on the normal labour charge for Standard call-outs beyond the included pool.
        // Optional so configs saved before this existed stay valid (the engine falls back to 0).
        standardExtraDiscountPct: percentSchema.optional(),
      })
      .strict(),
    overhead: percentSchema,
    profitMarkup: percentSchema,
    plans: z
      .object({
        basic: z
          .object({
            retainerPerUnit: nonNegSchema,
            adminCostPerUnit: nonNegSchema,
            capPct: percentSchema,
          })
          .strict(),
        standard: amcV2PlannedPlanSchema,
        premium: amcV2PlannedPlanSchema,
      })
      .strict(),
    ageBands: z.array(amcV2AgeBandSchema).min(1).max(12),
    volumeLadder: z.array(amcV2LadderStepSchema).min(1).max(12),
    corridor: z.object({ minPerUnit: nonNegSchema, maxPerUnit: nonNegSchema }).strict(),
    rateOverrides: z.array(amcV2OverrideSchema).max(200),
    // Reference value (replacement price, AED) per appliance, kept with the AMC pricing
    // master rather than in Appliance Master. Matched to Appliance Master by name.
    referenceValues: z
      .array(z.object({ name: z.string().trim().min(1).max(120), refValue: nonNegSchema }).strict())
      .max(500)
      .default([]),
  })
  .strict();
export type AmcPricingV2Input = z.infer<typeof amcPricingV2Schema>;

// --- Thomson ----------------------------------------------------------------
export const thomsonRegionSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    km: nonNegSchema,
    roundTripCost: nonNegSchema,
    active: z.boolean().optional(),
  })
  .strict();

export const thomsonApplianceRatesSchema = z
  .object({
    Base: nonNegSchema,
    '50+': nonNegSchema,
    '150+': nonNegSchema,
    '300+': nonNegSchema,
    '500+': nonNegSchema,
  })
  .strict();

export const thomsonApplianceSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    rates: thomsonApplianceRatesSchema,
    avgMin: positiveSchema,
    active: z.boolean().optional(),
  })
  .strict();

export const thomsonAddonSchema = z
  .object({
    rate: nonNegSchema,
    hours: nonNegSchema,
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export const thomsonPricingSchema = z
  .object({
    techCount: positiveSchema,
    hoursDay: positiveSchema,
    techRate: nonNegSchema,
    costPerKm: nonNegSchema,
    regions: z.array(thomsonRegionSchema).min(1),
    appliances: z.array(thomsonApplianceSchema).min(1),
    // Single-unit / small-job quotes (modification #179): a flat call-out
    // charge and a minimum quote total. Optional so existing saved
    // configurations stay valid; both read as 0 when absent.
    smallJob: z
      .object({ callOutFee: nonNegSchema, minimumCharge: nonNegSchema })
      .strict()
      .optional(),
    // Project timeline & Smart advice settings (modification #218). Optional
    // so existing saved configurations stay valid; the web app falls back to
    // the same defaults when absent.
    scheduling: z
      .object({
        highDaysThreshold: positiveSchema,
        defaultPhaseGapDays: nonNegSchema,
        maxTechnicians: positiveSchema,
        overtimeHoursPerDay: nonNegSchema,
        overtimeMultiplier: positiveSchema,
        minMarginPct: nonNegSchema,
        maxPhases: positiveSchema,
      })
      .strict()
      .optional(),
    addons: z
      .object({
        'Project Management Fee': thomsonAddonSchema,
        'Site Survey': thomsonAddonSchema,
        'Testing & Commissioning': thomsonAddonSchema,
        'Training (End User)': thomsonAddonSchema,
      })
      .strict(),
  })
  .strict();
export type ThomsonPricingInput = z.infer<typeof thomsonPricingSchema>;

// Only Built-in Hob (30cm) rounds down (floor) at the 50+ tier -- every
// other appliance and every other tier rounds up (ceil). This mirrors the
// legacy thomsonDerivedRatesFromBase_ formula exactly (code.gs / index
// Sep 15 prototype): the 4 non-Base tiers are always derived from Base and
// are never independently stored or edited.
export function deriveThomsonTierRates(
  base: number,
  applianceName: string,
): {
  Base: number;
  '50+': number;
  '150+': number;
  '300+': number;
  '500+': number;
} {
  const isHob = applianceName.trim().toLowerCase().startsWith('built-in hob');
  const round50 = isHob ? Math.floor : Math.ceil;
  return {
    Base: base,
    '50+': round50(base * 0.95),
    '150+': Math.ceil(base * 0.9),
    '300+': Math.ceil(base * 0.88),
    '500+': Math.ceil(base * 0.85),
  };
}

// Shared Appliance Master: ONE list of appliance names used by both the AMC
// and Thomson calculators. A name is the stable key (both configs match on
// it), so it is fixed once created -- retire an appliance by clearing Active.
// amcRefValue is an internal reference value (replacement price) that sizes
// the AMC value-percentage floor and parts reserve, so the AMC quote needs
// only appliance + quantity from the customer.
export const applianceMasterItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    amcEnabled: z.boolean(),
    thomsonEnabled: z.boolean(),
    amcRefValue: nonNegSchema,
    active: z.boolean(),
    // Sent only when a saved appliance is renamed: the name it had before.
    // The server renames the matching Thomson row and does not store this.
    renamedFrom: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const applianceMasterSchema = z
  .object({
    appliances: z
      .array(applianceMasterItemSchema)
      .min(1)
      .superRefine((items, ctx) => {
        const seen = new Set<string>();
        items.forEach((item, index) => {
          const key = item.name.trim().toLowerCase();
          if (seen.has(key)) {
            ctx.addIssue({
              code: 'custom',
              path: [index, 'name'],
              message: 'Appliance "' + item.name + '" is listed twice.',
            });
          }
          seen.add(key);
        });
      }),
  })
  .strict();
export type ApplianceMasterInput = z.infer<typeof applianceMasterSchema>;

const pricingConfigPayloadSchemas: Record<PricingConfigDomain, z.ZodTypeAny> = {
  appliance_master: applianceMasterSchema,
  vas_price_bands: vasPriceBandsSchema,
  vas_pricing_params: vasPricingParamsSchema,
  rate_card: rateCardSchema,
  dandi_pricing: dandiPricingSchema,
  amc_pricing: amcPricingSchema,
  amc_pricing_v2: amcPricingV2Schema,
  thomson_pricing: thomsonPricingSchema,
};

export function pricingConfigSchemaFor(domain: PricingConfigDomain): z.ZodTypeAny {
  return pricingConfigPayloadSchemas[domain];
}

export const pricingConfigRestoreSchema = z
  .object({ auditEventId: z.number().int().positive() })
  .strict();
export type PricingConfigRestoreInput = z.infer<typeof pricingConfigRestoreSchema>;

// Tax invoices for service jobs (modification #101). Job amounts are VAT-inclusive
// at 5%; the invoice backs the VAT out. The customer TRN is optional (B2B or B2C)
// and prints only when entered; the company TRN is fixed on the print.
export const customerTrnSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .refine((value) => value === '' || /^\d{15}$/.test(value), {
    message: 'The customer TRN must be 15 digits.',
  });

export const taxInvoiceIssueSchema = z
  .object({
    customerTrn: customerTrnSchema.optional(),
    invoiceDate: dateSchema.optional(),
    erpReference: optionalText(120),
    remarks: optionalText(500),
  })
  .strict();
export type TaxInvoiceIssueInput = z.infer<typeof taxInvoiceIssueSchema>;

export const taxInvoiceUpdateSchema = z
  .object({
    customerTrn: customerTrnSchema.optional(),
    erpReference: z.string().trim().max(120).optional(),
    remarks: z.string().trim().max(500).optional(),
    paymentMode: z.enum(paymentModes).optional(),
    paymentReference: z.string().trim().max(200).optional(),
    // true records the payment (stamped with who and when); false clears a mistake.
    paymentConfirmed: z.boolean().optional(),
  })
  .strict();
export type TaxInvoiceUpdateInput = z.infer<typeof taxInvoiceUpdateSchema>;

// ---------------------------------------------------------------------------
// Tasks (ROI): personal task manager feeding the weekly ROI email
// (modification.md #107).
export const roiTaskKinds = ['task', 'issue', 'innovation', 'request'] as const;
export const roiTaskStatuses = ['not_started', 'in_progress', 'on_hold', 'completed'] as const;
export const roiTaskRecordTypes = [
  'quotation',
  'inspection',
  'job_card',
  'amc_contract',
  'thomson_sale',
  'vas_sale',
  'di_job',
] as const;
export const roiTaskPriorities = ['low', 'medium', 'high', 'urgent'] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.');

export const roiTaskWriteSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    notes: z.string().trim().max(5000).nullish(),
    kind: z.enum(roiTaskKinds).optional(),
    status: z.enum(roiTaskStatuses).optional(),
    priority: z.enum(roiTaskPriorities).optional(),
    startDate: isoDate.nullish(),
    dueDate: isoDate.nullish(),
    percentComplete: z.number().int().min(0).max(100).optional(),
    remarks: z.string().trim().max(2000).nullish(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
    completedOn: isoDate.nullish(),
    // Administrators may create or move a task for another user.
    ownerProfileId: z.string().regex(/^\d+$/).optional(),
    // Optional link to one quotation, inspection or job card (set when the task is created).
    recordType: z.enum(roiTaskRecordTypes).optional(),
    recordId: z.string().regex(/^\d+$/).optional(),
  })
  .strict()
  .refine((value) => (value.recordType === undefined) === (value.recordId === undefined), {
    message: 'Pick the record type and the record together.',
    path: ['recordId'],
  })
  .refine((value) => !value.startDate || !value.dueDate || value.dueDate >= value.startDate, {
    message: 'The end date cannot be before the start date.',
    path: ['dueDate'],
  });

export const roiTaskPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    notes: z.string().trim().max(5000).nullable(),
    kind: z.enum(roiTaskKinds),
    status: z.enum(roiTaskStatuses),
    priority: z.enum(roiTaskPriorities),
    startDate: isoDate.nullable(),
    dueDate: isoDate.nullable(),
    percentComplete: z.number().int().min(0).max(100),
    remarks: z.string().trim().max(2000).nullable(),
    sortOrder: z.number().int().min(0).max(1_000_000),
    completedOn: isoDate.nullable(),
    archived: z.boolean(),
    ownerProfileId: z.string().regex(/^\d+$/),
  })
  .partial()
  .strict();

export const roiTaskListQuerySchema = z
  .object({
    // A profile id, or 'all' (administrators only). Default: the caller.
    owner: z
      .string()
      .regex(/^(\d+|all)$/)
      .optional(),
    status: z.enum(roiTaskStatuses).optional(),
    kind: z.enum(roiTaskKinds).optional(),
    priority: z.enum(roiTaskPriorities).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    // Tasks linked to one record, for the chip on the quotation / inspection / job card.
    recordType: z.enum(roiTaskRecordTypes).optional(),
    recordId: z.string().regex(/^\d+$/).optional(),
  })
  .strict();

// Linking two tasks (modification #402). Administrators may also hand the linked task to a user.
export const roiTaskLinkSchema = z
  .object({
    targetId: z.string().regex(/^\d+$/),
    assignToProfileId: z.string().regex(/^\d+$/).optional(),
  })
  .strict();

// Typing a new task: ask for open tasks with similar words so the user can link instead of duplicating.
export const roiTaskSimilarQuerySchema = z
  .object({
    title: z.string().trim().min(3).max(500),
    recordType: z.enum(roiTaskRecordTypes).optional(),
    recordId: z.string().regex(/^\d+$/).optional(),
  })
  .strict();

export const roiArchiveSchema = z
  .object({ ids: z.array(z.string().regex(/^\d+$/)).min(1).max(500) })
  .strict();

const emailList = z.array(z.string().trim().email().max(320)).max(40);

export const roiSettingsSchema = z
  .object({
    toEmails: emailList,
    ccEmails: emailList,
    signature: z.string().max(2000),
  })
  .strict();

export const roiReportLogSchema = z
  .object({
    weekYear: z.number().int().min(2000).max(2100),
    weekNumber: z.number().int().min(1).max(53),
    weekEnding: isoDate,
    subject: z.string().trim().min(1).max(300),
    toEmails: emailList,
    ccEmails: emailList,
    includesSummary: z.boolean(),
    counts: z.record(z.number()).default({}),
    source: z.enum(['tasks', 'revenue']).default('tasks'),
  })
  .strict();

export const roiImportSchema = z
  .object({
    tasks: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(500),
            kind: z.enum(roiTaskKinds).optional(),
            status: z.enum(roiTaskStatuses).optional(),
            priority: z.enum(roiTaskPriorities).optional(),
            percentComplete: z.number().int().min(0).max(100).optional(),
            remarks: z.string().trim().max(2000).nullish(),
            startDate: isoDate.nullish(),
            dueDate: isoDate.nullish(),
            completedOn: isoDate.nullish(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

// Who the ROI goes to unless the user has saved their own list (taken from
// the Week 40 ROI email thread).
export const roiDefaultRecipients = {
  to: ['manohar@jackys.com', 'james.paul@jackys.com'],
  cc: [
    'naresh.moolchandani@jackys.com',
    'hr.desk@jackys.com',
    'santhosh.antony@jackys.com',
    'shameer.abdulla@jackys.com',
  ],
} as const;

// ---------------------------------------------------------------------------
// Chat (modification #140)
// ---------------------------------------------------------------------------
const chatId = z.string().regex(/^\d+$/, 'Invalid id.');

export const chatConversationCreateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), profileId: chatId }).strict(),
  z
    .object({
      kind: z.literal('channel'),
      title: z.string().trim().min(1).max(80),
      memberIds: z.array(chatId).max(200).default([]),
    })
    .strict(),
  z
    .object({
      kind: z.literal('record'),
      recordType: z.enum(['job_card', 'appointment', 'schedule', 'complaint', 'task']),
      recordId: chatId,
    })
    .strict(),
]);

export const chatMessageWriteSchema = z
  .object({
    body: z.string().trim().max(4000),
    replyToId: chatId.nullish(),
    needsReply: z.boolean().optional(),
    mentionIds: z.array(chatId).max(20).default([]),
    attachmentIds: z.array(chatId).max(10).default([]),
  })
  .strict();

export const chatMessagesQuerySchema = z
  .object({
    after: chatId.optional(),
    before: chatId.optional(),
    around: chatId.optional(),
    sinceRev: chatId.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const chatReadSchema = z.object({ messageId: chatId }).strict();
export const chatMembersSchema = z.object({ profileIds: z.array(chatId).min(1).max(200) }).strict();
export const chatMuteSchema = z.object({ muted: z.boolean() }).strict();

export const chatMessageEditSchema = z
  .object({
    body: z.string().trim().min(1).max(4000),
    mentionIds: z.array(chatId).max(20).default([]),
  })
  .strict();
export const chatReactionSchema = z.object({ emoji: z.string().min(1).max(16) }).strict();
export const chatPinSchema = z.object({ pinned: z.boolean() }).strict();
export const chatSearchQuerySchema = z
  .object({
    q: z.string().trim().min(2).max(100),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .strict();

export const chatSettingsSchema = z.object({ emailOnMention: z.boolean() }).strict();
export const chatPushSubscribeSchema = z
  .object({
    endpoint: z.string().url().max(1000),
    keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
  })
  .strict();
export const chatPushUnsubscribeSchema = z
  .object({ endpoint: z.string().url().max(1000) })
  .strict();

// Admin -> AI settings and the Thomson Smart advice wording (modification #222).
export const aiProviders = ['anthropic', 'openrouter', 'custom'] as const;

export const aiSettingsWriteSchema = z
  .object({
    provider: z.enum(aiProviders),
    // Blank = the provider's standard address. Custom needs one.
    baseUrl: z.string().trim().max(300).optional(),
    model: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
    // Omitted = keep the stored key; empty string = remove it.
    apiKey: z.string().trim().max(400).optional(),
  })
  .strict();
export type AiSettingsWriteInput = z.infer<typeof aiSettingsWriteSchema>;

export const aiAdviceRequestSchema = z
  .object({
    projectDays: z.number().min(0).max(100000),
    thresholdDays: z.number().min(0).max(100000),
    workMode: z.enum(['continuous', 'phased']),
    technicians: z.number().min(0).max(1000),
    hoursPerDay: z.number().min(0).max(48),
    marginPct: z.number().min(-1000).max(1000),
    minMarginPct: z.number().min(0).max(100),
    options: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
            days: z.number().min(0).max(100000),
            marginChange: z.number().min(-100000000).max(100000000),
            marginPct: z.number().min(-1000).max(1000),
            withinGuard: z.boolean(),
            note: z.string().trim().max(300).optional(),
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
export type AiAdviceRequestInput = z.infer<typeof aiAdviceRequestSchema>;

// Ask-AI chat in the Thomson calculator (modification #225). The browser sends
// the quote it is showing (or an issued quote that was opened); the AI may only
// use those figures. Client name and contact number are never sent.
const chatMoney = z.number().min(-100000000).max(100000000);
export const aiChatRequestSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.string().trim().min(1).max(2000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    quote: z
      .object({
        source: z.enum(['calculator', 'issued']),
        reference: z.string().trim().max(80).optional(),
        status: z.string().trim().max(20).optional(),
        revision: z.number().int().min(1).max(100000).optional(),
        mode: z.enum(['project', 'single']),
        transportSharePercent: z.number().min(0).max(100),
        totals: z
          .object({
            price: chatMoney,
            cost: chatMoney,
            margin: chatMoney,
            marginPct: z.number().min(-1000).max(1000),
          })
          .strict(),
        minMarginPct: z.number().min(0).max(100),
        lines: z
          .array(
            z
              .object({
                region: z.string().trim().max(120),
                appliance: z.string().trim().max(200),
                qty: z.number().min(0).max(1000000),
                unitRate: chatMoney,
                listRate: chatMoney.optional(),
                rateOverridden: z.boolean().optional(),
                equipment: chatMoney,
                services: chatMoney,
                transportCharged: chatMoney,
                transportCost: chatMoney,
                totalPrice: chatMoney,
                totalCost: chatMoney,
                margin: chatMoney,
              })
              .strict(),
          )
          .max(200),
        schedule: z
          .object({
            workMode: z.enum(['continuous', 'phased']),
            technicians: z.number().min(0).max(1000),
            hoursPerDay: z.number().min(0).max(48),
            workingDays: z.number().min(0).max(100000),
            waitingDays: z.number().min(0).max(100000),
            totalDays: z.number().min(0).max(100000),
            highDaysThreshold: z.number().min(0).max(100000).optional(),
            phases: z
              .array(
                z
                  .object({
                    name: z.string().trim().max(60),
                    items: z.string().max(500),
                    days: z.number().min(0).max(100000),
                    waitBeforeDays: z.number().min(0).max(100000),
                  })
                  .strict(),
              )
              .max(50),
          })
          .strict()
          .optional(),
        addons: z
          .array(
            z
              .object({
                name: z.string().trim().max(80),
                rate: chatMoney,
                hours: z.number().min(0).max(100000),
                on: z.boolean(),
              })
              .strict(),
          )
          .max(10)
          .optional(),
      })
      .strict(),
  })
  .strict();
export type AiChatRequestInput = z.infer<typeof aiChatRequestSchema>;

// Ask AI across the portal (modification #229): the page sends the figures it
// is showing; the API removes personal fields, caps the size and adds advice.
export const aiAskSections = [
  'pricing_admin',
  'masters',
  'amc',
  'revenue',
  'complaints',
  'appointments',
  'job_cards',
  'quotations',
  'inspections',
  'warranty_approvals',
  'delivery_install',
  'walk_in',
  'rate_card',
  'tasks',
  'vas',
] as const;
export const aiAskRequestSchema = z
  .object({
    section: z.enum(aiAskSections),
    title: z.string().trim().min(1).max(120),
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.string().trim().min(1).max(2000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    context: z.record(z.string(), z.unknown()),
    // Also read the summarised data of the uploaded revenue / budget workbooks.
    includeWorkbook: z.boolean().optional(),
    // Also read the portal's overall counts and statuses for this section.
    includePortalData: z.boolean().optional(),
  })
  .strict();
export type AiAskRequestInput = z.infer<typeof aiAskRequestSchema>;

// Annual leave planner (modification #404).
const leaveDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const leaveTeamRoles = [
  'supervisor',
  'technician',
  'helper',
  'carpenter_helper',
  'customer_care',
  'management',
] as const;
export const leaveCheckQuerySchema = z
  .object({
    staffId: z.string().regex(/^\d+$/),
    startsOn: leaveDay,
    endsOn: leaveDay,
    excludeLeaveId: z.string().regex(/^\d+$/).optional(),
  })
  .strict();
export const leaveCreateSchema = z
  .object({
    staffId: z.string().regex(/^\d+$/),
    startsOn: leaveDay,
    endsOn: leaveDay,
    note: z.string().trim().max(500).optional(),
    approve: z.boolean().optional(),
    overrideReason: z.string().trim().max(500).optional(),
  })
  .strict();
export const leavePatchSchema = z
  .object({
    startsOn: leaveDay.optional(),
    endsOn: leaveDay.optional(),
    note: z.string().trim().max(500).nullable().optional(),
    status: z.enum(['planned', 'approved', 'cancelled']).optional(),
    overrideReason: z.string().trim().max(500).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();
export const leaveStaffSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    teamRole: z.enum(leaveTeamRoles),
    profileId: z.string().regex(/^\d+$/).nullable().optional(),
    technicianId: z.string().regex(/^\d+$/).nullable().optional(),
    joinedOn: leaveDay.nullable().optional(),
    annualLeaveDays: z.number().int().min(0).max(366).optional(),
    managementOnly: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .strict();
export const leaveLimitsSchema = z
  .object({
    limits: z.record(
      z.enum(['supervisor', 'technician', 'helper', 'carpenter_helper', 'customer_care']),
      z.number().int().min(1).max(20),
    ),
  })
  .strict();

// ---- Petty cash (modification #405) ----
const pettyDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const pettyExpenseSchema = z.object({
  spentOn: pettyDay,
  categoryId: z.coerce.number().int().positive(),
  description: z.string().trim().min(1).max(300),
  supplier: z.string().trim().min(1).max(160),
  supplierTrn: z
    .string()
    .trim()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.union([z.literal(''), z.string().regex(/^\d{15}$/, 'A TRN has 15 digits.')]))
    .nullish()
    .transform((value) => value || null),
  invoiceNo: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((value) => value || null),
  jobCardRef: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((value) => value || null),
  totalAmount: z.coerce.number().positive().lt(1_000_000),
  paidFrom: z.enum(['float', 'own']),
  paidByName: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((value) => value || null),
  largeNote: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((value) => value || null),
  removeFileIds: z.array(z.string().regex(/^\d+$/)).max(20).optional(),
});
export const pettySettingsSchema = z.object({
  floatAmount: z.coerce.number().positive('The float must be more than zero.').max(1_000_000),
  lowCashAlert: z.coerce.number().min(0).max(1_000_000),
  vouchersPerMonth: z.coerce.number().int().min(1).max(10).default(4),
  largeExpenseLimit: z.coerce.number().min(0).max(1_000_000),
  custodianProfileId: z
    .string()
    .regex(/^\d+$/)
    .nullish()
    .transform((value) => value || null),
  categories: z
    .array(
      z.object({
        id: z
          .string()
          .regex(/^\d+$/)
          .nullish()
          .transform((value) => value || null),
        name: z.string().trim().min(1).max(80),
        acHead: z
          .string()
          .trim()
          .max(80)
          .nullish()
          .transform((value) => value || null),
        active: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(40),
});
export const pettyVoucherActionSchema = z.object({
  action: z.enum([
    'count',
    'submit',
    'check',
    'verify',
    'approve',
    'release',
    'change_release',
    'reopen',
    'receive',
    'accept_difference',
    'carry_difference',
    'reopen_difference',
  ]),
  voucherId: z
    .string()
    .regex(/^\d+$/)
    .nullish()
    .transform((value) => value || null),
  releaseFloat: z.coerce.number().min(0).max(10_000_000).nullish(),
  releaseOwn: z.coerce.number().min(0).max(10_000_000).nullish(),
  releaseNote: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((value) => value || null),
  receivedOn: pettyDay.nullish(),
  receivedFloat: z.coerce.number().min(0).max(10_000_000).nullish(),
  receivedOwn: z.coerce.number().min(0).max(10_000_000).nullish(),
  countedCash: z.coerce.number().min(0).max(10_000_000).nullish(),
  cashNote: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((value) => value || null),
  reason: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((value) => value || null),
});

// Fleet management (modification #427). Every detail except the plate number is optional: they are
// entered by hand as they become known.
const fleetText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
const fleetDate = z
  .union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
  .nullish()
  .transform((value) => value || null)
  .refine((value) => value === null || !Number.isNaN(Date.parse(value)), 'Not a date');
const fleetNumber = (schema: z.ZodNumber) =>
  z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? null : Number(value)),
    schema.nullable(),
  );
export const FLEET_SERVICE_ITEMS = [
  'engine_oil',
  'filters',
  'fuel_filter',
  'spark_plugs',
  'brakes',
  'ac',
  'battery',
  'tyre_rotation',
  'tyre_replacement',
] as const;
export const FLEET_VEHICLE_TYPES = ['pickup', 'truck', 'van', 'car'] as const;
export const FLEET_FUEL_TYPES = ['diesel', 'petrol'] as const;
export const FLEET_DOCUMENT_TYPES = [
  'mulkiya',
  'insurance',
  'inspection',
  'invoice',
  'other',
] as const;
export const fleetVehicleSchema = z.object({
  plateNo: z.string().trim().min(1).max(30),
  makeModel: fleetText(80),
  bodyType: fleetText(60),
  vehicleType: z
    .union([z.literal(''), z.enum(FLEET_VEHICLE_TYPES)])
    .nullish()
    .transform((value) => value || null),
  fuelType: z
    .union([z.literal(''), z.enum(FLEET_FUEL_TYPES)])
    .nullish()
    .transform((value) => value || null),
  modelYear: fleetNumber(z.number().int().min(1980).max(2100)),
  mainDriverId: z
    .union([z.literal(''), z.coerce.string().regex(/^\d+$/)])
    .nullish()
    .transform((value) => value || null),
  currentKm: fleetNumber(z.number().int().min(0).max(5_000_000)),
  registrationExpiry: fleetDate,
  insuranceExpiry: fleetDate,
  lastInspectionOn: fleetDate,
  lastInspectionResult: z
    .union([z.literal(''), z.enum(['passed', 'failed'])])
    .nullish()
    .transform((value) => value || null),
  notes: fleetText(500),
  active: z.boolean().default(true),
});
// Service intervals (modification #436): a plan per vehicle and fuel type, or one vehicle's changes.
export const fleetPlanSchema = z.object({
  items: z.record(
    z.string(),
    z.object({
      use: z.boolean(),
      km: fleetNumber(z.number().int().min(1).max(1_000_000)),
      months: fleetNumber(z.number().int().min(1).max(240)),
    }),
  ),
});
export const fleetServiceSchema = z.object({
  servicedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  km: fleetNumber(z.number().int().min(0).max(5_000_000)),
  items: z.array(z.enum(FLEET_SERVICE_ITEMS)).default([]),
  workDone: fleetText(500),
  garage: fleetText(120),
  invoiceNo: fleetText(60),
  cost: fleetNumber(z.number().min(0).max(10_000_000)),
});

// Fleet drivers, temporary changes and fines (modification #430).
const fleetId = z.coerce.string().regex(/^\d+$/);
const fleetDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Not a date');
export const fleetDriverSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: fleetText(30),
  licenceNo: fleetText(30),
  licenceExpiry: fleetDate,
  active: z.boolean().default(true),
  // The portal login this driver signs in with, for the weekly check.
  profileId: z
    .union([fleetId, z.literal('')])
    .nullish()
    .transform((v) => v || null),
});
export const fleetCheckSchema = z.object({
  vehicleId: fleetId,
  km: z.coerce.number().int().min(0).max(5000000),
  tyres: z.enum(['good', 'attention']),
  lightsBrakes: z.enum(['good', 'attention']),
  fluids: z.enum(['good', 'low']),
  ac: z.enum(['good', 'not_cooling']),
  comment: fleetText(300),
});
export const fleetDriverChangeSchema = z.object({
  vehicleId: fleetId,
  driverId: fleetId,
  startsOn: fleetDay,
  endsOn: fleetDay,
  reason: fleetText(200),
});
export const fleetFineSchema = z.object({
  vehicleId: fleetId,
  finedOn: fleetDay,
  finedTime: z
    .union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])
    .nullish()
    .transform((value) => value || null),
  place: fleetText(120),
  violation: z.string().trim().min(1).max(120),
  amount: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? undefined : Number(value)),
    z.number().min(0).max(1_000_000),
  ),
  blackPoints: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? 0 : Number(value)),
    z.number().int().min(0).max(100),
  ),
});
export const fleetConfirmFineSchema = z.object({ driverId: fleetId });
