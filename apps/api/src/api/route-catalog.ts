import type { Express, RequestHandler } from 'express';
import type { Pool } from 'pg';
import { createDbPool } from '../../../../packages/db/src/client.js';
import {
  ensureLocalAdminProfile,
  ensureLocalProfile,
  updateProfileAccessByEmail,
} from '../../../../packages/db/src/profiles.js';
import { problem } from './problem.js';
import type { AuthUser, LocalAuth } from '../auth/local-auth.js';
import {
  createApplicationAuth,
  withEffectivePermissions,
  type ApplicationAuth,
} from '../auth/application-auth.js';
import { createComplaintHandlers } from '../complaints/routes.js';
import { createComplaintService } from '../complaints/service.js';
import { createLocalComplaintRateLimiter } from '../complaints/rate-limit.js';
import { createCustomerHandlers } from '../customers/routes.js';
import { createCustomerService } from '../customers/service.js';
import { createBranchHandlers } from '../branches/routes.js';
import { createBranchService } from '../branches/service.js';
import { createTechnicianHandlers } from '../technicians/routes.js';
import { createTechnicianService } from '../technicians/service.js';
import { createSalesmanHandlers } from '../salesmen/routes.js';
import { createSalesmanService } from '../salesmen/service.js';
import { createCategoryMappingHandlers } from '../category-mappings/routes.js';
import { createFormLayoutHandlers } from '../form-layouts/routes.js';
import { createFormLayoutService } from '../form-layouts/service.js';
import { createServiceTypeHandlers } from '../service-types/routes.js';
import { createNotificationHandlers } from '../notifications/routes.js';
import { createNotificationService } from '../notifications/service.js';
import { createServiceTypeService } from '../service-types/service.js';
import { createCategoryMappingService } from '../category-mappings/service.js';
import { createDiJobHandlers } from '../dandi-jobs/routes.js';
import { createDiJobService } from '../dandi-jobs/jobs-service.js';
import { createSalesmanAliasHandlers } from '../salesman-aliases/routes.js';
import { createSalesmanAliasService } from '../salesman-aliases/service.js';
import { createSalesChannelHandlers } from '../sales-channels/routes.js';
import { createSalesChannelService } from '../sales-channels/service.js';
import { createInvoiceHandlers } from '../invoices/routes.js';
import { createInvoiceService } from '../invoices/service.js';
import { createAppointmentHandlers } from '../appointments/routes.js';
import { createAppointmentService } from '../appointments/service.js';
import { createScheduleHandlers } from '../schedules/routes.js';
import { createScheduleService } from '../schedules/service.js';
import { createServiceJobCardHandlers } from '../job-cards/routes.js';
import { createServiceJobCardService } from '../job-cards/service.js';
import { createQuotationHandlers } from '../quotations/routes.js';
import { createQuotationService } from '../quotations/service.js';
import { createInspectionHandlers } from '../inspections/routes.js';
import { createInspectionService } from '../inspections/service.js';
import { createVasSaleHandlers } from '../vas-sales/routes.js';
import { createVasSaleService } from '../vas-sales/service.js';
import { createAmcContractHandlers } from '../amc-contracts/routes.js';
import { createAmcContractService } from '../amc-contracts/service.js';
import { createRateCardSaleHandlers } from '../rate-card-sales/routes.js';
import { createRateCardSaleService } from '../rate-card-sales/service.js';
import { createAiHandlers } from '../ai/routes.js';
import { createAiService } from '../ai/service.js';
import { createThomsonSaleHandlers } from '../thomson-sales/routes.js';
import { createThomsonSaleService } from '../thomson-sales/service.js';
import { createDailyListHandlers } from '../daily-list/routes.js';
import { createDailyListService } from '../daily-list/service.js';
import { createRoleHandlers } from '../roles/routes.js';
import { createRoleService } from '../roles/service.js';
import { createAuditHandlers } from '../audit/routes.js';
import { createChangelogHandlers } from '../changelog/routes.js';
import { createAuditService } from '../audit/service.js';
import { recordAuthEvent } from '../audit/record.js';
import { createRateCardViewHandlers } from '../rate-card-view/routes.js';
import { createRateCardViewService } from '../rate-card-view/service.js';
import { createB2bMasterHandlers } from '../b2b-master/routes.js';
import { createB2bMasterService } from '../b2b-master/service.js';
import { createStockMasterHandlers } from '../stock-master/routes.js';
import { createStockMasterService } from '../stock-master/service.js';
import { createReportHandlers } from '../reports/routes.js';
import { createReportService } from '../reports/service.js';
import { createBudgetVarianceHandlers } from '../budget-variance/routes.js';
import { createBudgetVarianceService } from '../budget-variance/service.js';
import { createRevenueDashboardHandlers } from '../revenue-dashboard/routes.js';
import { createRevenueDashboardService } from '../revenue-dashboard/service.js';
import { createAttachmentHandlers } from '../attachments/routes.js';
import { createAttachmentService } from '../attachments/service.js';
import { createWarrantyApprovalHandlers } from '../warranty-approvals/routes.js';
import { createWarrantyApprovalService } from '../warranty-approvals/service.js';
import { createDashboardHandlers } from '../dashboard/routes.js';
import { createDashboardService } from '../dashboard/service.js';
import { createPricingConfigHandlers } from '../pricing-config/routes.js';
import { createChatHandlers } from '../chat/routes.js';
import { createUserNoteHandlers } from '../user-notes/routes.js';
import { createChatService } from '../chat/service.js';
import { createLeaveHandlers } from '../staff-leave/routes.js';
import { createLeaveService } from '../staff-leave/service.js';
import { createPettyCashHandlers } from '../petty-cash/routes.js';
import { createPettyCashService } from '../petty-cash/service.js';
import { createFleetHandlers } from '../fleet/routes.js';
import { createFleetService } from '../fleet/service.js';
import { createQuotationLinkHandlers } from '../quotation-links/routes.js';
import { createQuotationLinkService } from '../quotation-links/service.js';
import { createRoiHandlers } from '../roi-tasks/routes.js';
import { createRoiService } from '../roi-tasks/service.js';
import { createPricingConfigService } from '../pricing-config/service.js';

export type RouteDefinition = {
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  path: string;
  operationId: string;
  tags: string[];
  summary: string;
  security?: 'bearerAuth' | 'optionalBearerAuth';
  requestBody?:
    | 'bootstrap'
    | 'login'
    | 'staffUser'
    | 'updateStaffUser'
    | 'changePassword'
    | 'rolePermissions'
    | 'createRole'
    | 'renameRole'
    | 'budgetVarianceConfig'
    | 'leave'
    | 'petty'
    | 'fleet'
    | 'roiTask'
    | 'chat'
    | 'aiAsk'
    | 'roiSettings'
    | 'roiReport'
    | 'roiImport'
    | 'budgetVersionCreate'
    | 'budgetVersionUpdate'
    | 'publicComplaint'
    | 'complaintNotes'
    | 'complaintStatus'
    | 'b2bBranchLink'
    | 'customer'
    | 'branch'
    | 'technician'
    | 'availability'
    | 'salesman'
    | 'salesChannel'
    | 'categoryMapping'
    | 'serviceTypeResolve'
    | 'formLayout'
    | 'diJob'
    | 'diPriceNote'
    | 'diSettings'
    | 'salesmanAlias'
    | 'billingRule'
    | 'taxInvoiceIssue'
    | 'taxInvoiceUpdate'
    | 'appointment'
    | 'appointmentVisit'
    | 'appointmentVisitDraft'
    | 'appointmentAssignment'
    | 'appointmentMessage'
    | 'appointmentSchedule'
    | 'appointmentStatus'
    | 'draftSchedule'
    | 'serviceJobCardCreate'
    | 'walkInVisitCreate'
    | 'walkInSerialCheck'
    | 'walkInSettingsBody'
    | 'tatSettingsBody'
    | 'tatMigratedBody'
    | 'userNoteBody'
    | 'serviceJobCardUpdate'
    | 'serviceJobCardStatus'
    | 'serviceJobCardClosureDecision'
    | 'quotation'
    | 'inspection'
    | 'vasSale'
    | 'amcContract'
    | 'amcContractStatus'
    | 'rateCardSale'
    | 'thomsonSale'
    | 'aiSettings'
    | 'aiAdvice'
    | 'aiChat'
    | 'thomsonSaleStatus'
    | 'thomsonSaleRevise'
    | 'warrantyApprovalCreate'
    | 'warrantyApprovalDecision'
    | 'warrantyApprovalManualDecision';
  parameters?: object[];
  responseContentType?: string;
  responses: number[];
  handlers: RequestHandler[];
};

const appVersion = '0.1.0';

const paginationParameters: object[] = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  {
    name: 'pageSize',
    in: 'query',
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
  },
];

