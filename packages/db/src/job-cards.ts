import type { PoolClient } from 'pg';
import type {
  ClosureApprovalStatus,
  FinalStatus,
  FinalStatusReason,
  JobFinalStatus,
  JobCardPart,
  ServiceJobCardStatus,
  ServiceJobCardStatusUpdateInput,
} from '../../contracts/src/index.js';

export type ServiceJobCardRecord = {
  id: string;
  jobCardReference: string;
  // Exactly one of appointmentId / quotationId is set -- see
  // migrations/014_job_card_quotation_source.sql and modification.md #18.
  appointmentId: string | null;
  appointmentReference: string | null;
  quotationId: string | null;
  quotationReference: string | null;
  sourceQuotationStatus: string | null;
  linkedQuotationId: string | null;
  linkedQuotationReference: string | null;
  linkedQuotationStatus: string | null;
  customerContactedOn: string | null;
  customerContactedBy: string | null;
  statusRemark: string | null;
  repairCompletedAt: Date | null;
  /** Walk-in job, Repair Completed and not Delivered: whole days waiting for collection. */
  collectionDays: number | null;
  // '' = the job card covers the whole quotation; otherwise the unit it was made for.
  quotationUnitKey: string;
  // Walk-in visit (migration 112): cards opened together share a visit reference.
  visitReference: string | null;
  visitUnitNo: number | null;
  visitUnitCount: number | null;
  // The complaint that led to this job card's appointment, if any -- an
  // appointment can be created without a complaint, so both can be null.
  // Carried through for the workflow link (see modification.md #5).
  complaintId: string | null;
  complaintReference: string | null;
  appointmentDate: string | null;
  faultDescription: string | null;
  // Context carried from the complaint and appointment (read-only here).
  warrantyClassification?: string | null;
  complaintStatus?: string | null;
  complaintSubmittedAt?: Date | null;
  cceNotes?: string | null;
  appointmentJobWarranty?: string | null;
  appointmentStatus?: string | null;
  appointmentTechnicianName?: string | null;
  status: ServiceJobCardStatus;
  finalizedAt: Date | null;
  finalizedBy: string | null;
  sourceType: string;
  jobCardDate: string | null;
  customerName: string | null;
  customerContact: string | null;
  customerAddress: string | null;
  itemDescription: string | null;
  modelNo: string | null;
  warrantyStatus: string | null;
  complaint: string | null;
  serviceRendered: string | null;
  periodFrom: Date | null;
  periodTo: Date | null;
  timeConsumedHours: string | null;
  parts: JobCardPart[];
  totalCost: string;
  serviceCharge: string;
  grandTotal: string;
  amountChargeable: string | null;
  invoiceNo: string | null;
  deliveryDate: string | null;
  technicianName: string | null;
  brand: string | null;
  salesman: string | null;
  salesChannel: string | null;
  jobFinalStatus: JobFinalStatus;
  // How the job was closed (migration 050); null while it is open.
  finalStatus: FinalStatus | null;
  finalStatusReason: FinalStatusReason | null;
  finalStatusAt: Date | null;
  // Manager approval to close a B2C BER/Rejected job that carries spares (migration 051).
  closureApprovalStatus: ClosureApprovalStatus | null;
  closureApprovalRequestedBy: string | null;
  closureApprovalRequestedAt: Date | null;
  closureApprovalDecidedBy: string | null;
  closureApprovalDecidedAt: Date | null;
  closureApprovalNote: string | null;
  // Warranty and billing (migration 034).
  finalWarrantyStatus: string | null;
  warrantyOverrideReason: string | null;
  paymentBy: string | null;
  billToChannel: string | null;
  billToOverridden: boolean;
  billingJobType: string | null;
  stickerAttached: boolean;
  invoiceDate: string | null;
  paymentMode: string | null;
  paymentReference: string | null;
  paymentConfirmedAt: Date | null;
  paymentConfirmedBy: string | null;
  // Tax invoice (migration 042).
  customerTrn: string | null;
  portalInvoiceNo: string | null;
  portalInvoiceIssuedAt: Date | null;
  invoiceSnapshot: unknown;
  schoolContactPerson: string | null;
  schoolContactNumber: string | null;
  customerNumber: string | null;
  customerType: string | null;
  customerEmail: string | null;
  region: string | null;
  b2bBranchSchool: string | null;
  salesOrderNumber: string | null;
  legacyReference: string | null;
  itemCode: string | null;
  mainGroup: string | null;
  serviceType: string | null;
  groupName: string | null;
  subGroup: string | null;
  itemInMaster: boolean | null;
  serialNo: string | null;
  purchaseDate: string | null;
  accessoriesReceived: string | null;
  conditionNotes: string | null;
  intakeAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
};

export type ServiceJobCardStatusHistoryRecord = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  reason: string | null;
  requestId: string | null;
  changedAt: Date;
};

// Content fields carried by a job card, matching the live system's
// HEADERS_BY_TYPE['service-job-card'] (docs/code.gs) -- everything except the
// identity columns (id, reference, appointment link) and this project's own
// workflow-lock state (status/finalizedAt/finalizedBy).
export type ServiceJobCardContent = {
  jobCardDate: string | null;
  customerName: string | null;
  customerContact: string | null;
  customerAddress: string | null;
  itemDescription: string | null;
  modelNo: string | null;
  warrantyStatus: string | null;
  complaint: string | null;
  serviceRendered: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  timeConsumedHours: number | null;
  parts: JobCardPart[];
  totalCost: number;
  serviceCharge: number;
  grandTotal: number;
  amountChargeable: number | null;
  invoiceNo: string | null;
  deliveryDate: string | null;
  technicianName: string | null;
  brand: string | null;
  salesman: string | null;
  salesChannel: string | null;
  jobFinalStatus: JobFinalStatus;
  finalStatus: FinalStatus | null;
  finalStatusReason: FinalStatusReason | null;
  schoolContactPerson: string | null;
  schoolContactNumber: string | null;
  customerNumber: string | null;
  customerType: string | null;
  customerEmail: string | null;
  region: string | null;
  b2bBranchSchool: string | null;
  salesOrderNumber: string | null;
  legacyReference: string | null;
  itemCode: string | null;
  mainGroup: string | null;
  serviceType?: string | null;
  groupName: string | null;
  subGroup: string | null;
  itemInMaster: boolean | null;
  serialNo: string | null;
  purchaseDate: string | null;
  accessoriesReceived: string | null;
  conditionNotes: string | null;
};

const columns = `
  service_job_cards.id,
  service_job_cards.job_card_reference AS "jobCardReference",
  service_job_cards.appointment_id AS "appointmentId",
  appointments.appointment_reference AS "appointmentReference",
  service_job_cards.quotation_id AS "quotationId",
  service_job_cards.quotation_unit_key AS "quotationUnitKey",
  service_job_cards.visit_reference AS "visitReference",
  service_job_cards.visit_unit_no::int AS "visitUnitNo",
  service_job_cards.visit_unit_count::int AS "visitUnitCount",
  quotations.quotation_reference AS "quotationReference",
  quotations.quotation_status AS "sourceQuotationStatus",
  (SELECT l.quotation_id::text FROM job_card_quotation_links l WHERE l.job_card_id = service_job_cards.id) AS "linkedQuotationId",
  (SELECT q.quotation_reference FROM job_card_quotation_links l JOIN quotations q ON q.id = l.quotation_id WHERE l.job_card_id = service_job_cards.id) AS "linkedQuotationReference",
  (SELECT q.quotation_status FROM job_card_quotation_links l JOIN quotations q ON q.id = l.quotation_id WHERE l.job_card_id = service_job_cards.id) AS "linkedQuotationStatus",
  service_job_cards.customer_contacted_on::text AS "customerContactedOn",
  service_job_cards.customer_contacted_by AS "customerContactedBy",
  service_job_cards.status_remark AS "statusRemark",
  service_job_cards.repair_completed_at AS "repairCompletedAt",
  CASE WHEN service_job_cards.source_type = 'Walk-in'
        AND service_job_cards.job_final_status = 'Repair Completed'
        AND service_job_cards.final_status IS NULL
       THEN GREATEST(0, floor(extract(epoch FROM now() - COALESCE(service_job_cards.repair_completed_at, service_job_cards.updated_at)) / 86400))::int
  END AS "collectionDays",
  appointments.complaint_id AS "complaintId",
  complaints.complaint_reference AS "complaintReference",
  appointments.appointment_date::text AS "appointmentDate",
  appointments.fault_description AS "faultDescription",
  complaints.warranty_classification AS "warrantyClassification",
  complaints.status AS "complaintStatus",
  complaints.submitted_at AS "complaintSubmittedAt",
  complaints.cce_notes AS "cceNotes",
  appointments.job_warranty AS "appointmentJobWarranty",
  appointments.status AS "appointmentStatus",
  (SELECT t.name FROM technicians t WHERE t.id = appointments.technician_id) AS "appointmentTechnicianName",
  service_job_cards.status,
  service_job_cards.finalized_at AS "finalizedAt",
  service_job_cards.finalized_by AS "finalizedBy",
  service_job_cards.source_type AS "sourceType",
  service_job_cards.job_card_date::text AS "jobCardDate",
  service_job_cards.customer_name AS "customerName",
  service_job_cards.customer_contact AS "customerContact",
  service_job_cards.customer_address AS "customerAddress",
  service_job_cards.item_description AS "itemDescription",
  service_job_cards.model_no AS "modelNo",
  service_job_cards.warranty_status AS "warrantyStatus",
  service_job_cards.complaint,
  service_job_cards.service_rendered AS "serviceRendered",
  service_job_cards.period_from AS "periodFrom",
  service_job_cards.period_to AS "periodTo",
  service_job_cards.time_consumed_hours AS "timeConsumedHours",
  service_job_cards.parts,
  service_job_cards.total_cost AS "totalCost",
  service_job_cards.service_charge AS "serviceCharge",
  service_job_cards.grand_total AS "grandTotal",
  service_job_cards.amount_chargeable AS "amountChargeable",
  service_job_cards.invoice_no AS "invoiceNo",
  service_job_cards.delivery_date::text AS "deliveryDate",
  service_job_cards.technician_name AS "technicianName",
  service_job_cards.brand,
  service_job_cards.salesman,
  service_job_cards.sales_channel AS "salesChannel",
  service_job_cards.job_final_status AS "jobFinalStatus",
  service_job_cards.final_status AS "finalStatus",
  service_job_cards.final_status_reason AS "finalStatusReason",
  service_job_cards.final_status_at AS "finalStatusAt",
  service_job_cards.closure_approval_status AS "closureApprovalStatus",
  service_job_cards.closure_approval_requested_by AS "closureApprovalRequestedBy",
  service_job_cards.closure_approval_requested_at AS "closureApprovalRequestedAt",
  service_job_cards.closure_approval_decided_by AS "closureApprovalDecidedBy",
  service_job_cards.closure_approval_decided_at AS "closureApprovalDecidedAt",
  service_job_cards.closure_approval_note AS "closureApprovalNote",
  service_job_cards.final_warranty_status AS "finalWarrantyStatus",
  service_job_cards.warranty_override_reason AS "warrantyOverrideReason",
  service_job_cards.payment_by AS "paymentBy",
  service_job_cards.bill_to_channel AS "billToChannel",
  service_job_cards.bill_to_overridden AS "billToOverridden",
  service_job_cards.billing_job_type AS "billingJobType",
  service_job_cards.sticker_attached AS "stickerAttached",
  service_job_cards.invoice_date::text AS "invoiceDate",
  service_job_cards.payment_mode AS "paymentMode",
  service_job_cards.payment_reference AS "paymentReference",
  service_job_cards.payment_confirmed_at AS "paymentConfirmedAt",
  service_job_cards.payment_confirmed_by AS "paymentConfirmedBy",
  service_job_cards.customer_trn AS "customerTrn",
  service_job_cards.portal_invoice_no AS "portalInvoiceNo",
  service_job_cards.portal_invoice_issued_at AS "portalInvoiceIssuedAt",
  service_job_cards.invoice_snapshot AS "invoiceSnapshot",
  service_job_cards.school_contact_person AS "schoolContactPerson",
  service_job_cards.school_contact_number AS "schoolContactNumber",
  service_job_cards.customer_number AS "customerNumber",
  COALESCE(service_job_cards.customer_type, appointments.customer_type) AS "customerType",
  COALESCE(service_job_cards.customer_email, appointments.customer_email) AS "customerEmail",
  COALESCE(service_job_cards.region, appointments.region) AS "region",
  COALESCE(service_job_cards.b2b_branch_school, appointments.b2b_branch_school) AS "b2bBranchSchool",
  COALESCE(service_job_cards.sales_order_number, appointments.sales_order_number) AS "salesOrderNumber",
  service_job_cards.legacy_reference AS "legacyReference",
  service_job_cards.item_code AS "itemCode",
  service_job_cards.main_group AS "mainGroup",
  service_job_cards.service_type AS "serviceType",
  service_job_cards.group_name AS "groupName",
  service_job_cards.sub_group AS "subGroup",
  service_job_cards.item_in_master AS "itemInMaster",
  service_job_cards.serial_no AS "serialNo",
  service_job_cards.purchase_date::text AS "purchaseDate",
  service_job_cards.accessories_received AS "accessoriesReceived",
  service_job_cards.condition_notes AS "conditionNotes",
  service_job_cards.intake_at AS "intakeAt",
  service_job_cards.created_at AS "createdAt",
  service_job_cards.updated_at AS "updatedAt",
  service_job_cards.created_by AS "createdBy",
  service_job_cards.updated_by AS "updatedBy"
`;