const revenueFilterParameters: object[] = [
  ...[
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
  ].map((name) => ({ name, in: 'query', schema: { type: 'string', maxLength: 200 } })),
  {
    name: 'exception',
    in: 'query',
    schema: {
      type: 'string',
      enum: [
        'billingReview',
        'channelReview',
        'costReview',
        'zeroRevenue',
        'unmatchedOrder',
        'noCustomer',
      ],
    },
  },
  { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
];

const revenueDimensionEnum = [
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
];

const appointmentListParameters: object[] = [
  ...paginationParameters,
  { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
  { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
  { name: 'technicianId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
  { name: 'branchId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
  { name: 'complaintId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
  {
    name: 'status',
    in: 'query',
    schema: { type: 'string', enum: ['Scheduled', 'In Progress', 'Completed', 'Cancelled'] },
  },
  { name: 'region', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 120 } },
  { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
  {
    name: 'tat',
    in: 'query',
    description: 'Open appointments booked more than 72 hours, 5 days or 7 days ago',
    schema: { type: 'string', enum: ['over72', 'over120', 'over168'] },
  },
];

function providerUnavailable(response: Parameters<RequestHandler>[1]): void {
  problem(
    response,
    501,
    'auth-provider-not-configured',
    'Authentication provider not configured',
    'The configured authentication provider is not available in this environment.',
  );
}

function localBootstrapUnavailable(response: Parameters<RequestHandler>[1]): void {
  problem(
    response,
    501,
    'auth-provider-not-configured',
    'Authentication provider not configured',
    'Local bootstrap is unavailable; configure the production authentication provider.',
  );
}

// pool defaults to a fresh connection built from DATABASE_URL when the
// caller doesn't already have one to share (see tests/openapi.test.ts,
// which only needs the route shapes, not a live database) -- apps/api/src
// /app.ts passes its own shared pool explicitly so Team logins
// (auth/local-auth.ts) and every other pool-backed service here reuse the
// same connection pool instead of opening a second one.
export function createRouteCatalog(
  localAuth: LocalAuth | null,
  pool: Pool | null = process.env.DATABASE_URL ? createDbPool(process.env.DATABASE_URL) : null,
): RouteDefinition[] {
  const requireAnyPermission = pool
    ? createApplicationAuth(pool, localAuth).requireAnyPermission
    : (_permissions: string[]) =>
        (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
          providerUnavailable(response);
        };
  const requirePermission = pool
    ? createApplicationAuth(pool, localAuth).requirePermission
    : (_permission: string) =>
        (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
          providerUnavailable(response);
        };
  const unavailableHandlers = (names: string[]): Record<string, RequestHandler[]> =>
    Object.fromEntries(
      names.map((name) => [
        name,
        [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      ]),
    );
  const complaintHandlers = pool
    ? createComplaintHandlers(
        createComplaintService(pool),
        requirePermission,
        createLocalComplaintRateLimiter(),
        requireAnyPermission,
      )
    : {
        submit: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        submitStaff: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        notes: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        status: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        searchB2bBranches: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        getB2bBranch: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
        linkB2bBranch: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) => {
            providerUnavailable(response);
          },
        ],
      };
  const customerHandlers = pool
    ? createCustomerHandlers(createCustomerService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const branchHandlers = pool
    ? createBranchHandlers(createBranchService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const technicianHandlers = pool
    ? createTechnicianHandlers(createTechnicianService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        availability: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const salesmanHandlers = pool
    ? createSalesmanHandlers(createSalesmanService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const notificationHandlers: Record<string, RequestHandler[]> = pool
    ? createNotificationHandlers(
        createNotificationService(pool),
        createApplicationAuth(pool, localAuth).requireSignedIn,
      )
    : Object.fromEntries(
        ['list', 'clear', 'subscribe', 'unsubscribe', 'status'].map((name) => [
          name,
          [
            (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
              providerUnavailable(response),
          ],
        ]),
      );
  const serviceTypeHandlers = pool
    ? createServiceTypeHandlers(
        createServiceTypeService(pool),
        requirePermission,
        createApplicationAuth(pool, localAuth).requireSignedIn,
        async (auth) => [
          ...(await createPettyCashService(pool).bellItems(auth)),
          ...(await createQuotationLinkService(pool).bellItems(auth)),
        ],
      )
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        resolve: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        reapplyPreview: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        reapplyApply: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        cleanupPreview: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        cleanupApply: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        lookup: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        notifications: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const formLayoutHandlers = pool
    ? createFormLayoutHandlers(
        createFormLayoutService(pool),
        requirePermission,
        createApplicationAuth(pool, localAuth).requireSignedIn,
      )
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        set: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const categoryMappingHandlers = pool
    ? createCategoryMappingHandlers(createCategoryMappingService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const aliasHandlers = pool
    ? createSalesmanAliasHandlers(createSalesmanAliasService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        remove: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const diJobHandlerKeys = [
    'options',
    'customers',
    'items',
    'price',
    'list',
    'get',
    'create',
    'update',
    'complete',
    'cancel',
    'reopen',
    'compare',
    'workedExample',
    'prefillFromWorkbook',
    'updateSettings',
    'transportRules',
    'saveTransportRules',
  ] as const;
  const diJobHandlers: Record<(typeof diJobHandlerKeys)[number], RequestHandler[]> = pool
    ? (createDiJobHandlers(createDiJobService(pool), requirePermission, (response, permission) => {
        const auth = response.locals.auth as ApplicationAuth;
        return auth.permissions.includes('*') || auth.permissions.includes(permission);
      }) as Record<(typeof diJobHandlerKeys)[number], RequestHandler[]>)
    : (Object.fromEntries(
        diJobHandlerKeys.map((key) => [
          key,
          [
            (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
              providerUnavailable(response),
          ],
        ]),
      ) as unknown as Record<(typeof diJobHandlerKeys)[number], RequestHandler[]>);
  const salesChannelHandlers = pool
    ? createSalesChannelHandlers(createSalesChannelService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const invoiceHandlers = pool
    ? createInvoiceHandlers(createInvoiceService(pool), requirePermission, requireAnyPermission)
    : {
        ledger: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        exportLedger: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        summary: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        listRules: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        createRule: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        updateRule: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        issue: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const appointmentHandlers = pool
    ? createAppointmentHandlers(createAppointmentService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        history: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        ics: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        messages: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        prepareMessage: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        assignment: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        status: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        schedule: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const serviceJobCardHandlers = pool
    ? createServiceJobCardHandlers(createServiceJobCardService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        prefill: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        prefillFromQuotation: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        createFromQuotation: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        byQuotation: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        updateContent: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        linkQuotation: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        changeToOutWarranty: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        saveFollowUp: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInCreate: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        awaiting: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInContactCheck: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInVisitCreate: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInSerialCheck: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatSettings: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatSettingsSave: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatMigratedGroups: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatMigratedPreview: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatMigratedApply: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatMigratedUndo: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        tatAudit: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInSettings: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        walkInSettingsSave: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        visitCards: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        byAppointment: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        history: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        status: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const quotationHandlers = pool
    ? createQuotationHandlers(createQuotationService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const inspectionHandlers = pool
    ? createInspectionHandlers(createInspectionService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const vasSaleHandlers = pool
    ? createVasSaleHandlers(createVasSaleService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const amcContractHandlers = pool
    ? createAmcContractHandlers(createAmcContractService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        setStatus: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const rateCardSaleHandlers = pool
    ? createRateCardSaleHandlers(createRateCardSaleService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const thomsonSaleHandlers = pool
    ? createThomsonSaleHandlers(createThomsonSaleService(pool), requirePermission)
    : {
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        setStatus: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        revise: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        revisions: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const aiHandlers = pool
    ? createAiHandlers(createAiService(pool), requirePermission)
    : unavailableHandlers(['get', 'save', 'test', 'status', 'advice', 'chat', 'ask']);
  const auditHandlers = pool
    ? createAuditHandlers(createAuditService(pool), requirePermission)
    : unavailableHandlers(['list', 'filters']);
  const changelogHandlers = createChangelogHandlers(requirePermission);
  const dailyListHandlers = pool
    ? createDailyListHandlers(createDailyListService(pool), requirePermission)
    : unavailableHandlers(['list']);
  const roleHandlers = pool
    ? createRoleHandlers(createRoleService(pool), requirePermission)
    : unavailableHandlers(['matrix', 'update', 'create', 'rename', 'remove']);
  const rateCardViewHandlers = pool
    ? createRateCardViewHandlers(createRateCardViewService(pool), requirePermission)
    : unavailableHandlers(['view']);
  const stockMasterHandlers = pool
    ? createStockMasterHandlers(
        createStockMasterService(pool),
        requirePermission,
        requireAnyPermission,
      )
    : unavailableHandlers(['upload', 'download', 'status', 'search', 'facets']);
  const b2bMasterHandlers = pool
    ? createB2bMasterHandlers(createB2bMasterService(pool), requirePermission)
    : unavailableHandlers(['upload', 'download', 'status']);
  const reportHandlers = pool
    ? createReportHandlers(createReportService(pool), requirePermission)
    : unavailableHandlers(['types', 'preview', 'download']);
  const budgetVarianceHandlers = pool
    ? createBudgetVarianceHandlers(createBudgetVarianceService(pool), requirePermission)
    : unavailableHandlers([
        'config',
        'saveConfig',
        'variance',
        'createVersion',
        'version',
        'updateVersion',
      ]);
  const userNoteHandlers = pool
    ? createUserNoteHandlers(pool, createApplicationAuth(pool, localAuth).requireSignedIn)
    : unavailableHandlers(['get', 'save']);
  const chatHandlers = pool
    ? createChatHandlers(createChatService(pool), requirePermission)
    : unavailableHandlers([
        'people',
        'conversations',
        'summary',
        'open',
        'details',
        'messages',
        'send',
        'read',
        'answer',
        'pins',
        'edit',
        'remove',
        'react',
        'pin',
        'search',
        'upload',
        'download',
        'stream',
        'presence',
        'typing',
        'reads',
        'settings',
        'updateSettings',
        'pushSubscribe',
        'pushUnsubscribe',
        'mute',
        'addMembers',
        'leave',
      ]);
  const pettyHandlers = pool
    ? createPettyCashHandlers(createPettyCashService(pool), requirePermission, requireAnyPermission)
    : unavailableHandlers([
        'overview',
        'xlsx',
        'createExpense',
        'updateExpense',
        'removeExpense',
        'voucherAction',
        'uploadScan',
        'downloadFile',
        'downloadScan',
        'settings',
        'saveSettings',
      ]);
  const fleetHandlers = pool
    ? createFleetHandlers(createFleetService(pool), requirePermission, requireAnyPermission)
    : unavailableHandlers([
        'overview',
        'vehicle',
        'createVehicle',
        'updateVehicle',
        'createService',
        'updateService',
        'removeService',
        'uploadDocument',
        'removeDocument',
        'downloadDocument',
        'drivers',
        'createDriver',
        'updateDriver',
        'createChange',
        'removeChange',
        'fines',
        'createFine',
        'confirmFine',
        'payFine',
        'removeFine',
        'downloadFineFile',
        'checkList',
        'createCheck',
        'removeCheck',
        'downloadCheckFile',
        'exportFleet',
        'servicePlans',
        'savePlan',
        'saveIntervals',
      ]);
  const quotationLinkHandlers = pool
    ? createQuotationLinkHandlers(
        createQuotationLinkService(pool),
        requirePermission,
        requireAnyPermission,
      )
    : unavailableHandlers([
        'overview',
        'state',
        'pickJobs',
        'suggestions',
        'createFromJobs',
        'jobCharges',
        'linkJob',
        'unlinkJob',
        'noJob',
        'setSwitch',
        'log',
      ]);
  const leaveHandlers = pool
    ? createLeaveHandlers(createLeaveService(pool), requirePermission, requireAnyPermission)
    : unavailableHandlers([
        'planner',
        'plannerXlsx',
        'check',
        'create',
        'update',
        'staff',
        'staffCreate',
        'staffUpdate',
        'limits',
      ]);
  const roiHandlers = pool
    ? createRoiHandlers(createRoiService(pool), requirePermission)
    : unavailableHandlers([
        'list',
        'create',
        'update',
        'remove',
        'settings',
        'saveSettings',
        'reports',
        'logReport',
        'blocks',
        'importPreview',
        'importTasks',
      ]);
  const revenueDashboardHandlers = pool
    ? createRevenueDashboardHandlers(
        createRevenueDashboardService(pool),
        requirePermission,
        requireAnyPermission,
      )
    : {
        importWorkbook: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        downloadBatch: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        batches: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        summary: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        lpoPending: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        invoiceCheck: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        lpoPendingDetail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        lpoPendingByMonth: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        lines: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        budget: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        group: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        matrix: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        exceptions: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        activity: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        getDisplay: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        saveDisplay: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        exportWorkbook: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        exportView: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        logic: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        logicInvoices: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        salespersonTransport: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        salespersonTransportExport: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        logicExample: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        transportRules: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        saveTransportRules: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const attachmentHandlers = pool
    ? createAttachmentHandlers(createAttachmentService(pool), requirePermission)
    : {
        upload: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        download: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        remove: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const warrantyApprovalHandlers = pool
    ? createWarrantyApprovalHandlers(createWarrantyApprovalService(pool), requirePermission)
    : {
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        publicDetail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        recordDecision: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        decide: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const dashboardHandlers = pool
    ? createDashboardHandlers(createDashboardService(pool), requirePermission)
    : {
        summary: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        board: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const scheduleHandlers = pool
    ? createScheduleHandlers(createScheduleService(pool), requirePermission)
    : {
        awaiting: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        list: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        create: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        detail: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        update: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        promote: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        cancel: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const pricingConfigHandlers = pool
    ? createPricingConfigHandlers(
        createPricingConfigService(pool),
        requirePermission,
        requireAnyPermission,
      )
    : {
        fridgeLogic: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        get: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        save: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        reset: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        history: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
        restore: [
          (_request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) =>
            providerUnavailable(response),
        ],
      };
  const routes: RouteDefinition[] = [
    {
      method: 'get',
      path: '/api',
      operationId: 'getApiInfo',
      tags: ['System'],
      summary: 'Get API metadata',
      responses: [200],
      handlers: [
        (_request, response) => {
          response.json({
            name: "Jacky's Service Portal API",
            version: appVersion,
            status: 'ok',
            environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
            capabilities: ['health', 'auth'],
          });
        },
      ],
    },
    {
      method: 'get',
      path: '/health',
      operationId: 'getHealth',
      tags: ['System'],
      summary: 'Check service health',
      responses: [200],
      handlers: [
        (_request, response) => {
          response.json({
            status: 'ok',
            service: 'jackys-service-portal',
            version: appVersion,
            timestamp: new Date().toISOString(),
          });
        },
      ],
    },
    {
      method: 'get',
      path: '/api/health',
      operationId: 'getApiHealth',
      tags: ['System'],
      summary: 'Check API health',
      responses: [200],
      handlers: [
        (_request, response) => {
          response.json({
            status: 'ok',
            service: 'jackys-service-portal',
            version: appVersion,
            timestamp: new Date().toISOString(),
          });
        },
      ],
    },
    {
      method: 'post',
      path: '/api/auth/bootstrap',
      operationId: 'bootstrapAuth',
      tags: ['Authentication'],
      summary: 'Create the one-time local development administrator',
      requestBody: 'bootstrap',
      responses: [201, 400, 401, 409, 501],
      handlers: [
        async (request, response, next) => {
          if (!localAuth) {
            localBootstrapUnavailable(response);
            return;
          }
          try {
            const result = await localAuth.bootstrap(request.body);
            if (result.kind === 'invalid-token') {
              problem(
                response,
                401,
                'invalid-bootstrap-token',
                'Unauthorized',
                'The bootstrap token is invalid.',
              );
              return;
            }
            if (result.kind === 'unavailable') {
              problem(
                response,
                409,
                'bootstrap-unavailable',
                'Bootstrap unavailable',
                'An administrator account already exists for this installation. Bootstrap can only be used once, ever -- sign in with that account instead.',
              );
              return;
            }
            if (pool) {
              await ensureLocalAdminProfile(pool, result.user.email, result.user.name);
            }
            response.status(201).json({
              token: result.token,
              user: await withEffectivePermissions(pool, result.user),
            });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'post',
      path: '/api/auth/login',
      operationId: 'loginAuth',
      tags: ['Authentication'],
      summary: 'Create a local development session',
      requestBody: 'login',
      responses: [200, 400, 401, 501],
      handlers: [
        async (request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          try {
            const result = await localAuth.login(request.body);
            if (result.kind === 'invalid-credentials') {
              const attempted = (request.body as { email?: unknown } | undefined)?.email;
              await recordAuthEvent(pool, {
                action: 'auth.login_failed',
                metadata: { email: typeof attempted === 'string' ? attempted.slice(0, 200) : null },
                requestId: request.header('x-request-id') ?? undefined,
              });
              problem(
                response,
                401,
                'invalid-credentials',
                'Unauthorized',
                'The email or password is incorrect.',
              );
              return;
            }
            await recordAuthEvent(pool, {
              action: 'auth.login',
              actorEmail: result.user.email,
              requestId: request.header('x-request-id') ?? undefined,
            });
            response.json({
              token: result.token,
              user: await withEffectivePermissions(pool, result.user),
            });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'post',
      path: '/api/auth/users',
      operationId: 'createStaffUser',
      tags: ['Authentication'],
      summary:
        'Add another local-auth user (admin only, so a teammate can test with their own login)',
      security: 'bearerAuth',
      requestBody: 'staffUser',
      responses: [201, 400, 401, 403, 409, 501],
      handlers: [
        requirePermission('admin.users'),
        async (request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          try {
            const result = await localAuth.createUser(request.body);
            if (result.kind === 'email-taken') {
              problem(
                response,
                409,
                'email-taken',
                'Email already in use',
                'A local user with that email already exists.',
              );
              return;
            }
            if (result.kind === 'unknown-role') {
              problem(response, 400, 'unknown-role', 'Bad Request', 'Choose an existing role.');
              return;
            }
            if (pool) {
              await ensureLocalProfile(pool, result.user.email, result.user.name, result.user.role);
            }
            await recordAuthEvent(pool, {
              action: 'auth.user_created',
              actorProfileId: (response.locals.auth as ApplicationAuth).profileId,
              metadata: {
                email: result.user.email,
                name: result.user.name,
                role: result.user.role,
              },
              requestId: request.header('x-request-id') ?? undefined,
            });
            response.status(201).json({ user: result.user });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'get',
      path: '/api/auth/users',
      operationId: 'listStaffUsers',
      tags: ['Authentication'],
      summary: 'List the local-auth users created for this running server (admin only)',
      security: 'bearerAuth',
      responses: [200, 401, 403, 501],
      handlers: [
        requirePermission('admin.users'),
        async (_request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          try {
            response.json({ users: await localAuth.listUsers() });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'patch',
      path: '/api/auth/users/{id}',
      operationId: 'updateStaffUser',
      tags: ['Authentication'],
      summary:
        "Change a teammate's role and/or turn their login on or off (admin only, see modification.md #13)",
      security: 'bearerAuth',
      requestBody: 'updateStaffUser',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: [200, 400, 401, 403, 404, 409, 501],
      handlers: [
        requirePermission('admin.users'),
        async (request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          const auth = response.locals.auth as ApplicationAuth;
          const targetId = String(request.params.id);
          if (targetId === auth.subject) {
            problem(
              response,
              409,
              'cannot-modify-self',
              'Conflict',
              'You cannot change your own role or active status here.',
            );
            return;
          }
          try {
            const result = await localAuth.updateUser(targetId, request.body);
            if (result.kind === 'unknown-role') {
              problem(response, 400, 'unknown-role', 'Bad Request', 'Choose an existing role.');
              return;
            }
            if (result.kind === 'not-found') {
              problem(
                response,
                404,
                'not-found',
                'Not Found',
                'That teammate login was not found.',
              );
              return;
            }
            const parsedBody = request.body as {
              role?: string;
              active?: boolean;
              password?: string;
            };
            if (pool) {
              await updateProfileAccessByEmail(pool, result.user.email, {
                active: parsedBody.active,
                roleCode: parsedBody.role,
              });
            }
            if (result.passwordReset) {
              await recordAuthEvent(pool, {
                action: 'auth.password_reset',
                actorProfileId: auth.profileId,
                metadata: { email: result.user.email },
                requestId: request.header('x-request-id') ?? undefined,
              });
            }
            if (parsedBody.role !== undefined || parsedBody.active !== undefined) {
              await recordAuthEvent(pool, {
                action: 'auth.user_updated',
                actorProfileId: auth.profileId,
                metadata: {
                  email: result.user.email,
                  ...(parsedBody.role !== undefined ? { role: parsedBody.role } : {}),
                  ...(parsedBody.active !== undefined ? { active: parsedBody.active } : {}),
                },
                requestId: request.header('x-request-id') ?? undefined,
              });
            }
            response.json({ user: result.user });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'get',
      path: '/api/auth/me',
      operationId: 'getCurrentUser',
      tags: ['Authentication'],
      summary: 'Get the authenticated user',
      security: 'bearerAuth',
      responses: [200, 401, 501],
      handlers: [
        async (request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          await localAuth.requireAuth(request, response, next);
        },
        async (_request, response, next) => {
          try {
            response.json({
              user: await withEffectivePermissions(pool, response.locals.auth.user as AuthUser),
            });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'post',
      path: '/api/auth/change-password',
      operationId: 'changeOwnPassword',
      tags: ['Authentication'],
      summary: 'Choose a new password for the signed-in user (also clears a forced change)',
      security: 'bearerAuth',
      requestBody: 'changePassword',
      responses: [200, 400, 401, 403, 501],
      handlers: [
        async (request, response, next) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          await localAuth.requireAuth(request, response, next);
        },
        async (request, response, next) => {
          try {
            const { token, user } = response.locals.auth as { token: string; user: AuthUser };
            const result = await localAuth!.changePassword(user.id, token, request.body);
            if (result.kind === 'wrong-current') {
              problem(
                response,
                403,
                'wrong-current-password',
                'Forbidden',
                'The current password is incorrect.',
              );
              return;
            }
            if (result.kind === 'same-password') {
              problem(
                response,
                400,
                'same-password',
                'Bad Request',
                'Choose a password different from the current one.',
              );
              return;
            }
            if (result.kind === 'not-found') {
              problem(response, 401, 'unauthorized', 'Unauthorized', 'Sign in again.');
              return;
            }
            await recordAuthEvent(pool, {
              action: 'auth.password_changed',
              actorEmail: result.user.email,
              metadata: { email: result.user.email },
              requestId: request.header('x-request-id') ?? undefined,
            });
            response.json({ user: await withEffectivePermissions(pool, result.user) });
          } catch (error) {
            next(error);
          }
        },
      ],
    },
    {
      method: 'get',
      path: '/api/role-matrix',
      operationId: 'getRoleMatrix',
      tags: ['Authentication'],
      summary: 'Which permissions each role carries (admin only)',
      security: 'bearerAuth',
      responses: [200, 401, 403, 500],
      handlers: roleHandlers.matrix,
    },
    {
      method: 'put',
      path: '/api/role-matrix/{role}',
      operationId: 'setRolePermissions',
      tags: ['Authentication'],
      summary: "Replace one role's permissions (admin only; the admin role is fixed)",
      security: 'bearerAuth',
      requestBody: 'rolePermissions',
      parameters: [{ name: 'role', in: 'path', required: true, schema: { type: 'string' } }],
      responses: [200, 400, 401, 403, 404, 409, 500],
      handlers: roleHandlers.update,
    },
    {
      method: 'post',
      path: '/api/role-matrix',
      operationId: 'createRole',
      tags: ['Authentication'],
      summary: "Create a custom role, optionally copying another role's permissions (admin only)",
      security: 'bearerAuth',
      requestBody: 'createRole',
      responses: [201, 400, 401, 403, 404, 409, 500],
      handlers: roleHandlers.create,
    },
    {
      method: 'patch',
      path: '/api/role-matrix/{role}',
      operationId: 'renameRole',
      tags: ['Authentication'],
      summary: 'Rename a custom role (admin only; the four built-in roles are fixed)',
      security: 'bearerAuth',
      requestBody: 'renameRole',
      parameters: [{ name: 'role', in: 'path', required: true, schema: { type: 'string' } }],
      responses: [200, 400, 401, 403, 404, 409, 500],
      handlers: roleHandlers.rename,
    },
    {
      method: 'delete',
      path: '/api/role-matrix/{role}',
      operationId: 'deleteRole',
      tags: ['Authentication'],
      summary: 'Delete a custom role that no user holds (admin only)',
      security: 'bearerAuth',
      parameters: [{ name: 'role', in: 'path', required: true, schema: { type: 'string' } }],
      responses: [200, 401, 403, 404, 409, 500],
      handlers: roleHandlers.remove,
    },
    {
      method: 'post',
      path: '/api/auth/logout',
      operationId: 'logoutAuth',
      tags: ['Authentication'],
      summary: 'Revoke a local development session',
      security: 'optionalBearerAuth',
      responses: [204, 501],
      handlers: [
        async (request, response) => {
          if (!localAuth) {
            providerUnavailable(response);
            return;
          }
          const authorization = request.header('authorization');
          const token = authorization?.startsWith('Bearer ')
            ? authorization.slice('Bearer '.length).trim()
            : undefined;
          if (token) {
            const user = await localAuth.getUserFromToken(token);
            localAuth.revokeToken(token);
            if (user) {
              await recordAuthEvent(pool, {
                action: 'auth.logout',
                actorEmail: user.email,
                requestId: request.header('x-request-id') ?? undefined,
              });
            }
          }
          response.status(204).send();
        },
      ],
    },
    {
      method: 'get',
      path: '/api/auth/admin-check',
      operationId: 'adminCheck',
      tags: ['Authentication'],
      summary: 'Check dashboard permission',
      security: 'bearerAuth',
      responses: [200, 401, 403, 501],
      handlers: [
        localAuth?.requirePermission('dashboard.read') ??
          ((_request, response) => {
            providerUnavailable(response);
          }),
        (_request, response) => {
          response.json({ ok: true });
        },
      ],
    },
    ...[
      {
        method: 'post' as const,
        path: '/api/public/complaints',
        operationId: 'submitPublicComplaint',
        tags: ['Complaints'],
        summary: 'Submit a public complaint',
        requestBody: 'publicComplaint' as const,
        responses: [201, 400, 429, 500],
        handlers: complaintHandlers.submit,
      },
      {
        method: 'post' as const,
        path: '/api/complaints',
        operationId: 'submitStaffComplaint',
        tags: ['Complaints'],
        summary:
          "Register a service request on a customer's behalf, e.g. from a phone call or email (staff-only, see modification.md #12)",
        security: 'bearerAuth' as const,
        requestBody: 'publicComplaint' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: complaintHandlers.submitStaff,
      },
      {
        method: 'get' as const,
        path: '/api/b2b-branches',
        operationId: 'searchB2bBranches',
        tags: ['Complaints'],
        summary: 'Search the B2B Branch / School master list (staff-only, see modification.md #2)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'query', in: 'query', required: false, schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: complaintHandlers.searchB2bBranches,
      },
      {
        method: 'get' as const,
        path: '/api/b2b-branches/{custCode}',
        operationId: 'getB2bBranch',
        tags: ['Complaints'],
        summary:
          'Look up a single B2B Branch / School by Cust_Code (staff-only, see modification.md #19)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'custCode', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: complaintHandlers.getB2bBranch,
      },
      {
        method: 'patch' as const,
        path: '/api/complaints/{id}/b2b-branch',
        operationId: 'linkComplaintB2bBranch',
        tags: ['Complaints'],
        summary: "Link (or unlink) a complaint's B2B Branch / School to the master list",
        security: 'bearerAuth' as const,
        requestBody: 'b2bBranchLink' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: complaintHandlers.linkB2bBranch,
      },
      {
        method: 'get' as const,
        path: '/api/complaints',
        operationId: 'listComplaints',
        tags: ['Complaints'],
        summary: 'List complaints',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: complaintHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/complaints/{id}',
        operationId: 'getComplaint',
        tags: ['Complaints'],
        summary: 'Get a complaint',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: complaintHandlers.detail,
      },
      {
        method: 'post' as const,
        path: '/api/complaints/{id}/notes',
        operationId: 'addComplaintNotes',
        tags: ['Complaints'],
        summary: 'Update complaint CCE notes',
        security: 'bearerAuth' as const,
        requestBody: 'complaintNotes' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: complaintHandlers.notes,
      },
      {
        method: 'patch' as const,
        path: '/api/complaints/{id}/status',
        operationId: 'updateComplaintStatus',
        tags: ['Complaints'],
        summary: 'Change complaint status',
        security: 'bearerAuth' as const,
        requestBody: 'complaintStatus' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: complaintHandlers.status,
      },
      {
        method: 'get' as const,
        path: '/api/customers',
        operationId: 'listCustomers',
        tags: ['Customers'],
        summary: 'List customers',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: customerHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/customers',
        operationId: 'createCustomer',
        tags: ['Customers'],
        summary: 'Create a customer',
        security: 'bearerAuth' as const,
        requestBody: 'customer' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: customerHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/customers/{id}',
        operationId: 'getCustomer',
        tags: ['Customers'],
        summary: 'Get a customer',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: customerHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/customers/{id}',
        operationId: 'updateCustomer',
        tags: ['Customers'],
        summary: 'Update a customer',
        security: 'bearerAuth' as const,
        requestBody: 'customer' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: customerHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/branches',
        operationId: 'listBranches',
        tags: ['Branches'],
        summary: 'List branches',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'customerId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
          { name: 'region', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 120 } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: branchHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/branches',
        operationId: 'createBranch',
        tags: ['Branches'],
        summary: 'Create a branch',
        security: 'bearerAuth' as const,
        requestBody: 'branch' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: branchHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/branches/{id}',
        operationId: 'getBranch',
        tags: ['Branches'],
        summary: 'Get a branch',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: branchHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/branches/{id}',
        operationId: 'updateBranch',
        tags: ['Branches'],
        summary: 'Update a branch',
        security: 'bearerAuth' as const,
        requestBody: 'branch' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: branchHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/technicians',
        operationId: 'listTechnicians',
        tags: ['Technicians'],
        summary: 'List technicians',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
          { name: 'region', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 120 } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          { name: 'availableDate', in: 'query', schema: { type: 'string', format: 'date' } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: technicianHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/technicians',
        operationId: 'createTechnician',
        tags: ['Technicians'],
        summary: 'Create a technician',
        security: 'bearerAuth' as const,
        requestBody: 'technician' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: technicianHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/technicians/{id}',
        operationId: 'getTechnician',
        tags: ['Technicians'],
        summary: 'Get a technician',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: technicianHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/technicians/{id}',
        operationId: 'updateTechnician',
        tags: ['Technicians'],
        summary: 'Update a technician',
        security: 'bearerAuth' as const,
        requestBody: 'technician' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: technicianHandlers.update,
      },
      {
        method: 'put' as const,
        path: '/api/technicians/{id}/availability',
        operationId: 'replaceTechnicianAvailability',
        tags: ['Technicians'],
        summary: 'Replace technician availability',
        security: 'bearerAuth' as const,
        requestBody: 'availability' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: technicianHandlers.availability,
      },
      {
        method: 'get' as const,
        path: '/api/salesmen',
        operationId: 'listSalesmen',
        tags: ['Master data'],
        summary: 'List the salesmen master list (modification.md #8)',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: salesmanHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/salesmen',
        operationId: 'createSalesman',
        tags: ['Master data'],
        summary: 'Add a salesman to the master list',
        security: 'bearerAuth' as const,
        requestBody: 'salesman' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: salesmanHandlers.create,
      },
      {
        method: 'patch' as const,
        path: '/api/salesmen/{id}',
        operationId: 'updateSalesman',
        tags: ['Master data'],
        summary: 'Update a salesman on the master list',
        security: 'bearerAuth' as const,
        requestBody: 'salesman' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: salesmanHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/pricing-config-fridge-logic',
        operationId: 'getFridgeLogicSettings',
        tags: ['Pricing config'],
        summary:
          'The new fridge and repair material settings (one saved row shared by the Rate card, the D+I Quote Calculator, the D+I Billing engine and Pricing Masters)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: pricingConfigHandlers.fridgeLogic,
      },
      {
        method: 'get' as const,
        path: '/api/pricing-config/{domain}',
        operationId: 'getPricingConfig',
        tags: ['Pricing config'],
        summary:
          'Phase 6 (modification.md #26): current admin pricing config for one domain, or its Excel default if never saved',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'domain', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: pricingConfigHandlers.get,
      },
      {
        method: 'put' as const,
        path: '/api/pricing-config/{domain}',
        operationId: 'savePricingConfig',
        tags: ['Pricing config'],
        summary:
          'Save an admin override for one pricing config domain (versioned via audit_events)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'domain', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pricingConfigHandlers.save,
      },
      {
        method: 'post' as const,
        path: '/api/pricing-config/{domain}/reset',
        operationId: 'resetPricingConfig',
        tags: ['Pricing config'],
        summary: 'Reset one pricing config domain back to its Excel default',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'domain', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: pricingConfigHandlers.reset,
      },
      {
        method: 'get' as const,
        path: '/api/pricing-config/{domain}/history',
        operationId: 'listPricingConfigHistory',
        tags: ['Pricing config'],
        summary:
          'List past saved/reset/restored versions of one pricing config domain, newest first',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'domain', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
        ],
        responses: [200, 401, 403, 404, 500],
        handlers: pricingConfigHandlers.history,
      },
      {
        method: 'post' as const,
        path: '/api/pricing-config/{domain}/restore',
        operationId: 'restorePricingConfig',
        tags: ['Pricing config'],
        summary:
          'Restore one pricing config domain to a past saved version by its history entry id',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'domain', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pricingConfigHandlers.restore,
      },
      {
        method: 'get' as const,
        path: '/api/sales-channels',
        operationId: 'listSalesChannels',
        tags: ['Master data'],
        summary: 'List the sales channels master list (modification.md #8, super admin managed)',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: salesChannelHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/sales-channels',
        operationId: 'createSalesChannel',
        tags: ['Master data'],
        summary: 'Add a sales channel to the master list (super admin)',
        security: 'bearerAuth' as const,
        requestBody: 'salesChannel' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: salesChannelHandlers.create,
      },
      {
        method: 'patch' as const,
        path: '/api/sales-channels/{id}',
        operationId: 'updateSalesChannel',
        tags: ['Master data'],
        summary: 'Update a sales channel on the master list (super admin)',
        security: 'bearerAuth' as const,
        requestBody: 'salesChannel' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: salesChannelHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/service-type-reviews',
        operationId: 'listServiceTypeReviews',
        tags: ['Master data'],
        summary:
          'Model service type review requests (open, resolved) or the approved models (Admin, Service Head)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'view', in: 'query', required: false, schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: serviceTypeHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/service-type-reviews/{id}/resolve',
        operationId: 'resolveServiceTypeReview',
        tags: ['Master data'],
        summary: 'Approve, change or reject a model service type request (Admin, Service Head)',
        security: 'bearerAuth' as const,
        requestBody: 'serviceTypeResolve' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: serviceTypeHandlers.resolve,
      },
      {
        method: 'get' as const,
        path: '/api/service-types/reapply-charge/preview',
        operationId: 'previewReapplyServiceCharge',
        tags: ['Master data'],
        summary:
          'Preview re-applying the automatic service charge to existing jobs (Admin, Service Head)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceTypeHandlers.reapplyPreview,
      },
      {
        method: 'post' as const,
        path: '/api/service-types/reapply-charge',
        operationId: 'applyReapplyServiceCharge',
        tags: ['Master data'],
        summary:
          'Re-apply the automatic service charge to existing jobs without an issued tax invoice (Admin, Service Head)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceTypeHandlers.reapplyApply,
      },
      {
        method: 'get' as const,
        path: '/api/service-types/default-requests/preview',
        operationId: 'previewCloseDefaultTypeRequests',
        tags: ['Master data'],
        summary:
          'Preview the open model requests that only use the default type of the main group (Admin, Service Head)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceTypeHandlers.cleanupPreview,
      },
      {
        method: 'post' as const,
        path: '/api/service-types/default-requests/close',
        operationId: 'closeDefaultTypeRequests',
        tags: ['Master data'],
        summary:
          'Close the open model requests that only use the default type of the main group (Admin, Service Head)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceTypeHandlers.cleanupApply,
      },
      {
        method: 'get' as const,
        path: '/api/service-types/model',
        operationId: 'lookupModelServiceType',
        tags: ['Master data'],
        summary: 'The service type on file for a model (job card Service type field)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'modelNo', in: 'query', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 500],
        handlers: serviceTypeHandlers.lookup,
      },
      {
        method: 'get' as const,
        path: '/api/form-layouts',
        operationId: 'listFormLayouts',
        tags: ['Master data'],
        summary: 'How each long form is laid out (classic, step bar, side rail or focus)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 500],
        handlers: formLayoutHandlers.list,
      },
      {
        method: 'put' as const,
        path: '/api/form-layouts/{page}',
        operationId: 'setFormLayout',
        tags: ['Master data'],
        summary: 'Switch one long form to another layout (Admin)',
        security: 'bearerAuth' as const,
        requestBody: 'formLayout' as const,
        parameters: [{ name: 'page', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 500],
        handlers: formLayoutHandlers.set,
      },
      {
        method: 'get' as const,
        path: '/api/notifications',
        operationId: 'listNotifications',
        tags: ['Notifications'],
        summary: 'What needs the signed-in person (the bell): count and items',
        security: 'bearerAuth' as const,
        responses: [200, 401, 500],
        handlers: notificationHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/notifications/clear',
        operationId: 'clearNotifications',
        tags: ['Notifications'],
        summary: 'Clear the bell, keeping work still waiting for you',
        security: 'bearerAuth' as const,
        responses: [200, 401, 500],
        handlers: notificationHandlers.clear,
      },
      {
        method: 'post' as const,
        path: '/api/notifications/push/subscribe',
        operationId: 'subscribeNotificationPush',
        tags: ['Notifications'],
        summary: 'Register this browser for desktop notifications',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [204, 400, 401, 500],
        handlers: notificationHandlers.subscribe,
      },
      {
        method: 'post' as const,
        path: '/api/notifications/push/unsubscribe',
        operationId: 'unsubscribeNotificationPush',
        tags: ['Notifications'],
        summary: 'Stop desktop notifications in this browser',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [204, 400, 401, 500],
        handlers: notificationHandlers.unsubscribe,
      },
      {
        method: 'post' as const,
        path: '/api/notifications/push/status',
        operationId: 'checkNotificationPush',
        tags: ['Notifications'],
        summary: 'Whether desktop notifications in this browser are for the signed-in person',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [200, 400, 401, 500],
        handlers: notificationHandlers.status,
      },
      {
        method: 'get' as const,
        path: '/api/category-mappings',
        operationId: 'listCategoryMappings',
        tags: ['Master data'],
        summary:
          'List the delivery & installation category mapping, the pricing categories and the stock groups not mapped yet',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: categoryMappingHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/category-mappings',
        operationId: 'createCategoryMapping',
        tags: ['Master data'],
        summary: 'Map an item group as installable or not (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'categoryMapping' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: categoryMappingHandlers.create,
      },
      {
        method: 'patch' as const,
        path: '/api/category-mappings/{id}',
        operationId: 'updateCategoryMapping',
        tags: ['Master data'],
        summary: 'Change an item group mapping (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'categoryMapping' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: categoryMappingHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/options',
        operationId: 'getDiJobOptions',
        tags: ['Delivery & installation'],
        summary: 'Regions, salesmen and settings for the delivery & installation form',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.options,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/customers',
        operationId: 'searchDiJobCustomers',
        tags: ['Delivery & installation'],
        summary: 'Search B2B customers for a delivery & installation job',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.customers,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/items',
        operationId: 'searchDiJobItems',
        tags: ['Delivery & installation'],
        summary: 'Search stock items with their category mapping result',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.items,
      },
      {
        method: 'post' as const,
        path: '/api/di-jobs/price',
        operationId: 'priceDiJobNote',
        tags: ['Delivery & installation'],
        summary: 'Live price of a delivery note (nothing is saved)',
        security: 'bearerAuth' as const,
        requestBody: 'diPriceNote' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.price,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/transport-rules',
        operationId: 'getDiJobTransportRules',
        tags: ['Delivery & installation'],
        summary:
          'Delivery & Installation transport rules (2-trip daily cap toggles) and what they do to the Completed jobs',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: diJobHandlers.transportRules,
      },
      {
        method: 'put' as const,
        path: '/api/di-jobs/transport-rules',
        operationId: 'saveDiJobTransportRules',
        tags: ['Delivery & installation'],
        summary:
          'Save the Delivery & Installation transport rule toggles (admin); Billing, the comparison and Budget vs Actual follow at once',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.saveTransportRules,
      },
      {
        method: 'patch' as const,
        path: '/api/di-jobs/settings',
        operationId: 'updateDiJobSettings',
        tags: ['Delivery & installation'],
        summary: 'Change the delivery & installation settings (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'diSettings' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.updateSettings,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs',
        operationId: 'listDiJobs',
        tags: ['Delivery & installation'],
        summary: 'List delivery & installation jobs',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: diJobHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/di-jobs',
        operationId: 'createDiJob',
        tags: ['Delivery & installation'],
        summary: 'Enter a delivery & installation job as a draft',
        security: 'bearerAuth' as const,
        requestBody: 'diJob' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: diJobHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/compare',
        operationId: 'compareDiJobsWithWorkbook',
        tags: ['Delivery & installation'],
        summary: 'Compare one month of the master workbook with the Completed portal jobs',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'month', in: 'query', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 409, 500],
        handlers: diJobHandlers.compare,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/compare/example',
        operationId: 'getDiJobsWorkedExample',
        tags: ['Delivery & installation'],
        summary:
          'Worked example for one invoice / delivery note: how the master workbook priced its lines, how the portal job is priced, and the difference',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'invoice', in: 'query', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 409, 500],
        handlers: diJobHandlers.workedExample,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/compare/prefill',
        operationId: 'prefillDiJobFromWorkbook',
        tags: ['Delivery & installation'],
        summary:
          'What the master workbook holds for one invoice / delivery note, shaped to pre-fill a new job (nothing is saved)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'invoice', in: 'query', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: diJobHandlers.prefillFromWorkbook,
      },
      {
        method: 'get' as const,
        path: '/api/salesman-aliases',
        operationId: 'listSalesmanAliases',
        tags: ['Master data'],
        summary: 'List the other spellings of salesman names',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: aliasHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/salesman-aliases',
        operationId: 'createSalesmanAlias',
        tags: ['Master data'],
        summary: 'Add another spelling of a salesman name',
        security: 'bearerAuth' as const,
        requestBody: 'salesmanAlias' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: aliasHandlers.create,
      },
      {
        method: 'delete' as const,
        path: '/api/salesman-aliases/{id}',
        operationId: 'deleteSalesmanAlias',
        tags: ['Master data'],
        summary: 'Remove a salesman alias',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: aliasHandlers.remove,
      },
      {
        method: 'get' as const,
        path: '/api/di-jobs/{id}',
        operationId: 'getDiJob',
        tags: ['Delivery & installation'],
        summary: 'Open a delivery & installation job',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: diJobHandlers.get,
      },
      {
        method: 'patch' as const,
        path: '/api/di-jobs/{id}',
        operationId: 'updateDiJob',
        tags: ['Delivery & installation'],
        summary: 'Edit a draft delivery & installation job',
        security: 'bearerAuth' as const,
        requestBody: 'diJob' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: diJobHandlers.update,
      },
      {
        method: 'post' as const,
        path: '/api/di-jobs/{id}/complete',
        operationId: 'completeDiJob',
        tags: ['Delivery & installation'],
        summary: 'Complete a job: validates, prices and freezes the figures',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 422, 500],
        handlers: diJobHandlers.complete,
      },
      {
        method: 'post' as const,
        path: '/api/di-jobs/{id}/cancel',
        operationId: 'cancelDiJob',
        tags: ['Delivery & installation'],
        summary: 'Cancel a job',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: diJobHandlers.cancel,
      },
      {
        method: 'post' as const,
        path: '/api/di-jobs/{id}/reopen',
        operationId: 'reopenDiJob',
        tags: ['Delivery & installation'],
        summary: 'Reopen a completed or cancelled job as a draft (admin, audited)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: diJobHandlers.reopen,
      },
      {
        method: 'get' as const,
        path: '/api/invoices',
        operationId: 'listJobInvoices',
        tags: ['Billing'],
        summary: 'List jobs that carry an amount, by job type and payment status',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['CSIJW', 'CSIJO'] } },
          {
            name: 'paymentBy',
            in: 'query',
            schema: { type: 'string', enum: ['Sales channel', 'Customer'] },
          },
          {
            name: 'paymentStatus',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['Paid', 'Awaiting invoice', 'Awaiting payment', 'Channel', 'Unassigned'],
            },
          },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: invoiceHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/invoices/{id}/issue',
        operationId: 'issueJobInvoice',
        tags: ['Billing'],
        summary: 'Issue a portal tax invoice (SINV series) for a service job with an amount',
        security: 'bearerAuth' as const,
        requestBody: 'taxInvoiceIssue' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: invoiceHandlers.issue,
      },
      {
        method: 'patch' as const,
        path: '/api/invoices/{id}',
        operationId: 'updateJobInvoice',
        tags: ['Billing'],
        summary: 'Update the customer TRN, ERP reference and payment details of a job invoice',
        security: 'bearerAuth' as const,
        requestBody: 'taxInvoiceUpdate' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: invoiceHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/billing/ledger',
        operationId: 'getBillingLedger',
        tags: ['Billing'],
        summary:
          'Accounts ledger of billed jobs with totals, bill-to statement and cost allocation',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['CSIJW', 'CSIJO'] } },
          {
            name: 'payer',
            in: 'query',
            schema: { type: 'string', enum: ['Sales channel', 'Customer'] },
          },
          { name: 'billTo', in: 'query', schema: { type: 'string' } },
          { name: 'stage', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: invoiceHandlers.ledger,
      },
      {
        method: 'get' as const,
        path: '/api/billing/export',
        operationId: 'exportBillingLedger',
        tags: ['Billing'],
        summary: 'Download the billing ledger, bill-to statement and cost allocation as Excel',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['CSIJW', 'CSIJO'] } },
          {
            name: 'payer',
            in: 'query',
            schema: { type: 'string', enum: ['Sales channel', 'Customer'] },
          },
          { name: 'billTo', in: 'query', schema: { type: 'string' } },
          { name: 'stage', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ],
        responses: [200, 401, 403, 404, 500],
        handlers: invoiceHandlers.exportLedger,
      },
      {
        method: 'get' as const,
        path: '/api/invoices/summary',
        operationId: 'getInvoiceSummary',
        tags: ['Billing'],
        summary: 'Totals by job type and payment stage, and out-of-warranty jobs pending delivery',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: invoiceHandlers.summary,
      },
      {
        method: 'get' as const,
        path: '/api/invoices/{id}',
        operationId: 'getJobInvoice',
        tags: ['Billing'],
        summary: 'The tax invoice (issued or preview) and payment status of a service job',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: invoiceHandlers.detail,
      },
      {
        method: 'get' as const,
        path: '/api/billing-rules',
        operationId: 'listBillingRules',
        tags: ['Billing'],
        summary: 'List the rules that decide which sales channel is billed',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: invoiceHandlers.listRules,
      },
      {
        method: 'post' as const,
        path: '/api/billing-rules',
        operationId: 'createBillingRule',
        tags: ['Billing'],
        summary: 'Add a billing rule (super admin)',
        security: 'bearerAuth' as const,
        requestBody: 'billingRule' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: invoiceHandlers.createRule,
      },
      {
        method: 'patch' as const,
        path: '/api/billing-rules/{id}',
        operationId: 'updateBillingRule',
        tags: ['Billing'],
        summary: 'Update or deactivate a billing rule (super admin)',
        security: 'bearerAuth' as const,
        requestBody: 'billingRule' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: invoiceHandlers.updateRule,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/daily-list',
        operationId: 'listDailyAppointments',
        tags: ['Appointments'],
        summary: 'Appointments for a day range with technician and branch, for the daily list',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'from', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'to', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'pending', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: dailyListHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/appointments',
        operationId: 'listAppointments',
        tags: ['Appointments'],
        summary: 'List appointments',
        security: 'bearerAuth' as const,
        parameters: appointmentListParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: appointmentHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/export',
        operationId: 'exportAppointments',
        tags: ['Appointments'],
        summary:
          'Download the appointment list as Excel, with TAT, for the same filters as the list (up to 5,000)',
        security: 'bearerAuth' as const,
        parameters: appointmentListParameters.filter(
          (parameter) => !['page', 'pageSize'].includes((parameter as { name: string }).name),
        ),
        responses: [200, 400, 401, 403, 500],
        handlers: appointmentHandlers.exportXlsx,
      },
      {
        method: 'post' as const,
        path: '/api/appointments',
        operationId: 'createAppointment',
        tags: ['Appointments'],
        summary: 'Create an appointment',
        security: 'bearerAuth' as const,
        requestBody: 'appointment' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: appointmentHandlers.create,
      },
      {
        method: 'post' as const,
        path: '/api/appointments/visit',
        operationId: 'createAppointmentVisit',
        tags: ['Appointments'],
        summary: 'Create one visit with several items, each its own appointment',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentVisit' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: appointmentHandlers.createVisit,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/customer-lookup',
        operationId: 'lookupAppointmentCustomer',
        tags: ['Appointments'],
        summary: "Find a customer's earlier appointments by phone number or the start of the name",
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'phone', in: 'query', schema: { type: 'string', maxLength: 40 } },
          { name: 'name', in: 'query', schema: { type: 'string', maxLength: 80 } },
        ],
        responses: [200, 401, 403, 500],
        handlers: appointmentHandlers.customerLookup,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/visit-drafts',
        operationId: 'listAppointmentVisitDrafts',
        tags: ['Appointments'],
        summary: 'List saved visit drafts, oldest first, with their age in days',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: appointmentHandlers.listVisitDrafts,
      },
      {
        method: 'post' as const,
        path: '/api/appointments/visit-drafts',
        operationId: 'createAppointmentVisitDraft',
        tags: ['Appointments'],
        summary: 'Save a visit as a draft to book later',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentVisitDraft' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: appointmentHandlers.saveVisitDraft,
      },
      {
        method: 'put' as const,
        path: '/api/appointments/visit-drafts/{id}',
        operationId: 'updateAppointmentVisitDraft',
        tags: ['Appointments'],
        summary: 'Update a saved visit draft',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentVisitDraft' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: appointmentHandlers.saveVisitDraft,
      },
      {
        method: 'delete' as const,
        path: '/api/appointments/visit-drafts/{id}',
        operationId: 'deleteAppointmentVisitDraft',
        tags: ['Appointments'],
        summary: 'Delete a saved visit draft',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 500],
        handlers: appointmentHandlers.deleteVisitDraft,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{id}',
        operationId: 'getAppointment',
        tags: ['Appointments'],
        summary: 'Get an appointment',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: appointmentHandlers.detail,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{id}/history',
        operationId: 'getAppointmentHistory',
        tags: ['Appointments'],
        summary: 'Get appointment status history',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: appointmentHandlers.history,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{id}/ics',
        operationId: 'getAppointmentIcs',
        tags: ['Appointments'],
        summary: 'Download an appointment calendar event',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responseContentType: 'text/calendar',
        responses: [200, 401, 403, 404, 500],
        handlers: appointmentHandlers.ics,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{id}/messages',
        operationId: 'getAppointmentMessages',
        tags: ['Appointments'],
        summary: 'Message drafts and history for an appointment',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: appointmentHandlers.messages,
      },
      {
        method: 'post' as const,
        path: '/api/appointments/{id}/messages',
        operationId: 'prepareAppointmentMessage',
        tags: ['Appointments'],
        summary: 'Record a WhatsApp or email message prepared from an appointment',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentMessage' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: appointmentHandlers.prepareMessage,
      },
      {
        method: 'patch' as const,
        path: '/api/appointments/{id}/assignment',
        operationId: 'assignAppointment',
        tags: ['Appointments'],
        summary: 'Assign or unassign an appointment technician',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentAssignment' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: appointmentHandlers.assignment,
      },
      {
        method: 'patch' as const,
        path: '/api/appointments/{id}/schedule',
        operationId: 'rescheduleAppointment',
        tags: ['Appointments'],
        summary: 'Reschedule an appointment',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentSchedule' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: appointmentHandlers.schedule,
      },
      {
        method: 'patch' as const,
        path: '/api/appointments/{id}/status',
        operationId: 'updateAppointmentStatus',
        tags: ['Appointments'],
        summary: 'Change appointment status',
        security: 'bearerAuth' as const,
        requestBody: 'appointmentStatus' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: appointmentHandlers.status,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards',
        operationId: 'listServiceJobCards',
        tags: ['Service Job Cards'],
        summary: 'List service job cards',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['Open', 'In Progress', 'Completed', 'Cancelled'] },
          },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'tat',
            in: 'query',
            description: 'Running jobs older than 72 hours, 5 days or 7 days',
            schema: { type: 'string', enum: ['over72', 'over120', 'over168'] },
          },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/export',
        operationId: 'exportServiceJobCards',
        tags: ['Service Job Cards'],
        summary:
          'Download the service job card list as Excel, with TAT, for the same filters as the list (up to 5,000 cards)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'tat',
            in: 'query',
            schema: { type: 'string', enum: ['over72', 'over120', 'over168'] },
          },
        ],
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.exportXlsx,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/awaiting',
        operationId: 'listAppointmentsAwaitingJobCard',
        tags: ['Service Job Cards'],
        summary: 'Completed appointments that do not have a service job card yet',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.awaiting,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/walk-in',
        operationId: 'createWalkInServiceJobCard',
        tags: ['Service Job Cards'],
        summary:
          'Open a service job card for a customer who walks in (no complaint, appointment or quotation); needs customer name, contact, item and fault',
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardCreate' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.walkInCreate,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/walk-in/visit',
        operationId: 'createWalkInVisit',
        tags: ['Service Job Cards'],
        summary:
          'Open walk-in job cards for several units of one customer visit (one card per unit, one WI- visit reference); a repeated requestKey returns the same cards',
        security: 'bearerAuth' as const,
        requestBody: 'walkInVisitCreate' as const,
        responses: [200, 201, 400, 401, 403, 409, 500],
        handlers: serviceJobCardHandlers.walkInVisitCreate,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/walk-in/serial-check',
        operationId: 'walkInSerialCheck',
        tags: ['Service Job Cards'],
        summary:
          'Serial numbers already open on a job card (stop) or on an open appointment or complaint (information)',
        security: 'bearerAuth' as const,
        requestBody: 'walkInSerialCheck' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.walkInSerialCheck,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/tat/settings',
        operationId: 'getTatSettings',
        tags: ['Service Job Cards'],
        summary: 'TAT settings: targets, days off and public holidays',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatSettings,
      },
      {
        method: 'put' as const,
        path: '/api/job-cards/tat/settings',
        operationId: 'saveTatSettings',
        tags: ['Service Job Cards'],
        summary: 'Change the TAT settings (administrators only)',
        security: 'bearerAuth' as const,
        requestBody: 'tatSettingsBody' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatSettingsSave,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/tat/migrated/groups',
        operationId: 'getTatMigratedGroups',
        tags: ['Service Job Cards'],
        summary:
          'Days when many old jobs were finalised together (suggestions for Mark migrated jobs)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatMigratedGroups,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/tat/migrated/preview',
        operationId: 'previewTatMigrated',
        tags: ['Service Job Cards'],
        summary: 'Preview marking jobs as migrated and the effect on the 30-day average',
        security: 'bearerAuth' as const,
        requestBody: 'tatMigratedBody' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatMigratedPreview,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/tat/migrated/apply',
        operationId: 'applyTatMigrated',
        tags: ['Service Job Cards'],
        summary: 'Mark the selected jobs as migrated (administrators only)',
        security: 'bearerAuth' as const,
        requestBody: 'tatMigratedBody' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatMigratedApply,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/tat/migrated/undo',
        operationId: 'undoTatMigrated',
        tags: ['Service Job Cards'],
        summary: 'Remove the migrated mark from the selected jobs (administrators only)',
        security: 'bearerAuth' as const,
        requestBody: 'tatMigratedBody' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatMigratedUndo,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/tat/audit',
        operationId: 'getTatAudit',
        tags: ['Service Job Cards'],
        summary: 'Dates typed several days back when a job left a pending status',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.tatAudit,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/walk-in/settings',
        operationId: 'getWalkInSettings',
        tags: ['Service Job Cards'],
        summary: 'Walk-in settings: the units-per-visit limit',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.walkInSettings,
      },
      {
        method: 'put' as const,
        path: '/api/job-cards/walk-in/settings',
        operationId: 'saveWalkInSettings',
        tags: ['Service Job Cards'],
        summary: 'Change the units-per-visit limit (administrators only)',
        security: 'bearerAuth' as const,
        requestBody: 'walkInSettingsBody' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: serviceJobCardHandlers.walkInSettingsSave,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/visit/{reference}',
        operationId: 'listWalkInVisitCards',
        tags: ['Service Job Cards'],
        summary: 'Every job card opened under one walk-in visit reference (WI-2026-00012)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'reference',
            in: 'path',
            required: true,
            schema: { type: 'string', maxLength: 40 },
          },
        ],
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.visitCards,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/walk-in/contact-check',
        operationId: 'walkInContactCheck',
        tags: ['Service Job Cards'],
        summary:
          'Open complaints, appointments and walk-in cards for the same phone number (duplicate check)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'contact',
            in: 'query',
            required: true,
            schema: { type: 'string', maxLength: 50 },
          },
        ],
        responses: [200, 401, 403, 500],
        handlers: serviceJobCardHandlers.walkInContactCheck,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{appointmentId}/job-card/prefill',
        operationId: 'prefillServiceJobCard',
        tags: ['Service Job Cards'],
        summary: 'Pull default job card content from a completed appointment',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'appointmentId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.prefill,
      },
      {
        method: 'post' as const,
        path: '/api/appointments/{appointmentId}/job-card',
        operationId: 'createServiceJobCard',
        tags: ['Service Job Cards'],
        summary: 'Create a service job card for an appointment',
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardCreate' as const,
        parameters: [
          { name: 'appointmentId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/appointments/{appointmentId}/job-card',
        operationId: 'getAppointmentJobCard',
        tags: ['Service Job Cards'],
        summary: 'Get the service job card for an appointment',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'appointmentId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [200, 401, 403, 404, 500],
        handlers: serviceJobCardHandlers.byAppointment,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/{id}',
        operationId: 'getServiceJobCard',
        tags: ['Service Job Cards'],
        summary: 'Get a service job card',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: serviceJobCardHandlers.detail,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/{id}/history',
        operationId: 'getServiceJobCardHistory',
        tags: ['Service Job Cards'],
        summary: 'Get service job card history',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: serviceJobCardHandlers.history,
      },
      {
        method: 'patch' as const,
        path: '/api/job-cards/{id}',
        operationId: 'updateServiceJobCardContent',
        tags: ['Service Job Cards'],
        summary: "Edit a service job card's content",
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardUpdate' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.updateContent,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/{id}/quotation-link',
        operationId: 'linkServiceJobCardQuotation',
        tags: ['Service Job Cards'],
        summary: 'Link a saved quotation to an Out Warranty job card (one quotation per job card)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.linkQuotation,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/{id}/change-to-out-warranty',
        operationId: 'changeServiceJobCardToOutWarranty',
        tags: ['Service Job Cards'],
        summary:
          'Change an In Warranty job to Out Warranty so it can have a quotation (Admin or Service Head); the charge is re-priced from the Rate card',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.changeToOutWarranty,
      },
      {
        method: 'patch' as const,
        path: '/api/job-cards/{id}/follow-up',
        operationId: 'saveServiceJobCardFollowUp',
        tags: ['Service Job Cards'],
        summary: 'Save the walk-in customer contacted date and the job status remark',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.saveFollowUp,
      },
      {
        method: 'patch' as const,
        path: '/api/job-cards/{id}/status',
        operationId: 'updateServiceJobCardStatus',
        tags: ['Service Job Cards'],
        summary: 'Change a service job card status',
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardStatus' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.status,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/{id}/closure-approval',
        operationId: 'requestServiceJobCardClosureApproval',
        tags: ['Service Job Cards'],
        summary: 'Send a B2C BER or Rejected job with spare parts for manager approval',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.requestClosureApproval,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/{id}/closure-approval/decision',
        operationId: 'decideServiceJobCardClosureApproval',
        tags: ['Service Job Cards'],
        summary: 'Approve or decline a closure-approval request',
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardClosureDecision' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.decideClosureApproval,
      },
      {
        method: 'get' as const,
        path: '/api/schedules/awaiting',
        operationId: 'listAwaitingDrafts',
        tags: ['Schedules'],
        summary: 'Draft schedules still waiting to be promoted or cancelled, with their jobs',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: scheduleHandlers.awaiting,
      },
      {
        method: 'get' as const,
        path: '/api/schedules/drafts',
        operationId: 'listDraftSchedules',
        tags: ['Schedules'],
        summary: 'List draft schedules',
        security: 'bearerAuth' as const,
        parameters: paginationParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: scheduleHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/schedules/drafts',
        operationId: 'createDraftSchedule',
        tags: ['Schedules'],
        summary: 'Create a draft schedule',
        security: 'bearerAuth' as const,
        requestBody: 'draftSchedule' as const,
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            schema: { type: 'string', minLength: 1, maxLength: 200 },
          },
        ],
        responses: [201, 400, 401, 403, 500],
        handlers: scheduleHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/schedules/drafts/{id}',
        operationId: 'getDraftSchedule',
        tags: ['Schedules'],
        summary: 'Get a draft schedule',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: scheduleHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/schedules/drafts/{id}',
        operationId: 'updateDraftSchedule',
        tags: ['Schedules'],
        summary: 'Update a draft schedule',
        security: 'bearerAuth' as const,
        requestBody: 'draftSchedule' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: scheduleHandlers.update,
      },
      {
        method: 'post' as const,
        path: '/api/schedules/drafts/{id}/promote',
        operationId: 'promoteDraftSchedule',
        tags: ['Schedules'],
        summary: 'Promote a draft schedule',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: scheduleHandlers.promote,
      },
      {
        method: 'post' as const,
        path: '/api/schedules/drafts/{id}/cancel',
        operationId: 'cancelDraftSchedule',
        tags: ['Schedules'],
        summary: 'Cancel a draft schedule',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: scheduleHandlers.cancel,
      },
      {
        method: 'get' as const,
        path: '/api/quotations',
        operationId: 'listQuotations',
        tags: ['Quotations'],
        summary: 'List quotations',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'appointmentId', in: 'query', schema: { type: 'string', pattern: '^\d+$' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'unused',
            in: 'query',
            schema: { type: 'string', enum: ['true', 'false'] },
            description: 'true excludes quotations that already have a service job card.',
          },
          {
            name: 'quotationStatus',
            in: 'query',
            schema: { type: 'string', enum: ['Pending', 'Approved', 'Rejected'] },
          },
          {
            name: 'erpStatus',
            in: 'query',
            schema: { type: 'string', enum: ['Pending invoice', 'Invoiced'] },
          },
          {
            name: 'customerType',
            in: 'query',
            schema: { type: 'string', enum: ['B2C', 'B2B', 'B2B-SalesChannel'] },
          },
          {
            name: 'month',
            in: 'query',
            schema: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' },
            description: 'Quotation month, YYYY-MM.',
          },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: quotationHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/months',
        operationId: 'listQuotationMonths',
        tags: ['Quotations'],
        summary: 'Months that have quotations, with counts',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: quotationHandlers.months,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/export',
        operationId: 'exportQuotationsReport',
        tags: ['Quotations'],
        summary: 'Download the management quotations report as Excel (a month, or all months)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'month',
            in: 'query',
            schema: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' },
          },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'quotationStatus',
            in: 'query',
            schema: { type: 'string', enum: ['Pending', 'Approved', 'Rejected'] },
          },
          {
            name: 'erpStatus',
            in: 'query',
            schema: { type: 'string', enum: ['Pending invoice', 'Invoiced'] },
          },
          {
            name: 'customerType',
            in: 'query',
            schema: { type: 'string', enum: ['B2C', 'B2B', 'B2B-SalesChannel'] },
          },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: quotationHandlers.exportReport,
      },
      {
        method: 'post' as const,
        path: '/api/quotations',
        operationId: 'createQuotation',
        tags: ['Quotations'],
        summary: 'Create a quotation',
        security: 'bearerAuth' as const,
        requestBody: 'quotation' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: quotationHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/{id}',
        operationId: 'getQuotation',
        tags: ['Quotations'],
        summary: 'Get a quotation',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: quotationHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/quotations/{id}',
        operationId: 'updateQuotation',
        tags: ['Quotations'],
        summary: 'Edit a quotation',
        security: 'bearerAuth' as const,
        requestBody: 'quotation' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: quotationHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/{quotationId}/job-card/prefill',
        operationId: 'prefillServiceJobCardFromQuotation',
        tags: ['Service Job Cards'],
        summary: 'Pull default job card content from a saved quotation',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'quotationId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'unit', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: [200, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.prefillFromQuotation,
      },
      {
        method: 'post' as const,
        path: '/api/quotations/{quotationId}/job-card',
        operationId: 'createServiceJobCardFromQuotation',
        tags: ['Service Job Cards'],
        summary: 'Create a service job card from a saved quotation',
        security: 'bearerAuth' as const,
        requestBody: 'serviceJobCardCreate' as const,
        parameters: [
          { name: 'quotationId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'unit', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: serviceJobCardHandlers.createFromQuotation,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/{quotationId}/job-card',
        operationId: 'getQuotationJobCard',
        tags: ['Service Job Cards'],
        summary:
          'Get the service job cards created from a quotation, and which units still need one',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'quotationId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [200, 401, 403, 404, 500],
        handlers: serviceJobCardHandlers.byQuotation,
      },
      {
        method: 'get' as const,
        path: '/api/inspections',
        operationId: 'listInspections',
        tags: ['Inspections'],
        summary: 'List inspections',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'appointmentId', in: 'query', schema: { type: 'string', pattern: '^\d+$' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: inspectionHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/inspections',
        operationId: 'createInspection',
        tags: ['Inspections'],
        summary: 'Create an inspection',
        security: 'bearerAuth' as const,
        requestBody: 'inspection' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: inspectionHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/inspections/{id}',
        operationId: 'getInspection',
        tags: ['Inspections'],
        summary: 'Get an inspection',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: inspectionHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/inspections/{id}',
        operationId: 'updateInspection',
        tags: ['Inspections'],
        summary: 'Edit an inspection',
        security: 'bearerAuth' as const,
        requestBody: 'inspection' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: inspectionHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/vas-sales',
        operationId: 'listVasSales',
        tags: ['VAS Sales'],
        summary: 'List issued VAS sales',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: vasSaleHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/vas-sales',
        operationId: 'createVasSale',
        tags: ['VAS Sales'],
        summary: 'Issue a VAS sale and allocate its certificate reference',
        security: 'bearerAuth' as const,
        requestBody: 'vasSale' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: vasSaleHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/vas-sales/{id}',
        operationId: 'getVasSale',
        tags: ['VAS Sales'],
        summary: 'Get a VAS sale (e.g. to reprint its certificate)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: vasSaleHandlers.detail,
      },
      {
        method: 'get' as const,
        path: '/api/amc-contracts',
        operationId: 'listAmcContracts',
        tags: ['AMC Contracts'],
        summary: 'List issued AMC contracts',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['Quote', 'Sold', 'Lost'] },
          },
          {
            name: 'pricingModel',
            in: 'query',
            schema: { type: 'string', enum: ['v1', 'v2'] },
          },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: amcContractHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/amc-contracts',
        operationId: 'createAmcContract',
        tags: ['AMC Contracts'],
        summary: 'Issue an AMC contract and allocate its certificate reference',
        security: 'bearerAuth' as const,
        requestBody: 'amcContract' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: amcContractHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/amc-contracts/{id}',
        operationId: 'getAmcContract',
        tags: ['AMC Contracts'],
        summary: 'Get an AMC contract (e.g. to reprint its certificate)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: amcContractHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/amc-contracts/{id}/status',
        operationId: 'changeAmcContractStatus',
        tags: ['AMC Contracts'],
        summary: 'Mark an AMC record Sold (with the plan taken), Lost, or back to Quote',
        security: 'bearerAuth' as const,
        requestBody: 'amcContractStatus' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: amcContractHandlers.setStatus,
      },
      {
        method: 'put' as const,
        path: '/api/amc-contracts/{id}',
        operationId: 'reviseAmcContract',
        tags: ['AMC Contracts'],
        summary:
          'Admin: save a new revision of an issued AMC quote (same reference; Sold records are locked)',
        security: 'bearerAuth' as const,
        requestBody: 'amcContract' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: amcContractHandlers.revise,
      },
      {
        method: 'get' as const,
        path: '/api/amc-contracts/{id}/revisions',
        operationId: 'listAmcContractRevisions',
        tags: ['AMC Contracts'],
        summary: 'Admin: previous saved versions of an AMC quote',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: amcContractHandlers.revisions,
      },
      {
        method: 'get' as const,
        path: '/api/rate-card-sales',
        operationId: 'listRateCardSales',
        tags: ['Rate Card Sales'],
        summary: 'List issued Rate Card sales',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: rateCardSaleHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/rate-card-sales',
        operationId: 'createRateCardSale',
        tags: ['Rate Card Sales'],
        summary: 'Issue a Rate Card sale and allocate its quotation reference',
        security: 'bearerAuth' as const,
        requestBody: 'rateCardSale' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: rateCardSaleHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/rate-card-sales/{id}',
        operationId: 'getRateCardSale',
        tags: ['Rate Card Sales'],
        summary: 'Get a Rate Card sale (e.g. to reprint its quotation)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: rateCardSaleHandlers.detail,
      },
      {
        method: 'get' as const,
        path: '/api/ai-settings',
        operationId: 'getAiSettings',
        tags: ['AI'],
        summary: 'Admin: read the AI provider settings (the API key is never returned)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: aiHandlers.get,
      },
      {
        method: 'put' as const,
        path: '/api/ai-settings',
        operationId: 'saveAiSettings',
        tags: ['AI'],
        summary: 'Admin: save the AI provider, model and API key (encrypted at rest)',
        security: 'bearerAuth' as const,
        requestBody: 'aiSettings' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: aiHandlers.save,
      },
      {
        method: 'post' as const,
        path: '/api/ai-settings/test',
        operationId: 'testAiSettings',
        tags: ['AI'],
        summary: 'Admin: test the saved AI connection',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 409, 500],
        handlers: aiHandlers.test,
      },
      {
        method: 'get' as const,
        path: '/api/ai-settings/status',
        operationId: 'getAiStatus',
        tags: ['AI'],
        summary: 'Whether AI wording is available for the Smart advice toggle',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: aiHandlers.status,
      },
      {
        method: 'post' as const,
        path: '/api/thomson-advice',
        operationId: 'getThomsonAiAdvice',
        tags: ['AI'],
        summary:
          'Word the Thomson Smart advice with the configured AI (figures come from the calculator)',
        security: 'bearerAuth' as const,
        requestBody: 'aiAdvice' as const,
        responses: [200, 400, 401, 403, 409, 502, 500],
        handlers: aiHandlers.advice,
      },
      {
        method: 'post' as const,
        path: '/api/thomson-chat',
        operationId: 'thomsonAiChat',
        tags: ['AI'],
        summary:
          'Ask the configured AI a question about the Thomson quote being prepared or opened (only the figures sent are used)',
        security: 'bearerAuth' as const,
        requestBody: 'aiChat' as const,
        responses: [200, 400, 401, 403, 409, 502, 500],
        handlers: aiHandlers.chat,
      },
      {
        method: 'post' as const,
        path: '/api/ai-ask',
        operationId: 'aiAsk',
        tags: ['AI'],
        summary:
          'Ask the configured AI about the page being viewed (pricing admin, masters, AMC or revenue); only the figures sent are used and personal fields are removed',
        security: 'bearerAuth' as const,
        requestBody: 'aiAsk' as const,
        responses: [200, 400, 401, 403, 409, 502, 500],
        handlers: aiHandlers.ask,
      },
      {
        method: 'get' as const,
        path: '/api/thomson-sales',
        operationId: 'listThomsonSales',
        tags: ['Thomson Sales'],
        summary: 'List issued Thomson sales',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['Quote', 'Sold', 'Lost'] },
          },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: thomsonSaleHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/thomson-sales',
        operationId: 'createThomsonSale',
        tags: ['Thomson Sales'],
        summary: 'Issue a Thomson sale and allocate its quotation reference',
        security: 'bearerAuth' as const,
        requestBody: 'thomsonSale' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: thomsonSaleHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/thomson-sales/{id}',
        operationId: 'getThomsonSale',
        tags: ['Thomson Sales'],
        summary: 'Get a Thomson sale (e.g. to reprint its quotation)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: thomsonSaleHandlers.detail,
      },
      {
        method: 'patch' as const,
        path: '/api/thomson-sales/{id}/status',
        operationId: 'changeThomsonSaleStatus',
        tags: ['Thomson Sales'],
        summary: 'Mark an issued Thomson quote Sold (with the date), Lost, or back to Quote',
        security: 'bearerAuth' as const,
        requestBody: 'thomsonSaleStatus' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: thomsonSaleHandlers.setStatus,
      },
      {
        method: 'put' as const,
        path: '/api/thomson-sales/{id}',
        operationId: 'reviseThomsonSale',
        tags: ['Thomson Sales'],
        summary:
          'Admin: save a new revision of an issued Thomson quote (same reference; Sold quotes are locked)',
        security: 'bearerAuth' as const,
        requestBody: 'thomsonSaleRevise' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: thomsonSaleHandlers.revise,
      },
      {
        method: 'get' as const,
        path: '/api/thomson-sales/{id}/revisions',
        operationId: 'listThomsonSaleRevisions',
        tags: ['Thomson Sales'],
        summary: 'Admin: previous saved versions of a Thomson quote',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: thomsonSaleHandlers.revisions,
      },
      {
        method: 'get' as const,
        path: '/api/rate-card',
        operationId: 'getRateCard',
        tags: ['Rate Card'],
        summary:
          'Read-only price list: activity rates plus D+I / Installation base rates, discounts and transport',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: rateCardViewHandlers.view,
      },
      {
        method: 'post' as const,
        path: '/api/stock/upload',
        operationId: 'uploadStockMaster',
        tags: ['Stock Master'],
        summary:
          'Upload the ERP Item Listing (.xlsx) into the stock master (multipart/form-data: file)',
        security: 'bearerAuth' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: stockMasterHandlers.upload,
      },
      {
        method: 'get' as const,
        path: '/api/stock/download',
        operationId: 'downloadStockMaster',
        tags: ['Stock Master'],
        summary:
          'Download the stock master Item Listing as uploaded, or rebuilt from the stock master when the original is not kept',
        security: 'bearerAuth' as const,
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: stockMasterHandlers.download,
      },
      {
        method: 'get' as const,
        path: '/api/stock/supplier-template',
        operationId: 'downloadBrandSupplierTemplate',
        tags: ['Stock Master'],
        summary:
          'Download the brand warranty and service-contact template (one row per MDA / SDA brand) for the sales team to fill in',
        security: 'bearerAuth' as const,
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 401, 403, 404, 500],
        handlers: stockMasterHandlers.supplierTemplate,
      },
      {
        method: 'get' as const,
        path: '/api/stock/status',
        operationId: 'getStockMasterStatus',
        tags: ['Stock Master'],
        summary: 'Last upload, item counts and how many items are not in the latest file',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: stockMasterHandlers.status,
      },
      {
        method: 'get' as const,
        path: '/api/stock/capacity',
        operationId: 'listStockCapacity',
        tags: ['Stock Master'],
        summary:
          'Fridge and freezer items with their capacity in litres and where it came from (filter: all, default, check, manual, derived)',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: stockMasterHandlers.capacityList,
      },
      {
        method: 'get' as const,
        path: '/api/stock/capacity/download',
        operationId: 'downloadStockCapacity',
        tags: ['Stock Master'],
        summary:
          'Download the fridge and freezer capacity list as Excel (the filter and search of the screen apply), with the size group',
        security: 'bearerAuth' as const,
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: stockMasterHandlers.capacityDownload,
      },
      {
        method: 'post' as const,
        path: '/api/stock/capacity/recalculate',
        operationId: 'recalculateStockCapacity',
        tags: ['Stock Master'],
        summary:
          'Work the litres out again from the item descriptions for every fridge and freezer not typed by hand',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: stockMasterHandlers.capacityRecalculate,
      },
      {
        method: 'put' as const,
        path: '/api/stock/capacity/:itemCode',
        operationId: 'setStockItemCapacity',
        tags: ['Stock Master'],
        parameters: [{ name: 'itemCode', in: 'path', required: true, schema: { type: 'string' } }],
        summary:
          'Type the litres of one fridge or freezer (kept by uploads), or send null to work it out from the description again',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: stockMasterHandlers.capacitySet,
      },
      {
        method: 'post' as const,
        path: '/api/b2b-master/upload',
        operationId: 'uploadB2bCustomerMaster',
        tags: ['B2B Customer Master'],
        summary:
          'Upload the B2B customer list (.xlsx: Cust Code, Customer, Salesman, Sales Channel, Last Sales Order No, Last Invoice Date) into the customer master (multipart/form-data: file)',
        security: 'bearerAuth' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: b2bMasterHandlers.upload,
      },
      {
        method: 'get' as const,
        path: '/api/b2b-master/download',
        operationId: 'downloadB2bCustomerMaster',
        tags: ['B2B Customer Master'],
        summary:
          'Download the current B2B customer master as Excel (source=upload gives the last uploaded file as uploaded)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'source',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['master', 'upload'] },
          },
        ],
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: b2bMasterHandlers.download,
      },
      {
        method: 'get' as const,
        path: '/api/b2b-master/status',
        operationId: 'getB2bCustomerMasterStatus',
        tags: ['B2B Customer Master'],
        summary: 'Last upload, customer counts and how many customers are not in the latest file',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: b2bMasterHandlers.status,
      },
      {
        method: 'get' as const,
        path: '/api/stock/facets',
        operationId: 'getStockFacets',
        tags: ['Stock Master'],
        summary: 'Brands and main groups available to the item lookup, with counts',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: stockMasterHandlers.facets,
      },
      {
        method: 'get' as const,
        path: '/api/stock/items',
        operationId: 'searchStockItems',
        tags: ['Stock Master'],
        summary:
          'Search unique stock items by item code or description; optional brand and group filters (appliances ranked first)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'q', in: 'query', required: false, schema: { type: 'string', maxLength: 80 } },
          {
            name: 'brand',
            in: 'query',
            required: false,
            schema: { type: 'string', maxLength: 120 },
          },
          {
            name: 'group',
            in: 'query',
            required: false,
            schema: { type: 'string', maxLength: 120 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 50 },
          },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: stockMasterHandlers.search,
      },
      {
        method: 'get' as const,
        path: '/api/audit-events',
        operationId: 'listAuditEvents',
        tags: ['Activity Log'],
        summary: 'Who did what and when: the audit trail, filtered by date, user, area and text',
        security: 'bearerAuth' as const,
        parameters: [
          ...paginationParameters,
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'actorId', in: 'query', schema: { type: 'string' } },
          { name: 'module', in: 'query', schema: { type: 'string', maxLength: 60 } },
          { name: 'action', in: 'query', schema: { type: 'string', maxLength: 120 } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: auditHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/audit-events/filters',
        operationId: 'listAuditEventFilters',
        tags: ['Activity Log'],
        summary:
          'The users, areas and actions that appear in the audit trail (for the filter boxes)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: auditHandlers.filters,
      },
      {
        method: 'get' as const,
        path: '/api/changelog',
        operationId: 'listChangelog',
        tags: ['Changelog'],
        summary: 'Every change made to the portal so far, newest first (administrator only)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: changelogHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/reports',
        operationId: 'listReportTypes',
        tags: ['Reports'],
        summary: 'List the record types the signed-in user can pull reports for',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: reportHandlers.types,
      },
      {
        method: 'get' as const,
        path: '/api/reports/{type}',
        operationId: 'previewReport',
        tags: ['Reports'],
        summary: 'Preview report rows for a record type, date range and search text',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'type', in: 'path', required: true, schema: { type: 'string' } },
          ...paginationParameters,
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: reportHandlers.preview,
      },
      {
        method: 'get' as const,
        path: '/api/reports/{type}/export',
        operationId: 'downloadReport',
        tags: ['Reports'],
        summary:
          'Download the report rows as a formatted Excel workbook (logged in the Activity log)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'type', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ],
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: reportHandlers.download,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/display',
        operationId: 'getRevenueWorkbookDisplay',
        tags: ['Revenue Dashboard'],
        summary: 'Whether master workbook information is shown to the signed-in user',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.getDisplay,
      },
      {
        method: 'put' as const,
        path: '/api/revenue-dashboard/display',
        operationId: 'saveRevenueWorkbookDisplay',
        tags: ['Revenue Dashboard'],
        summary: 'Admin: choose who sees master workbook information (all, admin or none)',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.saveDisplay,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/import',
        operationId: 'importRevenueWorkbook',
        tags: ['Revenue Dashboard'],
        summary:
          'Upload the master revenue (.xlsm) or budget (.xlsx) workbook (multipart/form-data: file, kind=revenue|budget)',
        security: 'bearerAuth' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.importWorkbook,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/import/{id}/download',
        operationId: 'downloadRevenueImportBatch',
        tags: ['Revenue Dashboard'],
        summary:
          'Download an uploaded revenue or budget workbook as uploaded, or rebuilt from the stored rows when the original is not kept',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.downloadBatch,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/batches',
        operationId: 'listRevenueImportBatches',
        tags: ['Revenue Dashboard'],
        summary: 'List workbook uploads and which one is active for each kind',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.batches,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/summary',
        operationId: 'getRevenueDashboardSummary',
        tags: ['Revenue Dashboard'],
        summary: 'Revenue KPIs, monthly trend and mixes from the active revenue upload',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.summary,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/lpo-pending',
        operationId: 'getRevenueDashboardLpoPending',
        tags: ['Revenue Dashboard'],
        summary:
          'Quotations still Pending or Approved with no job card, by quotation date (visibility only, not revenue)',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.lpoPending,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/invoice-check',
        operationId: 'getRevenueDashboardInvoiceCheck',
        tags: ['Revenue Dashboard'],
        summary:
          'Quotations marked Invoiced checked against the invoice numbers in the active master workbook (grace days from settings)',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.invoiceCheck,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/lpo-pending-detail',
        operationId: 'getRevenueDashboardLpoPendingDetail',
        tags: ['Revenue Dashboard'],
        summary:
          'LPO pending for the selected month with the by-created-month breakdown and the oldest quotations to follow up (for the weekly ROI)',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.lpoPendingDetail,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/lpo-pending-by-month',
        operationId: 'getRevenueDashboardLpoPendingByMonth',
        tags: ['Revenue Dashboard'],
        summary:
          'LPO pending (quotations Pending/Approved with ERP status Pending invoice) per month, for the budget chart',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.lpoPendingByMonth,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/lines',
        operationId: 'listRevenueDashboardLines',
        tags: ['Revenue Dashboard'],
        summary: 'Job-level revenue rows (explorer) from the active revenue upload',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat(revenueFilterParameters),
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.lines,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/group',
        operationId: 'getRevenueDashboardGroup',
        tags: ['Revenue Dashboard'],
        summary: 'Revenue grouped by one dimension (drill-down level) under the given filters',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'dimension',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: revenueDimensionEnum },
          },
          ...revenueFilterParameters,
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.group,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/matrix',
        operationId: 'getRevenueDashboardMatrix',
        tags: ['Revenue Dashboard'],
        summary: 'Two-way revenue pivot (for example month by job type)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'rowDimension',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: revenueDimensionEnum },
          },
          {
            name: 'columnDimension',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: revenueDimensionEnum },
          },
          ...revenueFilterParameters,
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.matrix,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/exceptions',
        operationId: 'getRevenueDashboardExceptions',
        tags: ['Revenue Dashboard'],
        summary: 'Finance / data-quality exception counts and revenue at stake',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.exceptions,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/logic',
        operationId: 'getRevenueDashboardLogic',
        tags: ['Revenue Dashboard'],
        summary:
          'Rules in force, live figures, zero-revenue explanation and a worked example for the active revenue upload',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.logic,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/logic/invoices',
        operationId: 'listRevenueDashboardLogicInvoices',
        tags: ['Revenue Dashboard'],
        summary:
          'Invoices (any job type) matching year / month / week / job type / search, for the Logic applied worked example',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.logicInvoices,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/logic/salesperson-transport',
        operationId: 'getRevenueDashboardSalespersonTransport',
        tags: ['Revenue Dashboard'],
        summary:
          'Transport of one sales person for the worked-example filters: trips charged and not charged under the daily cap, by day',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.salespersonTransport,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/logic/salesperson-transport/export',
        operationId: 'exportRevenueDashboardSalespersonTransport',
        tags: ['Revenue Dashboard'],
        summary:
          'Excel list of the invoices of one sales person whose transport the daily cap left uncharged',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.salespersonTransportExport,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/transport-rules',
        operationId: 'getRevenueDashboardTransportRules',
        tags: ['Revenue Dashboard'],
        summary:
          'Transport rules (2-trip daily cap toggles): active setting, banner, workbook vs current revenue, trips per salesperson-day',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'month',
            in: 'query' as const,
            required: false,
            schema: { type: 'integer' as const },
            description: 'YYYYMM; empty = all months',
          },
        ],
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.transportRules,
      },
      {
        method: 'put' as const,
        path: '/api/revenue-dashboard/transport-rules',
        operationId: 'saveRevenueDashboardTransportRules',
        tags: ['Revenue Dashboard'],
        summary:
          'Save the transport rule toggles (admin) and recalculate the revenue of the active upload for the whole dashboard',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.saveTransportRules,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/rate-card',
        operationId: 'getRevenueDashboardRateCard',
        tags: ['Revenue Dashboard'],
        summary:
          'Rate card: workbook rates, locked custom rates (if any), impact on revenue and how the Pricing Masters compare',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.rateCard,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/rate-card/status',
        operationId: 'getRevenueDashboardRateCardStatus',
        tags: ['Revenue Dashboard'],
        summary:
          'Short status of the locked custom rates (who, when, workbook vs custom revenue, rates changed); active is false when none are locked',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.rateStatus,
      },
      {
        method: 'put' as const,
        path: '/api/revenue-dashboard/rate-card',
        operationId: 'lockRevenueDashboardRateCard',
        tags: ['Revenue Dashboard'],
        summary:
          'Lock custom rates (admin) and recalculate the revenue of the active upload with them',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.lockRateCard,
      },
      {
        method: 'delete' as const,
        path: '/api/revenue-dashboard/rate-card',
        operationId: 'resetRevenueDashboardRateCard',
        tags: ['Revenue Dashboard'],
        summary: 'Go back to the workbook rates (admin) and recalculate',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.resetRateCard,
      },
      {
        method: 'put' as const,
        path: '/api/revenue-dashboard/fridge-logic',
        operationId: 'saveRevenueDashboardFridgeLogic',
        tags: ['Revenue Dashboard'],
        summary:
          'Save the new fridge logic rates and the new / old logic switch (admin) and recalculate the active upload',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.saveFridgeLogic,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/rate-card/apply-to-masters',
        operationId: 'applyRevenueDashboardRateCardToMasters',
        tags: ['Revenue Dashboard'],
        summary:
          'Write the locked custom rates into Pricing Masters (admin; body {confirm: APPLY}); recorded in the Pricing Masters history',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.applyRateCardToMasters,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/rate-card/restore-masters-to-workbook',
        operationId: 'restoreMastersToWorkbookRates',
        tags: ['Revenue Dashboard'],
        summary:
          'Put the workbook rates back into Pricing Masters (admin; body {confirm: RESTORE}); recorded in the Pricing Masters history',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.restoreMastersToWorkbookRates,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/rate-card/freezer-preview',
        operationId: 'getRevenueDashboardFreezerPreview',
        tags: ['Revenue Dashboard'],
        summary:
          "Freezers preview: each freezer invoice of the active upload with today's figure, the figure under the fridge rule and the difference (nothing is saved)",
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.freezerPreview,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/scenario',
        operationId: 'getRevenueDashboardScenarioDefaults',
        tags: ['Revenue Dashboard'],
        summary:
          'Scenario test (test only, nothing is saved): the live rates and the default fridge settings to start from',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.scenarioDefaults,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/scenario/run',
        operationId: 'runRevenueDashboardScenario',
        tags: ['Revenue Dashboard'],
        summary:
          'Scenario test: the active upload re-priced with the new fridge logic and the given scenario rates, next to the live figures (nothing is saved)',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.scenarioRun,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/scenario/export',
        operationId: 'exportRevenueDashboardScenario',
        tags: ['Revenue Dashboard'],
        summary: 'Scenario test comparison as an Excel workbook',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.scenarioExport,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/logic/example',
        operationId: 'getRevenueDashboardLogicExample',
        tags: ['Revenue Dashboard'],
        summary:
          'Worked example (every line, how it is priced) for the pasted or picked invoice numbers',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'invoices',
            in: 'query',
            required: true,
            schema: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.logicExample,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/export',
        operationId: 'exportRevenueDashboardReport',
        tags: ['Revenue Dashboard'],
        summary: 'Download the filtered revenue report as a formatted Excel workbook',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.exportWorkbook,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/clubbed-jobs',
        operationId: 'getRevenueDashboardClubbedJobs',
        tags: ['Revenue Dashboard'],
        summary:
          'Clubbed jobs: every clubbed invoice (one invoice, several salesmen) with how its shared charge was split, under the Year / Month / Week / Job type filters',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responses: [200, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.clubbedJobs,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/clubbed-jobs/export',
        operationId: 'exportRevenueDashboardClubbedJobs',
        tags: ['Revenue Dashboard'],
        summary:
          'Download the Clubbed jobs report as an Excel workbook, one row per salesman per clubbed invoice',
        security: 'bearerAuth' as const,
        parameters: revenueFilterParameters,
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.exportClubbedJobs,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/export-view',
        operationId: 'exportRevenueDashboardView',
        tags: ['Revenue Dashboard'],
        summary:
          'Download only the drilled-down / filtered view (breakdown and its jobs) as a formatted Excel workbook',
        security: 'bearerAuth' as const,
        parameters: [
          ...revenueFilterParameters,
          { name: 'groupBy', in: 'query', schema: { type: 'string', maxLength: 40 } },
          { name: 'viewPath', in: 'query', schema: { type: 'string', maxLength: 600 } },
        ],
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: revenueDashboardHandlers.exportView,
      },
      {
        method: 'post' as const,
        path: '/api/revenue-dashboard/activity',
        operationId: 'recordRevenueDashboardActivity',
        tags: ['Revenue Dashboard'],
        summary:
          'Log that the signed-in user viewed the dashboard, copied the summary or opened an email draft (query parameters, no body)',
        security: 'bearerAuth' as const,
        parameters: [
          {
            name: 'action',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: ['viewed', 'email_drafted', 'summary_copied'] },
          },
          { name: 'view', in: 'query', schema: { type: 'string', maxLength: 40 } },
          { name: 'period', in: 'query', schema: { type: 'string', maxLength: 120 } },
        ],
        responses: [204, 400, 401, 403, 500],
        handlers: revenueDashboardHandlers.activity,
      },
      {
        method: 'get' as const,
        path: '/api/revenue-dashboard/budget',
        operationId: 'getBudgetVsActual',
        tags: ['Revenue Dashboard'],
        summary: 'Monthly budget (P&L) with actual revenue from the active revenue upload',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: revenueDashboardHandlers.budget,
      },
      {
        method: 'get' as const,
        path: '/api/budget-variance/config',
        operationId: 'getBudgetVarianceConfig',
        tags: ['Revenue Dashboard'],
        summary: 'Revenue streams, stream mappings, settings and budget versions',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: budgetVarianceHandlers.config,
      },
      {
        method: 'put' as const,
        path: '/api/budget-variance/config',
        operationId: 'saveBudgetVarianceConfig',
        tags: ['Revenue Dashboard'],
        summary: 'Save streams, the stream mapping table and/or settings (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'budgetVarianceConfig' as const,
        responses: [200, 400, 401, 403, 409, 500],
        handlers: budgetVarianceHandlers.saveConfig,
      },
      {
        method: 'get' as const,
        path: '/api/budget-variance/variance',
        operationId: 'getBudgetVariance',
        tags: ['Revenue Dashboard'],
        summary: 'Budget vs actual revenue by stream and fiscal month for a budget version',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'versionId', in: 'query', schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: budgetVarianceHandlers.variance,
      },
      {
        method: 'post' as const,
        path: '/api/budget-variance/versions',
        operationId: 'createBudgetVersion',
        tags: ['Revenue Dashboard'],
        summary: 'Create a budget version, optionally copying another (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'budgetVersionCreate' as const,
        responses: [201, 400, 401, 403, 404, 500],
        handlers: budgetVarianceHandlers.createVersion,
      },
      {
        method: 'get' as const,
        path: '/api/budget-variance/versions/{versionId}',
        operationId: 'getBudgetVersion',
        tags: ['Revenue Dashboard'],
        summary: 'One budget version with its per-stream budget',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: budgetVarianceHandlers.version,
      },
      {
        method: 'put' as const,
        path: '/api/budget-variance/versions/{versionId}',
        operationId: 'updateBudgetVersion',
        tags: ['Revenue Dashboard'],
        summary: 'Edit, approve, archive or activate a budget version (admin)',
        security: 'bearerAuth' as const,
        requestBody: 'budgetVersionUpdate' as const,
        parameters: [{ name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: budgetVarianceHandlers.updateVersion,
      },
      {
        method: 'post' as const,
        path: '/api/job-cards/{jobCardId}/attachments',
        operationId: 'uploadJobCardAttachment',
        tags: ['Service Job Cards'],
        summary: 'Upload a job-card attachment (photo or PDF, multipart/form-data)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'jobCardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: attachmentHandlers.upload,
      },
      {
        method: 'get' as const,
        path: '/api/job-cards/{jobCardId}/attachments',
        operationId: 'listJobCardAttachments',
        tags: ['Service Job Cards'],
        summary: "List a job card's attachments, each with a short-lived signed download URL",
        security: 'bearerAuth' as const,
        parameters: [{ name: 'jobCardId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: attachmentHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/attachments/{id}/download',
        operationId: 'downloadAttachment',
        tags: ['Service Job Cards'],
        summary: 'Download an attachment via a short-lived signed URL (no bearer token needed)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responseContentType: 'application/octet-stream',
        responses: [200, 404],
        handlers: attachmentHandlers.download,
      },
      {
        method: 'delete' as const,
        path: '/api/attachments/{id}',
        operationId: 'deleteJobCardAttachment',
        tags: ['Service Job Cards'],
        summary: 'Delete a job-card attachment',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 500],
        handlers: attachmentHandlers.remove,
      },
      {
        method: 'post' as const,
        path: '/api/warranty-approvals',
        operationId: 'createWarrantyApproval',
        tags: ['Warranty Approvals'],
        summary: 'Raise an out-of-warranty approval request against a job card or inspection',
        security: 'bearerAuth' as const,
        requestBody: 'warrantyApprovalCreate' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: warrantyApprovalHandlers.create,
      },
      {
        method: 'get' as const,
        path: '/api/warranty-approvals',
        operationId: 'listWarrantyApprovals',
        tags: ['Warranty Approvals'],
        summary: 'List out-of-warranty approval requests',
        security: 'bearerAuth' as const,
        parameters: paginationParameters.concat([
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['Pending', 'Approved', 'Declined'] },
          },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
        ]),
        responses: [200, 400, 401, 403, 500],
        handlers: warrantyApprovalHandlers.list,
      },
      {
        method: 'get' as const,
        path: '/api/warranty-approvals/{id}',
        operationId: 'getWarrantyApproval',
        tags: ['Warranty Approvals'],
        summary: 'Get an out-of-warranty approval request',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 404, 500],
        handlers: warrantyApprovalHandlers.detail,
      },
      {
        method: 'post' as const,
        path: '/api/warranty-approvals/{id}/decision',
        operationId: 'recordWarrantyApprovalDecision',
        tags: ['Warranty Approvals'],
        summary:
          'Record an approval or refusal the customer gave by phone, email, WhatsApp or in person',
        security: 'bearerAuth' as const,
        requestBody: 'warrantyApprovalManualDecision' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: warrantyApprovalHandlers.recordDecision,
      },
      {
        method: 'get' as const,
        path: '/api/public/warranty-approvals/{token}',
        operationId: 'getPublicWarrantyApproval',
        tags: ['Warranty Approvals'],
        summary:
          'View an out-of-warranty approval request via its customer-facing link (no bearer token needed)',
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 404],
        handlers: warrantyApprovalHandlers.publicDetail,
      },
      {
        method: 'post' as const,
        path: '/api/public/warranty-approvals/{token}/decision',
        operationId: 'decideWarrantyApproval',
        tags: ['Warranty Approvals'],
        summary:
          'Submit the customer decision for an out-of-warranty approval request (no bearer token needed)',
        requestBody: 'warrantyApprovalDecision' as const,
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 404, 409, 500],
        handlers: warrantyApprovalHandlers.decide,
      },
      {
        method: 'get' as const,
        path: '/api/dashboard/summary',
        operationId: 'getDashboardSummary',
        tags: ['Dashboard'],
        summary:
          'Operational summary counts across complaints, appointments, job cards, quotations, inspections, and warranty approvals',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: dashboardHandlers.summary,
      },
      {
        method: 'get' as const,
        path: '/api/dashboard/board',
        operationId: 'getDashboardBoard',
        tags: ['Dashboard'],
        summary:
          'Kanban board of open appointments and job cards by stage, with turnaround time (TAT) per case',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: dashboardHandlers.board,
      },
    ],
    ...[
      {
        method: 'get' as const,
        path: '/api/me/note',
        operationId: 'getMyNote',
        tags: ['My notes'],
        summary: 'Your floating note: text, colour, size and where its tab sits',
        security: 'bearerAuth' as const,
        responses: [200, 401, 500],
        handlers: userNoteHandlers.get,
      },
      {
        method: 'put' as const,
        path: '/api/me/note',
        operationId: 'saveMyNote',
        tags: ['My notes'],
        summary: 'Save your floating note (send only the fields that changed)',
        security: 'bearerAuth' as const,
        requestBody: 'userNoteBody' as const,
        responses: [200, 400, 401, 500],
        handlers: userNoteHandlers.save,
      },
      {
        method: 'get' as const,
        path: '/api/chat/people',
        operationId: 'listChatPeople',
        tags: ['Chat'],
        summary: 'People you can chat with',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: chatHandlers.people,
      },
      {
        method: 'get' as const,
        path: '/api/chat/conversations',
        operationId: 'listChatConversations',
        tags: ['Chat'],
        summary: 'Your conversations with unread counts',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: chatHandlers.conversations,
      },
      {
        method: 'get' as const,
        path: '/api/chat/summary',
        operationId: 'getChatSummary',
        tags: ['Chat'],
        summary: 'Unread, mention and needs-reply totals for the badge',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: chatHandlers.summary,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations',
        operationId: 'openChatConversation',
        tags: ['Chat'],
        summary: 'Open or create a direct chat, channel or record thread',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.open,
      },
      {
        method: 'get' as const,
        path: '/api/chat/conversations/{id}',
        operationId: 'getChatConversation',
        tags: ['Chat'],
        summary: 'Conversation details and who can be mentioned',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.details,
      },
      {
        method: 'get' as const,
        path: '/api/chat/conversations/{id}/messages',
        operationId: 'listChatMessages',
        tags: ['Chat'],
        summary: 'Messages (after = newer than id, before = older)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.messages,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations/{id}/messages',
        operationId: 'sendChatMessage',
        tags: ['Chat'],
        summary: 'Send a message',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: chatHandlers.send,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations/{id}/read',
        operationId: 'markChatRead',
        tags: ['Chat'],
        summary: 'Mark messages read up to an id',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: chatHandlers.read,
      },
      {
        method: 'patch' as const,
        path: '/api/chat/conversations/{id}',
        operationId: 'muteChatConversation',
        tags: ['Chat'],
        summary: 'Mute or unmute a conversation',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: chatHandlers.mute,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations/{id}/members',
        operationId: 'addChatMembers',
        tags: ['Chat'],
        summary: 'Add people to a channel',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.addMembers,
      },
      {
        method: 'delete' as const,
        path: '/api/chat/conversations/{id}/members/me',
        operationId: 'leaveChatConversation',
        tags: ['Chat'],
        summary: 'Leave a channel',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: chatHandlers.leave,
      },
      {
        method: 'post' as const,
        path: '/api/chat/messages/{id}/answered',
        operationId: 'answerChatMessage',
        tags: ['Chat'],
        summary: 'Mark a needs-reply message answered',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.answer,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations/{id}/attachments',
        operationId: 'uploadChatAttachment',
        tags: ['Chat'],
        summary: 'Upload a photo or PDF to attach to the next message (multipart/form-data)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: chatHandlers.upload,
      },
      {
        method: 'get' as const,
        path: '/api/chat/attachments/{id}/download',
        operationId: 'downloadChatAttachment',
        tags: ['Chat'],
        summary: 'Download a chat attachment via a signed link (no bearer token needed)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responseContentType: 'application/octet-stream',
        responses: [200, 404],
        handlers: chatHandlers.download,
      },
      {
        method: 'get' as const,
        path: '/api/chat/stream',
        operationId: 'chatStream',
        tags: ['Chat'],
        summary: 'Live chat events (Server-Sent Events stream)',
        security: 'bearerAuth' as const,
        responseContentType: 'text/event-stream',
        responses: [200, 401, 403],
        handlers: chatHandlers.stream,
      },
      {
        method: 'get' as const,
        path: '/api/chat/presence',
        operationId: 'chatPresence',
        tags: ['Chat'],
        summary: 'Who is online',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.presence,
      },
      {
        method: 'post' as const,
        path: '/api/chat/conversations/{id}/typing',
        operationId: 'chatTyping',
        tags: ['Chat'],
        summary: 'Tell the others you are typing',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: chatHandlers.typing,
      },
      {
        method: 'get' as const,
        path: '/api/chat/conversations/{id}/reads',
        operationId: 'chatReads',
        tags: ['Chat'],
        summary: 'Who has read up to which message',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.reads,
      },
      {
        method: 'get' as const,
        path: '/api/chat/settings',
        operationId: 'getChatSettings',
        tags: ['Chat'],
        summary: 'Chat notification settings and what the server supports',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: chatHandlers.settings,
      },
      {
        method: 'patch' as const,
        path: '/api/chat/settings',
        operationId: 'updateChatSettings',
        tags: ['Chat'],
        summary: 'Change chat notification settings',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [204, 400, 401, 403, 500],
        handlers: chatHandlers.updateSettings,
      },
      {
        method: 'post' as const,
        path: '/api/chat/push/subscribe',
        operationId: 'subscribeChatPush',
        tags: ['Chat'],
        summary: 'Register this browser for background alerts',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [204, 400, 401, 403, 500],
        handlers: chatHandlers.pushSubscribe,
      },
      {
        method: 'post' as const,
        path: '/api/chat/push/unsubscribe',
        operationId: 'unsubscribeChatPush',
        tags: ['Chat'],
        summary: 'Stop background alerts for this browser',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [204, 400, 401, 403, 500],
        handlers: chatHandlers.pushUnsubscribe,
      },
      {
        method: 'get' as const,
        path: '/api/chat/conversations/{id}/pins',
        operationId: 'listChatPins',
        tags: ['Chat'],
        summary: 'Pinned messages',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.pins,
      },
      {
        method: 'patch' as const,
        path: '/api/chat/messages/{id}',
        operationId: 'editChatMessage',
        tags: ['Chat'],
        summary: 'Edit your own message',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.edit,
      },
      {
        method: 'delete' as const,
        path: '/api/chat/messages/{id}',
        operationId: 'deleteChatMessage',
        tags: ['Chat'],
        summary: 'Delete a message (soft delete, audited)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.remove,
      },
      {
        method: 'post' as const,
        path: '/api/chat/messages/{id}/reactions',
        operationId: 'reactChatMessage',
        tags: ['Chat'],
        summary: 'Toggle an emoji reaction',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.react,
      },
      {
        method: 'post' as const,
        path: '/api/chat/messages/{id}/pin',
        operationId: 'pinChatMessage',
        tags: ['Chat'],
        summary: 'Pin or unpin a message',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.pin,
      },
      {
        method: 'get' as const,
        path: '/api/chat/search',
        operationId: 'searchChatMessages',
        tags: ['Chat'],
        summary: 'Search message text',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: chatHandlers.search,
      },
    ],
    ...[
      {
        method: 'get' as const,
        path: '/api/leave/planner',
        operationId: 'leavePlanner',
        tags: ['Leave planner'],
        summary: 'Yearly leave planner (staff, leave, balances, role limits)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'string', pattern: '^\\d{4}$' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: leaveHandlers.planner,
      },
      {
        method: 'get' as const,
        path: '/api/leave/planner.xlsx',
        operationId: 'leavePlannerXlsx',
        tags: ['Leave planner'],
        summary: 'Download the yearly leave planner as Excel',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'string', pattern: '^\\d{4}$' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: leaveHandlers.plannerXlsx,
      },
      {
        method: 'get' as const,
        path: '/api/leave/check',
        operationId: 'leaveCheck',
        tags: ['Leave planner'],
        summary: 'Check a leave range against the role limit and the days left',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'staffId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'startsOn', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'endsOn', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'excludeLeaveId', in: 'query', schema: { type: 'string' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: leaveHandlers.check,
      },
      {
        method: 'post' as const,
        path: '/api/leave/leaves',
        operationId: 'createLeave',
        tags: ['Leave planner'],
        summary: 'Add leave for a staff member (planned, or approved past the limit with a reason)',
        security: 'bearerAuth' as const,
        requestBody: 'leave' as const,
        responses: [201, 400, 401, 403, 404, 500],
        handlers: leaveHandlers.create,
      },
      {
        method: 'patch' as const,
        path: '/api/leave/leaves/{id}',
        operationId: 'updateLeave',
        tags: ['Leave planner'],
        summary: 'Change, approve or cancel leave',
        security: 'bearerAuth' as const,
        requestBody: 'leave' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: leaveHandlers.update,
      },
      {
        method: 'get' as const,
        path: '/api/leave/staff',
        operationId: 'leaveStaff',
        tags: ['Leave planner'],
        summary:
          'Service staff list, role limits and the logins and technicians that can be linked',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: leaveHandlers.staff,
      },
      {
        method: 'post' as const,
        path: '/api/leave/staff',
        operationId: 'createLeaveStaff',
        tags: ['Leave planner'],
        summary: 'Add a service staff member',
        security: 'bearerAuth' as const,
        requestBody: 'leave' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: leaveHandlers.staffCreate,
      },
      {
        method: 'patch' as const,
        path: '/api/leave/staff/{id}',
        operationId: 'updateLeaveStaff',
        tags: ['Leave planner'],
        summary: 'Change a service staff member',
        security: 'bearerAuth' as const,
        requestBody: 'leave' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: leaveHandlers.staffUpdate,
      },
      {
        method: 'put' as const,
        path: '/api/leave/limits',
        operationId: 'saveLeaveLimits',
        tags: ['Leave planner'],
        summary: 'Save how many of each team role may be off at the same time',
        security: 'bearerAuth' as const,
        requestBody: 'leave' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: leaveHandlers.limits,
      },
      {
        method: 'get' as const,
        path: '/api/quotation-links/overview',
        operationId: 'getQuotationLinkOverview',
        tags: ['Quotations'],
        summary: 'Old-quotation clean-up counts, the Admin switch and what the caller may do',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: quotationLinkHandlers.overview,
      },
      {
        method: 'get' as const,
        path: '/api/quotation-links/state',
        operationId: 'getQuotationLinkState',
        tags: ['Quotations'],
        summary: 'Linked job cards of many quotations (ids=1,2,3)',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'ids', in: 'query', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: quotationLinkHandlers.state,
      },
      {
        method: 'get' as const,
        path: '/api/quotation-links/pick-jobs',
        operationId: 'listQuotationPickJobs',
        tags: ['Quotations'],
        summary: 'Open job cards for the new-quotation pick list',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'search', in: 'query', required: false, schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: quotationLinkHandlers.pickJobs,
      },
      {
        method: 'post' as const,
        path: '/api/quotation-links/job-charges',
        operationId: 'getQuotationJobCharges',
        tags: ['Quotations'],
        summary: 'Rate card service charge of each job card, to fill a new quotation',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: quotationLinkHandlers.jobCharges,
      },
      {
        method: 'post' as const,
        path: '/api/quotation-links/create',
        operationId: 'createQuotationFromJobCards',
        tags: ['Quotations'],
        summary: 'Create a quotation from ticked job cards (one transaction, links them)',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [201, 400, 401, 403, 404, 409, 500],
        handlers: quotationLinkHandlers.createFromJobs,
      },
      {
        method: 'get' as const,
        path: '/api/quotation-links/log',
        operationId: 'listQuotationLinkLog',
        tags: ['Quotations'],
        summary: 'Quotation link log: every link and unlink with who, when and why',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'quotationId', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: [200, 401, 403, 500],
        handlers: quotationLinkHandlers.log,
      },
      {
        method: 'put' as const,
        path: '/api/quotation-links/switch',
        operationId: 'setQuotationLinkSwitch',
        tags: ['Quotations'],
        summary: 'Turn old-quotation linking on or off (Admin)',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: quotationLinkHandlers.setSwitch,
      },
      {
        method: 'get' as const,
        path: '/api/quotations/{id}/link-suggestions',
        operationId: 'suggestQuotationJobCards',
        tags: ['Quotations'],
        summary: 'Job cards that look like this old quotation (same customer, phone or model)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: quotationLinkHandlers.suggestions,
      },
      {
        method: 'post' as const,
        path: '/api/quotations/{id}/link-job',
        operationId: 'linkQuotationJobCard',
        tags: ['Quotations'],
        summary: 'Link an old quotation to an existing job card, for the record only',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: quotationLinkHandlers.linkJob,
      },
      {
        method: 'post' as const,
        path: '/api/quotations/{id}/unlink-job',
        operationId: 'unlinkQuotationJobCard',
        tags: ['Quotations'],
        summary: 'Unlink a job card from its quotation (reason required)',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: quotationLinkHandlers.unlinkJob,
      },
      {
        method: 'post' as const,
        path: '/api/quotations/{id}/no-job',
        operationId: 'markQuotationNoJob',
        tags: ['Quotations'],
        summary: 'Mark an old quotation as having no job card (old record)',
        security: 'bearerAuth' as const,
        requestBody: 'chat' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: quotationLinkHandlers.noJob,
      },
      {
        method: 'get' as const,
        path: '/api/fleet',
        operationId: 'getFleet',
        tags: ['Fleet'],
        summary: 'Fleet overview: vehicles, status and what to do next',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.overview,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/vehicles/{id}',
        operationId: 'getFleetVehicle',
        tags: ['Fleet'],
        summary: 'One vehicle: maintenance, service history and documents',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.vehicle,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/vehicles',
        operationId: 'createFleetVehicle',
        tags: ['Fleet'],
        summary: 'Add a vehicle',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: fleetHandlers.createVehicle,
      },
      {
        method: 'put' as const,
        path: '/api/fleet/vehicles/{id}',
        operationId: 'updateFleetVehicle',
        tags: ['Fleet'],
        summary: 'Change a vehicle',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: fleetHandlers.updateVehicle,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/vehicles/{id}/services',
        operationId: 'createFleetServiceRecord',
        tags: ['Fleet'],
        summary: 'Add a service record',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.createService,
      },
      {
        method: 'put' as const,
        path: '/api/fleet/services/{id}',
        operationId: 'updateFleetServiceRecord',
        tags: ['Fleet'],
        summary: 'Change a service record',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.updateService,
      },
      {
        method: 'delete' as const,
        path: '/api/fleet/services/{id}',
        operationId: 'deleteFleetServiceRecord',
        tags: ['Fleet'],
        summary: 'Delete a service record',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 500],
        handlers: fleetHandlers.removeService,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/vehicles/{id}/documents',
        operationId: 'uploadFleetDocument',
        tags: ['Fleet'],
        summary: 'Upload a vehicle document (multipart: docType + file, or front/back for Mulkiya)',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.uploadDocument,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/drivers/{id}/documents',
        operationId: 'uploadFleetDriverLicence',
        tags: ['Fleet'],
        summary: 'Upload a driving licence (multipart: front and/or back)',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.uploadLicence,
      },
      {
        method: 'delete' as const,
        path: '/api/fleet/documents/{id}',
        operationId: 'deleteFleetDocument',
        tags: ['Fleet'],
        summary: 'Delete a vehicle document',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 500],
        handlers: fleetHandlers.removeDocument,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/files/{id}/download',
        operationId: 'downloadFleetDocument',
        tags: ['Fleet'],
        summary: 'Download a vehicle document by signed link',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responses: [200, 404, 500],
        handlers: fleetHandlers.downloadDocument,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/drivers',
        operationId: 'listFleetDrivers',
        tags: ['Fleet'],
        summary: 'Drivers, their licences and temporary changes',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.drivers,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/drivers',
        operationId: 'createFleetDriver',
        tags: ['Fleet'],
        summary: 'Add a driver',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: fleetHandlers.createDriver,
      },
      {
        method: 'put' as const,
        path: '/api/fleet/drivers/{id}',
        operationId: 'updateFleetDriver',
        tags: ['Fleet'],
        summary: 'Change a driver',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: fleetHandlers.updateDriver,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/driver-changes',
        operationId: 'createFleetDriverChange',
        tags: ['Fleet'],
        summary: 'Record a temporary driver for a period',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.createChange,
      },
      {
        method: 'delete' as const,
        path: '/api/fleet/driver-changes/{id}',
        operationId: 'deleteFleetDriverChange',
        tags: ['Fleet'],
        summary: 'Delete a driver change',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.removeChange,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/plans',
        operationId: 'listFleetServicePlans',
        tags: ['Fleet'],
        summary: 'Service plans by vehicle and fuel type',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: fleetHandlers.servicePlans,
      },
      {
        method: 'put' as const,
        path: '/api/fleet/plans/{vehicleType}/{fuelType}',
        operationId: 'saveFleetServicePlan',
        tags: ['Fleet'],
        summary: 'Save one service plan',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [
          { name: 'vehicleType', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'fuelType', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.savePlan,
      },
      {
        method: 'put' as const,
        path: '/api/fleet/vehicles/{id}/intervals',
        operationId: 'saveFleetVehicleIntervals',
        tags: ['Fleet'],
        summary: 'Change the intervals of one vehicle',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.saveIntervals,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/check',
        operationId: 'listFleetCheckVehicles',
        tags: ['Fleet'],
        summary: 'Vehicles the signed-in person can weekly-check',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: fleetHandlers.checkList,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/check',
        operationId: 'createFleetCheck',
        tags: ['Fleet'],
        summary: 'Submit a weekly vehicle check, with an optional photo',
        security: 'bearerAuth' as const,
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.createCheck,
      },
      {
        method: 'delete' as const,
        path: '/api/fleet/check/{id}',
        operationId: 'deleteFleetCheck',
        tags: ['Fleet'],
        summary: 'Delete a weekly check',
        security: 'bearerAuth' as const,
        responses: [204, 401, 403, 404, 500],
        handlers: fleetHandlers.removeCheck,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/check-files/{id}/download',
        operationId: 'downloadFleetCheckPhoto',
        tags: ['Fleet'],
        summary: 'Download a weekly check photo (signed link)',
        security: 'bearerAuth' as const,
        responses: [200, 404, 500],
        handlers: fleetHandlers.downloadCheckFile,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/export',
        operationId: 'exportFleet',
        tags: ['Fleet'],
        summary: 'Fleet as an Excel workbook',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: fleetHandlers.exportFleet,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/fines',
        operationId: 'listFleetFines',
        tags: ['Fleet'],
        summary: 'Fines',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.fines,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/fines',
        operationId: 'createFleetFine',
        tags: ['Fleet'],
        summary: 'Add a fine (multipart: fields and optional HR message file)',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        responses: [201, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.createFine,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/fines/{id}/confirm',
        operationId: 'confirmFleetFine',
        tags: ['Fleet'],
        summary: 'Confirm who was driving',
        security: 'bearerAuth' as const,
        requestBody: 'fleet' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.confirmFine,
      },
      {
        method: 'post' as const,
        path: '/api/fleet/fines/{id}/paid',
        operationId: 'payFleetFine',
        tags: ['Fleet'],
        summary: 'Mark a fine paid',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.payFine,
      },
      {
        method: 'delete' as const,
        path: '/api/fleet/fines/{id}',
        operationId: 'deleteFleetFine',
        tags: ['Fleet'],
        summary: 'Delete an open fine',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 400, 401, 403, 404, 500],
        handlers: fleetHandlers.removeFine,
      },
      {
        method: 'get' as const,
        path: '/api/fleet/fine-files/{id}/download',
        operationId: 'downloadFleetFineFile',
        tags: ['Fleet'],
        summary: 'Download the HR message of a fine by signed link',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responses: [200, 404, 500],
        handlers: fleetHandlers.downloadFineFile,
      },
      {
        method: 'get' as const,
        path: '/api/petty-cash',
        operationId: 'getPettyCash',
        tags: ['Petty cash'],
        summary: 'Petty cash book for a month: balances, expenses with receipts, voucher',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'month', in: 'query', required: false, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pettyHandlers.overview,
      },
      {
        method: 'get' as const,
        path: '/api/petty-cash/export.xlsx',
        operationId: 'downloadPettyCashMonth',
        tags: ['Petty cash'],
        summary: 'Download a month of petty cash as Excel',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'month', in: 'query', required: false, schema: { type: 'string' } }],
        responseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pettyHandlers.xlsx,
      },
      {
        method: 'post' as const,
        path: '/api/petty-cash/expenses',
        operationId: 'createPettyCashExpense',
        tags: ['Petty cash'],
        summary: 'Add an expense with its receipt (multipart: data JSON + file)',
        security: 'bearerAuth' as const,
        requestBody: 'petty' as const,
        responses: [201, 400, 401, 403, 409, 500],
        handlers: pettyHandlers.createExpense,
      },
      {
        method: 'put' as const,
        path: '/api/petty-cash/expenses/{id}',
        operationId: 'updatePettyCashExpense',
        tags: ['Petty cash'],
        summary: 'Change an expense, optionally replacing its receipt',
        security: 'bearerAuth' as const,
        requestBody: 'petty' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 409, 500],
        handlers: pettyHandlers.updateExpense,
      },
      {
        method: 'delete' as const,
        path: '/api/petty-cash/expenses/{id}',
        operationId: 'deletePettyCashExpense',
        tags: ['Petty cash'],
        summary: 'Delete an expense while its month is open',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 409, 500],
        handlers: pettyHandlers.removeExpense,
      },
      {
        method: 'post' as const,
        path: '/api/petty-cash/vouchers/{month}',
        operationId: 'pettyCashVoucherStep',
        tags: ['Petty cash'],
        summary: 'Count cash, submit, check, approve, release or reopen the monthly voucher',
        security: 'bearerAuth' as const,
        requestBody: 'petty' as const,
        parameters: [{ name: 'month', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pettyHandlers.voucherAction,
      },
      {
        method: 'post' as const,
        path: '/api/petty-cash/vouchers/{month}/scan',
        operationId: 'uploadPettyCashScan',
        tags: ['Petty cash'],
        summary: 'Upload the signed voucher scan',
        security: 'bearerAuth' as const,
        requestBody: 'petty' as const,
        parameters: [{ name: 'month', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: pettyHandlers.uploadScan,
      },
      {
        method: 'get' as const,
        path: '/api/petty-cash/settings',
        operationId: 'getPettyCashSettings',
        tags: ['Petty cash'],
        summary: 'Petty cash settings, categories and login list',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: pettyHandlers.settings,
      },
      {
        method: 'put' as const,
        path: '/api/petty-cash/settings',
        operationId: 'savePettyCashSettings',
        tags: ['Petty cash'],
        summary: 'Save float, alert level, custodian and categories',
        security: 'bearerAuth' as const,
        requestBody: 'petty' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: pettyHandlers.saveSettings,
      },
      {
        method: 'get' as const,
        path: '/api/petty-cash/files/{id}/download',
        operationId: 'downloadPettyCashFile',
        tags: ['Petty cash'],
        summary: 'Download a petty cash file via a short-lived signed URL (no bearer token needed)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responseContentType: 'application/octet-stream',
        responses: [200, 404],
        handlers: pettyHandlers.downloadFile,
      },
      {
        method: 'get' as const,
        path: '/api/petty-cash/scan/{id}/download',
        operationId: 'downloadPettyCashScan',
        tags: ['Petty cash'],
        summary: 'Download a petty cash file via a short-lived signed URL (no bearer token needed)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'token', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'expires', in: 'query', required: true, schema: { type: 'string' } },
        ],
        responseContentType: 'application/octet-stream',
        responses: [200, 404],
        handlers: pettyHandlers.downloadScan,
      },
    ],
    ...[
      {
        method: 'get' as const,
        path: '/api/roi/tasks/similar',
        operationId: 'similarRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: 'Open tasks with similar words in the title (hint when adding a task)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'title', in: 'query', required: true, schema: { type: 'string' } },
          {
            name: 'recordType',
            in: 'query',
            schema: { type: 'string', enum: ['quotation', 'inspection', 'job_card'] },
          },
          { name: 'recordId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.similar,
      },
      {
        method: 'get' as const,
        path: '/api/roi/tasks/{id}/linkable',
        operationId: 'linkableRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: "Tasks that can be linked to this task (administrators: everyone's)",
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 401, 403, 500],
        handlers: roiHandlers.linkable,
      },
      {
        method: 'post' as const,
        path: '/api/roi/tasks/{id}/links',
        operationId: 'linkRoiTasks',
        tags: ['Tasks (ROI)'],
        summary:
          'Link this task to another (both stay separate; administrators may assign the other)',
        security: 'bearerAuth' as const,
        requestBody: 'roiTask' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [201, 400, 401, 403, 404, 500],
        handlers: roiHandlers.link,
      },
      {
        method: 'delete' as const,
        path: '/api/roi/tasks/{id}/links/{otherId}',
        operationId: 'unlinkRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: 'Remove the link between two tasks',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'otherId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: [204, 401, 403, 404, 500],
        handlers: roiHandlers.unlink,
      },
      {
        method: 'get' as const,
        path: '/api/roi/tasks',
        operationId: 'listRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: 'List tasks (own; administrators may pass owner or all)',
        security: 'bearerAuth' as const,
        parameters: [
          { name: 'owner', in: 'query', schema: { type: 'string', pattern: '^(\\d+|all)$' } },
          {
            name: 'status',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['not_started', 'in_progress', 'on_hold', 'completed'],
            },
          },
          {
            name: 'kind',
            in: 'query',
            schema: { type: 'string', enum: ['task', 'issue', 'innovation', 'request'] },
          },
          {
            name: 'priority',
            in: 'query',
            schema: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          },
          { name: 'search', in: 'query', schema: { type: 'string', minLength: 1, maxLength: 200 } },
          {
            name: 'recordType',
            in: 'query',
            schema: { type: 'string', enum: ['quotation', 'inspection', 'job_card'] },
          },
          { name: 'recordId', in: 'query', schema: { type: 'string', pattern: '^\\d+$' } },
        ],
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.list,
      },
      {
        method: 'post' as const,
        path: '/api/roi/tasks',
        operationId: 'createRoiTask',
        tags: ['Tasks (ROI)'],
        summary: 'Create a task, issue, innovation or request',
        security: 'bearerAuth' as const,
        requestBody: 'roiTask' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: roiHandlers.create,
      },
      {
        method: 'patch' as const,
        path: '/api/roi/tasks/{id}',
        operationId: 'updateRoiTask',
        tags: ['Tasks (ROI)'],
        summary: 'Update a task (any subset of fields)',
        security: 'bearerAuth' as const,
        requestBody: 'roiTask' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [200, 400, 401, 403, 404, 500],
        handlers: roiHandlers.update,
      },
      {
        method: 'delete' as const,
        path: '/api/roi/tasks/{id}',
        operationId: 'deleteRoiTask',
        tags: ['Tasks (ROI)'],
        summary: 'Delete a task',
        security: 'bearerAuth' as const,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: [204, 401, 403, 404, 500],
        handlers: roiHandlers.remove,
      },
      {
        method: 'get' as const,
        path: '/api/roi/settings',
        operationId: 'getRoiSettings',
        tags: ['Tasks (ROI)'],
        summary: 'ROI recipients and signature for the signed-in user',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: roiHandlers.settings,
      },
      {
        method: 'put' as const,
        path: '/api/roi/settings',
        operationId: 'saveRoiSettings',
        tags: ['Tasks (ROI)'],
        summary: 'Save ROI recipients and signature',
        security: 'bearerAuth' as const,
        requestBody: 'roiSettings' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.saveSettings,
      },
      {
        method: 'get' as const,
        path: '/api/roi/blocks',
        operationId: 'listRoiBlocks',
        tags: ['Tasks (ROI)'],
        summary:
          'Role-specific ROI data blocks (customer care, field operations) for a week; only the blocks the caller may see',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.blocks,
      },
      {
        method: 'get' as const,
        path: '/api/roi/reports',
        operationId: 'listRoiReports',
        tags: ['Tasks (ROI)'],
        summary: 'ROI emails drafted by the signed-in user',
        security: 'bearerAuth' as const,
        responses: [200, 401, 403, 500],
        handlers: roiHandlers.reports,
      },
      {
        method: 'post' as const,
        path: '/api/roi/reports',
        operationId: 'logRoiReport',
        tags: ['Tasks (ROI)'],
        summary: 'Record that a weekly ROI was drafted',
        security: 'bearerAuth' as const,
        requestBody: 'roiReport' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: roiHandlers.logReport,
      },
      {
        method: 'post' as const,
        path: '/api/roi/import/preview',
        operationId: 'previewRoiImport',
        tags: ['Tasks (ROI)'],
        summary:
          'Read a weekly tracker workbook (multipart/form-data: file) and return the tasks found',
        security: 'bearerAuth' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.importPreview,
      },
      {
        method: 'post' as const,
        path: '/api/roi/tasks/archive',
        operationId: 'archiveRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: 'Move completed tasks to the archive (out of the list and every weekly ROI)',
        security: 'bearerAuth' as const,
        requestBody: 'roiTask' as const,
        responses: [200, 400, 401, 403, 500],
        handlers: roiHandlers.archiveTasks,
      },
      {
        method: 'post' as const,
        path: '/api/roi/import',
        operationId: 'importRoiTasks',
        tags: ['Tasks (ROI)'],
        summary: 'Add the chosen tracker rows as tasks (existing titles are skipped)',
        security: 'bearerAuth' as const,
        requestBody: 'roiImport' as const,
        responses: [201, 400, 401, 403, 500],
        handlers: roiHandlers.importTasks,
      },
    ],
  ];

  return routes;
}

export function registerRoutes(app: Express, routes: RouteDefinition[]): void {
  for (const route of routes) {
    const expressPath = route.path.replaceAll(/\{([^}]+)\}/g, ':$1');
    app[route.method](expressPath, ...route.handlers);
  }
}