export async function insertServiceJobCard(
  client: PoolClient,
  input: {
    jobCardReference: string;
    // Exactly one of these is set -- see migrations/014_job_card_quotation_source.sql.
    appointmentId: string | null;
    quotationId: string | null;
    // Unit of the quotation this job card is for; '' (default) = the whole quotation.
    quotationUnitKey?: string;
    sourceType: string;
    createdBy: string;
    content: ServiceJobCardContent;
    intakeAt?: Date | null;
  },
): Promise<ServiceJobCardRecord> {
  const c = input.content;
  const result = await client.query<{ id: string }>(
    `INSERT INTO service_job_cards (
       job_card_reference, appointment_id, quotation_id, created_by, updated_by,
       source_type, job_card_date, customer_name, customer_contact, customer_address,
       item_description, model_no, warranty_status, complaint, service_rendered,
       period_from, period_to, time_consumed_hours, parts,
       total_cost, service_charge, grand_total, amount_chargeable,
       invoice_no, delivery_date, technician_name, brand, salesman, sales_channel, job_final_status,
       school_contact_person, school_contact_number, customer_number, legacy_reference,
       item_code, main_group, group_name, sub_group, item_in_master, serial_no, purchase_date,
       accessories_received, condition_notes, intake_at,
       customer_type, customer_email, region, b2b_branch_school, sales_order_number,
       final_status, final_status_reason, final_status_at, quotation_unit_key
     ) VALUES (
       $1, $2, $3, $4, $4,
       $5, $6, $7, $8, $9,
       $10, $11, $12, $13, $14,
       $15, $16, $17, $18,
       $19, $20, $21, $22,
       $23, $24, $25, $26, $27, $28, $29,
       $30, $31, $32, $33,
       $34, $35, $36, $37, $38, $39, $40,
       $41, $42, $43,
       $44, $45, $46, $47, $48,
       $49, $50, CASE WHEN $49::text IS NULL THEN NULL ELSE now() END, $51
     )
     RETURNING id`,
    [
      input.jobCardReference,
      input.appointmentId,
      input.quotationId,
      input.createdBy,
      input.sourceType,
      c.jobCardDate,
      c.customerName,
      c.customerContact,
      c.customerAddress,
      c.itemDescription,
      c.modelNo,
      c.warrantyStatus,
      c.complaint,
      c.serviceRendered,
      c.periodFrom,
      c.periodTo,
      c.timeConsumedHours,
      JSON.stringify(c.parts),
      c.totalCost,
      c.serviceCharge,
      c.grandTotal,
      c.amountChargeable,
      c.invoiceNo,
      c.deliveryDate,
      c.technicianName,
      c.brand,
      c.salesman,
      c.salesChannel,
      c.jobFinalStatus,
      c.schoolContactPerson,
      c.schoolContactNumber,
      c.customerNumber,
      c.legacyReference,
      c.itemCode,
      c.mainGroup,
      c.groupName,
      c.subGroup,
      c.itemInMaster,
      c.serialNo,
      c.purchaseDate,
      c.accessoriesReceived,
      c.conditionNotes,
      input.intakeAt ?? null,
      c.customerType,
      c.customerEmail,
      c.region,
      c.b2bBranchSchool,
      c.salesOrderNumber,
      c.finalStatus,
      c.finalStatusReason,
      input.quotationUnitKey ?? '',
    ],
  );
  const jobCard = await findServiceJobCardById(client, result.rows[0].id);
  if (!jobCard) throw new Error('The created job card could not be loaded.');
  return jobCard;
}

export async function updateServiceJobCardContent(
  client: PoolClient,
  id: string,
  content: ServiceJobCardContent,
  profileId: string,
): Promise<ServiceJobCardRecord | null> {
  const result = await client.query<{ id: string }>(
    `UPDATE service_job_cards
     SET job_card_date = $2, customer_name = $3, customer_contact = $4, customer_address = $5,
         item_description = $6, model_no = $7, warranty_status = $8, complaint = $9,
         service_rendered = $10, period_from = $11, period_to = $12, time_consumed_hours = $13,
         parts = $14, total_cost = $15, service_charge = $16, grand_total = $17,
         amount_chargeable = $18, invoice_no = $19, delivery_date = $20, technician_name = $21,
         brand = $22, salesman = $23, sales_channel = $24, job_final_status = $25,
         school_contact_person = $26, school_contact_number = $27, customer_number = $28,
         legacy_reference = $29, updated_by = $30,
         item_code = $31, main_group = $32, group_name = $33, sub_group = $34,
         item_in_master = $35, serial_no = $36, purchase_date = $37,
         accessories_received = $38, condition_notes = $39,
         customer_type = $40, customer_email = $41, region = $42, b2b_branch_school = $43,
         sales_order_number = $44,
         final_status_at = CASE WHEN $45::text IS NULL THEN NULL
           WHEN final_status IS DISTINCT FROM $45::text THEN now() ELSE final_status_at END,
         final_status = $45, final_status_reason = $46,
         updated_at = now()
     WHERE id = $1
     RETURNING id`,
    [
      id,
      content.jobCardDate,
      content.customerName,
      content.customerContact,
      content.customerAddress,
      content.itemDescription,
      content.modelNo,
      content.warrantyStatus,
      content.complaint,
      content.serviceRendered,
      content.periodFrom,
      content.periodTo,
      content.timeConsumedHours,
      JSON.stringify(content.parts),
      content.totalCost,
      content.serviceCharge,
      content.grandTotal,
      content.amountChargeable,
      content.invoiceNo,
      content.deliveryDate,
      content.technicianName,
      content.brand,
      content.salesman,
      content.salesChannel,
      content.jobFinalStatus,
      content.schoolContactPerson,
      content.schoolContactNumber,
      content.customerNumber,
      content.legacyReference,
      profileId,
      content.itemCode,
      content.mainGroup,
      content.groupName,
      content.subGroup,
      content.itemInMaster,
      content.serialNo,
      content.purchaseDate,
      content.accessoriesReceived,
      content.conditionNotes,
      content.customerType,
      content.customerEmail,
      content.region,
      content.b2bBranchSchool,
      content.salesOrderNumber,
      content.finalStatus,
      content.finalStatusReason,
    ],
  );
  if (!result.rows[0]) return null;
  return findServiceJobCardById(client, result.rows[0].id);
}

const joins = `
     LEFT JOIN appointments ON appointments.id = service_job_cards.appointment_id
     LEFT JOIN quotations ON quotations.id = service_job_cards.quotation_id
     LEFT JOIN complaints ON complaints.id = appointments.complaint_id
`;

export async function findServiceJobCardById(
  client: PoolClient,
  id: string,
  forUpdate = false,
): Promise<ServiceJobCardRecord | null> {
  const result = await client.query<ServiceJobCardRecord>(
    `SELECT ${columns}
     FROM service_job_cards
     ${joins}
     WHERE service_job_cards.id = $1
     ${forUpdate ? 'FOR UPDATE OF service_job_cards' : ''}`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findServiceJobCardByAppointmentId(
  client: PoolClient,
  appointmentId: string,
  forUpdate = false,
): Promise<ServiceJobCardRecord | null> {
  const result = await client.query<ServiceJobCardRecord>(
    `SELECT ${columns}
     FROM service_job_cards
     ${joins}
     WHERE service_job_cards.appointment_id = $1
     ${forUpdate ? 'FOR UPDATE OF service_job_cards' : ''}`,
    [appointmentId],
  );
  return result.rows[0] ?? null;
}

// Mirrors findServiceJobCardByAppointmentId, for the quotation-sourced path
// (see modification.md #18) -- used both to enforce "one job card per
// quotation" on create and to let the UI show whether a given quotation
// already has a job card.
export async function findServiceJobCardByQuotationId(
  client: PoolClient,
  quotationId: string,
  forUpdate = false,
): Promise<ServiceJobCardRecord | null> {
  const result = await client.query<ServiceJobCardRecord>(
    `SELECT ${columns}
     FROM service_job_cards
     ${joins}
     WHERE service_job_cards.quotation_id = $1
     ORDER BY service_job_cards.id
     ${forUpdate ? 'FOR UPDATE OF service_job_cards' : ''}`,
    [quotationId],
  );
  return result.rows[0] ?? null;
}

// Every job card made from a quotation: one per unit, or one for the whole quotation.
export async function listServiceJobCardsByQuotationId(
  client: PoolClient,
  quotationId: string,
  forUpdate = false,
): Promise<ServiceJobCardRecord[]> {
  const result = await client.query<ServiceJobCardRecord>(
    `SELECT ${columns}
     FROM service_job_cards
     ${joins}
     WHERE service_job_cards.quotation_id = $1
     ORDER BY service_job_cards.id
     ${forUpdate ? 'FOR UPDATE OF service_job_cards' : ''}`,
    [quotationId],
  );
  return result.rows;
}

export async function listServiceJobCards(
  client: PoolClient,
  query: {
    status?: string;
    search?: string;
    forApproval?: boolean;
    /** Running jobs older than this many hours (TAT filter): 72, 120 or 168. */
    tatOverHours?: number;
    page: number;
    pageSize: number;
  },
) {
  const values: unknown[] = [];
  const filters: string[] = [];
  const add = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (query.forApproval) {
    // Jobs waiting for the customer's approval -- the ones an approval request is for.
    filters.push(`service_job_cards.job_final_status = 'Customer approval pending'`);
  }
  if (query.status) {
    // The filter offers the job statuses and the final statuses; the old workflow
    // names still work.
    if (['Open', 'In Progress', 'Completed'].includes(query.status)) {
      filters.push(`service_job_cards.status = ${add(query.status)}`);
    } else if (query.status === 'Delivered') {
      filters.push(`service_job_cards.final_status = 'Delivered'`);
    } else if (query.status === 'Awaiting final status') {
      filters.push(
        `service_job_cards.final_status IS NULL AND service_job_cards.job_final_status IN ('Repair Completed', 'BER', 'Rejected', 'Cancelled')`,
      );
    } else if (query.status === 'Waiting for collection') {
      filters.push(
        `service_job_cards.source_type = 'Walk-in' AND service_job_cards.job_final_status = 'Repair Completed' AND service_job_cards.final_status IS NULL`,
      );
    } else if (query.status === 'Closure approval pending') {
      filters.push(`service_job_cards.closure_approval_status = 'Pending'`);
    } else {
      filters.push(`service_job_cards.job_final_status = ${add(query.status)}`);
    }
  }
  if (query.tatOverHours) {
    // Same meaning of "finished" as the TAT column (apps/web/src/job-card-tat.js).
    filters.push(
      `service_job_cards.status NOT IN ('Completed', 'Cancelled')
       AND service_job_cards.final_status IS DISTINCT FROM 'Delivered'
       AND service_job_cards.job_final_status NOT IN ('Repair Completed', 'BER', 'Rejected', 'Cancelled')
       AND service_job_cards.created_at < now() - make_interval(hours => ${add(query.tatOverHours)}::int)`,
    );
  }
  if (query.search) {
    const parameter = add(`%${query.search}%`);
    filters.push(
      `(service_job_cards.job_card_reference ILIKE ${parameter} OR appointments.appointment_reference ILIKE ${parameter} OR quotations.quotation_reference ILIKE ${parameter} OR EXISTS (SELECT 1 FROM job_card_quotation_links lk JOIN quotations lq ON lq.id = lk.quotation_id WHERE lk.job_card_id = service_job_cards.id AND lq.quotation_reference ILIKE ${parameter}) OR service_job_cards.customer_name ILIKE ${parameter} OR service_job_cards.customer_contact ILIKE ${parameter} OR service_job_cards.serial_no ILIKE ${parameter})`,
    );
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const from = `FROM service_job_cards ${joins}`;
  const count = await client.query<{ total: string }>(
    `SELECT count(*)::text AS total ${from} ${where}`,
    values,
  );
  const limit = add(query.pageSize);
  const offset = add((query.page - 1) * query.pageSize);
  const result = await client.query<ServiceJobCardRecord>(
    `SELECT ${columns} ${from} ${where}
     ORDER BY service_job_cards.updated_at DESC, service_job_cards.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    values,
  );
  return { items: result.rows, total: Number(count.rows[0].total) };
}

export async function updateServiceJobCardStatus(
  client: PoolClient,
  id: string,
  input: ServiceJobCardStatusUpdateInput,
  profileId: string,
  finalized: boolean,
): Promise<{ jobCard: ServiceJobCardRecord; previousStatus: ServiceJobCardStatus } | null> {
  const current = await client.query<{ status: ServiceJobCardStatus }>(
    'SELECT status FROM service_job_cards WHERE id = $1 FOR UPDATE',
    [id],
  );
  const previousStatus = current.rows[0]?.status;
  if (!previousStatus) return null;
  const result = await client.query<{ id: string }>(
    `UPDATE service_job_cards
     SET status = $2,
         finalized_at = CASE WHEN $4 THEN now() ELSE NULL END,
         finalized_by = CASE WHEN $4 THEN $3::bigint ELSE NULL END,
         updated_by = $3::bigint,
         updated_at = now()
     WHERE id = $1
     RETURNING id`,
    [id, input.status, profileId, finalized],
  );
  const jobCard = await findServiceJobCardById(client, result.rows[0].id);
  if (!jobCard) throw new Error('The updated job card could not be loaded.');
  return { jobCard, previousStatus };
}

/** Closes the job with a final status (Delivered). */
export async function setServiceJobCardFinalStatus(
  client: PoolClient,
  id: string,
  finalStatus: FinalStatus,
): Promise<void> {
  await client.query(
    'UPDATE service_job_cards SET final_status = $2, final_status_at = now() WHERE id = $1',
    [id, finalStatus],
  );
}

/** Sets the job status (the stage the work is in). */
export async function setServiceJobCardJobStatus(
  client: PoolClient,
  id: string,
  jobFinalStatus: JobFinalStatus,
): Promise<void> {
  await client.query('UPDATE service_job_cards SET job_final_status = $2 WHERE id = $1', [
    id,
    jobFinalStatus,
  ]);
}

export async function setServiceJobCardDeliveryDateIfBlank(
  client: PoolClient,
  id: string,
  deliveryDate: string,
): Promise<void> {
  await client.query(
    'UPDATE service_job_cards SET delivery_date = $2 WHERE id = $1 AND delivery_date IS NULL',
    [id, deliveryDate],
  );
}

export async function insertServiceJobCardHistory(
  client: PoolClient,
  jobCardId: string,
  fromStatus: string | null,
  toStatus: string,
  changedBy: string | null,
  reason: string | undefined,
  requestId: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO service_job_card_status_history
       (job_card_id, from_status, to_status, changed_by, reason, request_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text AS id`,
    [jobCardId, fromStatus, toStatus, changedBy, reason ?? null, requestId],
  );
  return result.rows[0]!.id;
}

export async function listServiceJobCardHistory(
  client: PoolClient,
  jobCardId: string,
): Promise<ServiceJobCardStatusHistoryRecord[]> {
  const result = await client.query<ServiceJobCardStatusHistoryRecord>(
    `SELECT id,
            from_status AS "fromStatus",
            to_status AS "toStatus",
            changed_by AS "changedBy",
            reason,
            request_id AS "requestId",
            changed_at AS "changedAt"
     FROM service_job_card_status_history
     WHERE job_card_id = $1
     ORDER BY changed_at ASC, id ASC`,
    [jobCardId],
  );
  return result.rows;
}

export type OpenRecordsForContact = {
  complaints: {
    id: string;
    reference: string;
    status: string;
    submittedAt: Date;
    summary: string;
  }[];
  appointments: { id: string; reference: string; status: string; appointmentDate: string }[];
  walkIns: {
    id: string;
    reference: string;
    status: string;
    createdAt: Date;
    item: string | null;
  }[];
};

/**
 * Open records for the same phone number, so the counter staff can see that a
 * walk-in customer already has a complaint, appointment or walk-in card before
 * a second record is opened for the same repair. Numbers are matched on their
 * last nine digits so +971 / 05x / spaces do not matter.
 */
export async function findOpenRecordsForContact(
  client: PoolClient,
  contact: string,
): Promise<OpenRecordsForContact> {
  const digits = contact.replace(/\D/g, '');
  if (digits.length < 7) return { complaints: [], appointments: [], walkIns: [] };
  const key = digits.slice(-9);
  const norm = (column: string) => `right(regexp_replace(${column}, '[^0-9]', '', 'g'), 9) = $1`;
  const complaints = await client.query(
    `SELECT id::text, complaint_reference AS reference, status, submitted_at AS "submittedAt",
            left(description, 120) AS summary
       FROM complaints
      WHERE ${norm('contact_number')} AND status NOT IN ('Closed', 'Cancelled')
      ORDER BY submitted_at DESC LIMIT 5`,
    [key],
  );
  const appointments = await client.query(
    `SELECT id::text, appointment_reference AS reference, status,
            appointment_date::text AS "appointmentDate"
       FROM appointments
      WHERE ${norm('contact_number')} AND status NOT IN ('Completed', 'Cancelled')
      ORDER BY appointment_date DESC LIMIT 5`,
    [key],
  );
  const walkIns = await client.query(
    `SELECT id::text, job_card_reference AS reference, status, created_at AS "createdAt",
            COALESCE(NULLIF(trim(concat_ws(' ', brand, model_no)), ''), item_description) AS item
       FROM service_job_cards
      WHERE ${norm('customer_contact')} AND status NOT IN ('Completed', 'Cancelled')
      ORDER BY created_at DESC LIMIT 5`,
    [key],
  );
  return {
    complaints: complaints.rows,
    appointments: appointments.rows,
    walkIns: walkIns.rows,
  };
}

const AWAITING_JOB_CARD_WHERE = `appointments.status = 'Completed'
  AND NOT EXISTS (
    SELECT 1 FROM service_job_cards WHERE service_job_cards.appointment_id = appointments.id
  )`;

export type AwaitingJobCardAppointment = {
  appointmentId: string;
  appointmentReference: string;
  complaintId: string | null;
  complaintReference: string | null;
  customerName: string;
  contactNumber: string | null;
  customerType: string | null;
  brand: string | null;
  model: string | null;
  faultDescription: string;
  appointmentDate: string;
  completedAt: string | null;
  technicianName: string | null;
};

/** Completed appointments that have no service job card yet, oldest first. */
export async function listAppointmentsAwaitingJobCard(
  client: PoolClient,
  query: { search?: string; page: number; pageSize: number },
) {
  const values: unknown[] = [];
  let search = '';
  if (query.search) {
    values.push(`%${query.search}%`);
    search = ` AND (appointments.appointment_reference ILIKE $1 OR appointments.customer_name ILIKE $1 OR appointments.contact_number ILIKE $1 OR complaints.complaint_reference ILIKE $1)`;
  }
  const from = `FROM appointments
    LEFT JOIN complaints ON complaints.id = appointments.complaint_id
    LEFT JOIN technicians ON technicians.id = appointments.technician_id`;
  const where = `WHERE ${AWAITING_JOB_CARD_WHERE}${search}`;
  const count = await client.query<{ total: string }>(
    `SELECT count(*)::text AS total ${from} ${where}`,
    values,
  );
  values.push(query.pageSize, (query.page - 1) * query.pageSize);
  const result = await client.query<AwaitingJobCardAppointment>(
    `SELECT appointments.id::text AS "appointmentId",
            appointments.appointment_reference AS "appointmentReference",
            appointments.complaint_id::text AS "complaintId",
            complaints.complaint_reference AS "complaintReference",
            appointments.customer_name AS "customerName",
            appointments.contact_number AS "contactNumber",
            appointments.customer_type AS "customerType",
            appointments.brand AS brand,
            appointments.model AS model,
            appointments.fault_description AS "faultDescription",
            appointments.appointment_date::text AS "appointmentDate",
            appointments.closed_at AS "completedAt",
            technicians.name AS "technicianName"
     ${from} ${where}
     ORDER BY appointments.closed_at ASC NULLS LAST, appointments.id ASC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { items: result.rows, total: Number(count.rows[0].total) };
}

export type JobCardBillingUpdate = {
  finalWarrantyStatus: string | null;
  warrantyOverrideReason: string | null;
  paymentBy: string | null;
  billToChannel: string | null;
  billToOverridden: boolean;
  billingJobType: string | null;
  invoiceDate: string | null;
  paymentMode: string | null;
  paymentReference: string | null;
  // undefined leaves the confirmation untouched; true stamps it; false clears it.
  paymentConfirmed?: boolean;
};

export async function updateServiceJobCardBilling(
  client: PoolClient,
  id: string,
  billing: JobCardBillingUpdate,
  profileId: string,
): Promise<void> {
  await client.query(
    `UPDATE service_job_cards
     SET final_warranty_status = $2, warranty_override_reason = $3, payment_by = $4,
         bill_to_channel = $5, bill_to_overridden = $6, billing_job_type = $7, invoice_date = $8,
         payment_mode = $9, payment_reference = $10,
         payment_confirmed_at = CASE
           WHEN $11::boolean IS NULL THEN payment_confirmed_at
           WHEN $11::boolean THEN COALESCE(payment_confirmed_at, now())
           ELSE NULL END,
         payment_confirmed_by = CASE
           WHEN $11::boolean IS NULL THEN payment_confirmed_by
           WHEN $11::boolean THEN COALESCE(payment_confirmed_by, $12::bigint)
           ELSE NULL END
     WHERE id = $1`,
    [
      id,
      billing.finalWarrantyStatus,
      billing.warrantyOverrideReason,
      billing.paymentBy,
      billing.billToChannel,
      billing.billToOverridden,
      billing.billingJobType,
      billing.invoiceDate,
      billing.paymentMode,
      billing.paymentReference,
      billing.paymentConfirmed ?? null,
      profileId,
    ],
  );
}

/** Records (or clears) that the printed unit sticker is on the unit (migration 105). */
export async function setServiceJobCardStickerAttached(
  client: PoolClient,
  id: string,
  attached: boolean,
  profileId: string,
): Promise<void> {
  await client.query(
    `UPDATE service_job_cards
     SET sticker_attached = $2,
         sticker_attached_at = CASE WHEN $2 THEN now() ELSE NULL END,
         sticker_attached_by = CASE WHEN $2 THEN $3::bigint ELSE NULL END
     WHERE id = $1`,
    [id, attached, profileId],
  );
}

/** Records a closure-approval request or decision (migration 051). */
export async function setServiceJobCardClosureApproval(
  client: PoolClient,
  id: string,
  change:
    | { status: 'Pending'; profileId: string }
    | { status: 'Approved' | 'Declined'; profileId: string; note: string | null },
): Promise<void> {
  if (change.status === 'Pending') {
    await client.query(
      `UPDATE service_job_cards
          SET closure_approval_status = 'Pending', closure_approval_requested_by = $2,
              closure_approval_requested_at = now(), closure_approval_decided_by = NULL,
              closure_approval_decided_at = NULL, closure_approval_note = NULL
        WHERE id = $1`,
      [id, change.profileId],
    );
    return;
  }
  await client.query(
    `UPDATE service_job_cards
        SET closure_approval_status = $2, closure_approval_decided_by = $3,
            closure_approval_decided_at = now(), closure_approval_note = $4
      WHERE id = $1`,
    [id, change.status, change.profileId, change.note],
  );
}

/** Fills a business job card's salesman, sales channel, customer number and sales order
 *  from the B2B Branch / School master, only where they are blank (modification #128).
 *  The same statements run once in migration 052; the importer calls this after a load. */
export async function backfillJobCardSalesLinks(client: PoolClient): Promise<void> {
  for (const statement of SALES_LINK_STATEMENTS) await client.query(statement);
}

const SALES_LINK_STATEMENTS = [
  `UPDATE service_job_cards j
   SET salesman = b.salesman
  FROM b2b_branches b
 WHERE lower(trim(b.branch_name)) = lower(trim(j.b2b_branch_school))
   AND j.customer_type IS DISTINCT FROM 'B2C'
   AND coalesce(trim(j.salesman), '') = ''
   AND coalesce(trim(b.salesman), '') <> ''`,
  `WITH fill AS (
  SELECT j.id,
         COALESCE(
           (SELECT s.sales_channel FROM salesmen s
             WHERE lower(trim(s.name)) = lower(trim(j.salesman)) AND s.sales_channel IS NOT NULL
             LIMIT 1),
           (SELECT b.sales_channel FROM b2b_branches b
             WHERE lower(trim(b.branch_name)) = lower(trim(j.b2b_branch_school))
               AND b.sales_channel IS NOT NULL LIMIT 1)) AS channel
    FROM service_job_cards j
   WHERE j.customer_type IS DISTINCT FROM 'B2C' AND coalesce(trim(j.sales_channel), '') = ''
)
UPDATE service_job_cards j SET sales_channel = fill.channel
  FROM fill WHERE fill.id = j.id AND fill.channel IS NOT NULL`,
  `UPDATE service_job_cards j
   SET customer_number = CASE WHEN coalesce(trim(j.customer_number), '') = ''
                              THEN b.cust_code ELSE j.customer_number END,
       sales_order_number = CASE WHEN coalesce(trim(j.sales_order_number), '') = ''
                                 THEN b.last_sales_order_number ELSE j.sales_order_number END
  FROM b2b_branches b
 WHERE lower(trim(b.branch_name)) = lower(trim(j.b2b_branch_school))
   AND j.customer_type IS DISTINCT FROM 'B2C'
   AND (coalesce(trim(j.customer_number), '') = '' OR coalesce(trim(j.sales_order_number), '') = '')`,
];

// ---- Walk-in visits (migration 112) ----

/** Stamp a freshly created job card with its visit. A repeated (key, unit) pair violates the
 *  unique index, which the caller turns into "return the cards already created". */
export async function setServiceJobCardVisit(
  client: PoolClient,
  id: string,
  visit: { reference: string; unitNo: number; unitCount: number; requestKey: string | null },
): Promise<void> {
  await client.query(
    `UPDATE service_job_cards
        SET visit_reference = $2, visit_unit_no = $3, visit_unit_count = $4, visit_request_key = $5
      WHERE id = $1`,
    [id, visit.reference, visit.unitNo, visit.unitCount, visit.requestKey],
  );
}

export async function listServiceJobCardsByVisitKey(
  client: PoolClient,
  requestKey: string,
): Promise<ServiceJobCardRecord[]> {
  const ids = await client.query<{ id: string }>(
    `SELECT id::text FROM service_job_cards WHERE visit_request_key = $1 ORDER BY visit_unit_no`,
    [requestKey],
  );
  const cards: ServiceJobCardRecord[] = [];
  for (const row of ids.rows) {
    const card = await findServiceJobCardById(client, row.id);
    if (card) cards.push(card);
  }
  return cards;
}

export async function listServiceJobCardsByVisitReference(
  client: PoolClient,
  reference: string,
): Promise<ServiceJobCardRecord[]> {
  const ids = await client.query<{ id: string }>(
    `SELECT id::text FROM service_job_cards WHERE visit_reference = $1 ORDER BY visit_unit_no`,
    [reference],
  );
  const cards: ServiceJobCardRecord[] = [];
  for (const row of ids.rows) {
    const card = await findServiceJobCardById(client, row.id);
    if (card) cards.push(card);
  }
  return cards;
}

/** S/N values that are placeholders, not real serial numbers: never compared. */
const SERIAL_PLACEHOLDERS = new Set([
  'NA',
  'N/A',
  'NIL',
  'NONE',
  'NULL',
  'UNKNOWN',
  'NOSN',
  '-',
  '--',
  '0',
]);

export function normaliseSerial(value: string | null | undefined): string | null {
  const text = String(value ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (text.length < 3 || SERIAL_PLACEHOLDERS.has(text) || /^0+$/.test(text)) return null;
  return text;
}

export interface OpenSerialMatch {
  serial: string;
  jobCardId: string;
  reference: string;
  status: string;
  sourceType: string;
  customerName: string | null;
  item: string | null;
}

/** Open job cards that already hold these serial numbers. A card stops being open when it is
 *  Delivered, BER or Cancelled (the unit has left or will not be repaired). */
export async function findOpenCardsBySerials(
  client: PoolClient,
  serials: string[],
): Promise<OpenSerialMatch[]> {
  const keys = [
    ...new Set(serials.map((value) => normaliseSerial(value)).filter(Boolean)),
  ] as string[];
  if (!keys.length) return [];
  const result = await client.query(
    `SELECT upper(regexp_replace(serial_no, '[[:space:]]', '', 'g')) AS serial, id::text AS "jobCardId",
            job_card_reference AS reference, COALESCE(job_final_status, 'WIP') AS status,
            source_type AS "sourceType", customer_name AS "customerName",
            COALESCE(NULLIF(trim(concat_ws(' ', brand, model_no)), ''), item_description) AS item
       FROM service_job_cards
      WHERE serial_no IS NOT NULL
        AND upper(regexp_replace(serial_no, '[[:space:]]', '', 'g')) = ANY($1::text[])
        AND final_status IS DISTINCT FROM 'Delivered'
        AND COALESCE(job_final_status, 'WIP') NOT IN ('BER', 'Cancelled')
      ORDER BY created_at DESC`,
    [keys],
  );
  return result.rows;
}

/** Open appointments and complaints that mention one of these serial numbers (information only). */
export async function findOpenOtherRecordsBySerials(
  client: PoolClient,
  serials: string[],
): Promise<
  { serial: string; kind: 'Appointment' | 'Complaint'; reference: string; status: string }[]
> {
  const keys = [
    ...new Set(serials.map((value) => normaliseSerial(value)).filter(Boolean)),
  ] as string[];
  if (!keys.length) return [];
  const appointments = await client.query(
    `SELECT upper(regexp_replace(serial_no, '[[:space:]]', '', 'g')) AS serial, 'Appointment' AS kind,
            appointment_reference AS reference, status
       FROM appointments
      WHERE serial_no IS NOT NULL
        AND upper(regexp_replace(serial_no, '[[:space:]]', '', 'g')) = ANY($1::text[])
        AND status NOT IN ('Completed', 'Cancelled')`,
    [keys],
  );
  const complaints = await client.query(
    `SELECT upper(regexp_replace(serial_or_item_code, '[[:space:]]', '', 'g')) AS serial, 'Complaint' AS kind,
            complaint_reference AS reference, status
       FROM complaints
      WHERE serial_or_item_code IS NOT NULL
        AND upper(regexp_replace(serial_or_item_code, '[[:space:]]', '', 'g')) = ANY($1::text[])
        AND status NOT IN ('Closed', 'Cancelled')`,
    [keys],
  );
  return [...appointments.rows, ...complaints.rows];
}

/** Link a job card to the quotation raised for it (one quotation per job card). */
export async function insertJobCardQuotationLink(
  client: PoolClient,
  jobCardId: string,
  quotationId: string,
  profileId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO job_card_quotation_links (job_card_id, quotation_id, created_by)
     VALUES ($1, $2, $3)`,
    [jobCardId, quotationId, profileId],
  );
}

export async function findJobCardLinkedToQuotation(
  client: PoolClient,
  quotationId: string,
): Promise<{ jobCardId: string; jobCardReference: string; jobFinalStatus: string } | null> {
  const result = await client.query<{
    jobCardId: string;
    jobCardReference: string;
    jobFinalStatus: string;
  }>(
    `SELECT j.id::text AS "jobCardId", j.job_card_reference AS "jobCardReference",
            j.job_final_status AS "jobFinalStatus"
       FROM job_card_quotation_links l
       JOIN service_job_cards j ON j.id = l.job_card_id
      WHERE l.quotation_id = $1`,
    [quotationId],
  );
  return result.rows[0] ?? null;
}

export async function findJobCardLink(
  client: PoolClient,
  jobCardId: string,
): Promise<{ quotationId: string } | null> {
  const result = await client.query<{ quotationId: string }>(
    `SELECT quotation_id::text AS "quotationId" FROM job_card_quotation_links WHERE job_card_id = $1`,
    [jobCardId],
  );
  return result.rows[0] ?? null;
}

/** Walk-in collection follow-up and the status remark. Undefined leaves a value as it is. */
export async function setServiceJobCardFollowUp(
  client: PoolClient,
  id: string,
  input: {
    contactedOn?: string | null;
    contactedBy?: string | null;
    statusRemark?: string | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE service_job_cards
        SET customer_contacted_on = CASE WHEN $2::boolean THEN $3::date ELSE customer_contacted_on END,
            customer_contacted_by = CASE WHEN $2::boolean THEN $4::text ELSE customer_contacted_by END,
            status_remark = CASE WHEN $5::boolean THEN $6::text ELSE status_remark END
      WHERE id = $1`,
    [
      id,
      input.contactedOn !== undefined,
      input.contactedOn ?? null,
      input.contactedBy ?? null,
      input.statusRemark !== undefined,
      input.statusRemark ?? null,
    ],
  );
}
