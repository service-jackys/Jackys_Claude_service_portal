import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import {
  roiDefaultRecipients,
  roiArchiveSchema,
  roiImportSchema,
  roiReportLogSchema,
  roiSettingsSchema,
  roiTaskLinkSchema,
  roiTaskListQuerySchema,
  roiTaskSimilarQuerySchema,
  roiTaskPatchSchema,
  roiTaskWriteSchema,
} from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  assignRoiTask,
  deleteRoiTask,
  deleteRoiTaskLink,
  findRoiTask,
  findRoiTaskLink,
  insertRoiTaskLink,
  listLinkableRoiTasks,
  importRoiTasks,
  insertRoiReport,
  findRoiLinkedRecord,
  insertRoiTask,
  listRoiOwners,
  listRoiReports,
  archiveRoiTasks,
  listRoiTasks,
  readRoiSettings,
  saveRoiSettings,
  updateRoiTask,
} from '../../../../packages/db/src/roi-tasks.js';
import {
  customerCareBlock,
  fieldOpsBlock,
  type RoiBlock,
} from '../../../../packages/db/src/roi-blocks.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';

export class RoiServiceError extends Error {
  constructor(
    public readonly code: 'not-found' | 'forbidden' | 'invalid-file' | 'invalid',
    message: string,
  ) {
    super(message);
  }
}

type RoiTaskWriteRecord = Parameters<typeof insertRoiTask>[2]['record'];
const isAdmin = (auth: ApplicationAuth) => auth.permissions.includes('*');

// Who may link a task (modification #402): an administrator any task; everyone else only a task
// they created and that is assigned to them.
const canLinkTask = (
  auth: ApplicationAuth,
  task: { ownerProfileId: string; createdByProfileId: string | null },
) =>
  isAdmin(auth) ||
  (task.ownerProfileId === auth.profileId && task.createdByProfileId === auth.profileId);

const SIMILAR_STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'are',
  'has',
  'have',
  'not',
  'all',
  'new',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'or',
  'is',
  'be',
  'as',
  'an',
  'it',
  'its',
  'into',
  'than',
  'then',
  'when',
  'will',
  'shall',
  'task',
  'issue',
  'work',
  'related',
  'relative',
]);

// Words of a title that carry meaning: 3+ letters, or a 2-letter code typed in capitals (DN, PO).
export function similarWords(title: string): string[] {
  const words = title.match(/[A-Za-z0-9]+/g) ?? [];
  const out = new Map<string, string>();
  for (const word of words) {
    const key = word.toLowerCase();
    if (SIMILAR_STOP.has(key)) continue;
    if (word.length < 2 || (word.length === 2 && word !== word.toUpperCase())) continue;
    if (!out.has(key)) out.set(key, word);
  }
  return [...out.values()];
}

export type UploadedSheet = { originalname: string; size: number; buffer: Buffer };
export const MAX_ROI_IMPORT_BYTES = 8 * 1024 * 1024;

// ---- tracker workbook -> task rows (pure, unit-tested) ----------------------
export type ParsedTask = {
  title: string;
  kind: 'task';
  status: 'not_started' | 'in_progress' | 'on_hold' | 'completed';
  percentComplete: number;
  remarks: string | null;
};
export type ParsedSheet = { name: string; tasks: ParsedTask[] };

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text);
    if (value instanceof Date) return value.toISOString();
    return '';
  }
  return String(value);
}

const clean = (text: string) =>
  text
    .replace(/[ ​]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();

const firstNumber = (text: string) => {
  const match = /\d+/.exec(text);
  return match ? parseInt(match[0], 10) : NaN;
};

function statusFrom(text: string): ParsedTask['status'] {
  const t = text.toLowerCase();
  if (/complete|done|finish/.test(t)) return 'completed';
  if (/hold|block/.test(t)) return 'on_hold';
  if (/progress|ongoing|started|wip/.test(t) && !/not\s*started/.test(t)) return 'in_progress';
  return 'not_started';
}

// Reads the weekly tracker layout: "Task Description | Status | % | Remarks"
// (results) and "Task Description | Target | Status | Next Action" (objectives,
// where Target reads like "50% -> 100%"), several tables per sheet.
export async function parseTrackerWorkbook(buffer: Buffer): Promise<ParsedSheet[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new RoiServiceError('invalid-file', 'That file could not be read as an .xlsx workbook.');
  }
  const sheets: ParsedSheet[] = [];
  for (const sheet of workbook.worksheets) {
    const tasks: ParsedTask[] = [];
    let mode: 'result' | 'objective' | null = null;
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = [1, 2, 3, 4].map((i) => clean(cellText(row.getCell(i).value)));
      if (/^task description$/i.test(cells[0])) {
        mode = /target/i.test(cells[1]) ? 'objective' : /status/i.test(cells[1]) ? 'result' : null;
        return;
      }
      if (!mode || !cells[0]) return;
      if (mode === 'result') {
        const percent = firstNumber(cells[2]);
        const status = statusFrom(cells[1]);
        tasks.push({
          title: cells[0],
          kind: 'task',
          status,
          percentComplete:
            status === 'completed' ? 100 : Number.isFinite(percent) ? Math.min(percent, 100) : 0,
          remarks: cells[3] || null,
        });
      } else {
        const first = firstNumber(cells[1]);
        const status = statusFrom(cells[2]);
        tasks.push({
          title: cells[0],
          kind: 'task',
          status,
          percentComplete:
            status === 'completed' ? 100 : Number.isFinite(first) ? Math.min(first, 100) : 0,
          remarks: cells[3] || null,
        });
      }
    });
    if (tasks.length) sheets.push({ name: sheet.name, tasks });
  }
  return sheets;
}

export function createRoiService(pool: Pool) {
  async function withClient<T>(fn: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async function list(auth: ApplicationAuth, input: unknown) {
    const query = roiTaskListQuerySchema.parse(input);
    let owner: string | null = auth.profileId;
    if (query.owner === 'all') {
      if (!isAdmin(auth))
        throw new RoiServiceError('forbidden', 'Only administrators can see every user.');
      owner = null;
    } else if (query.owner && query.owner !== auth.profileId) {
      if (!isAdmin(auth))
        throw new RoiServiceError('forbidden', 'You can only see your own tasks.');
      owner = query.owner;
    }
    return withClient((client) => listRoiTasks(client, { ...query, owner }));
  }

  async function owners(auth: ApplicationAuth) {
    if (!isAdmin(auth)) return [];
    return withClient((client) => listRoiOwners(client));
  }

  async function create(auth: ApplicationAuth, input: unknown) {
    const data = roiTaskWriteSchema.parse(input);
    let owner = auth.profileId;
    if (data.ownerProfileId && data.ownerProfileId !== auth.profileId) {
      if (!isAdmin(auth))
        throw new RoiServiceError('forbidden', 'You can only add tasks for yourself.');
      owner = data.ownerProfileId;
    }
    return withTransaction(pool, async (client) => {
      let record: RoiTaskWriteRecord = null;
      if (data.recordType && data.recordId) {
        const found = await findRoiLinkedRecord(client, {
          type: data.recordType,
          id: data.recordId,
        });
        if (!found) throw new RoiServiceError('not-found', 'That record was not found.');
        if (!isAdmin(auth) && !auth.permissions.includes(found.permission))
          throw new RoiServiceError('forbidden', 'You cannot open that record.');
        record = { type: data.recordType, id: data.recordId, label: found.label };
      }
      const id = await insertRoiTask(client, owner, {
        ...data,
        record,
        createdByProfileId: auth.profileId,
      });
      return (await findRoiTask(client, id))!;
    });
  }

  async function update(auth: ApplicationAuth, id: string, input: unknown) {
    const patch = roiTaskPatchSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const current = await findRoiTask(client, id, true);
      if (!current || (!isAdmin(auth) && current.ownerProfileId !== auth.profileId)) {
        throw new RoiServiceError('not-found', 'The task was not found.');
      }
      if (
        patch.ownerProfileId &&
        patch.ownerProfileId !== current.ownerProfileId &&
        !isAdmin(auth)
      ) {
        throw new RoiServiceError('forbidden', 'Only administrators can reassign a task.');
      }
      if (
        (patch.startDate !== undefined || patch.dueDate !== undefined) &&
        (patch.startDate ?? current.startDate) &&
        (patch.dueDate ?? current.dueDate) &&
        (patch.dueDate ?? current.dueDate)! < (patch.startDate ?? current.startDate)!
      ) {
        throw new RoiServiceError('invalid', 'The end date cannot be before the start date.');
      }
      await updateRoiTask(client, id, patch, current);
      return (await findRoiTask(client, id))!;
    });
  }

  // ---- links between tasks (modification #402) ----------------------------------------------
  async function linkable(auth: ApplicationAuth, id: string) {
    return withTransaction(pool, async (client) => {
      const task = await findRoiTask(client, id);
      if (!task || !canLinkTask(auth, task))
        throw new RoiServiceError('forbidden', 'You can only link tasks you created and own.');
      return listLinkableRoiTasks(client, id, isAdmin(auth) ? null : auth.profileId);
    });
  }

  async function similar(auth: ApplicationAuth, input: unknown) {
    const query = roiTaskSimilarQuerySchema.parse(input);
    if ((query.recordType === undefined) !== (query.recordId === undefined))
      throw new RoiServiceError('invalid', 'Pick the record type and the record together.');
    const words = similarWords(query.title);
    const tasks = await withClient((client) =>
      listRoiTasks(client, { owner: isAdmin(auth) ? null : auth.profileId }),
    );
    const found: Array<{ task: (typeof tasks)[number]; matched: string[]; sameRecord: boolean }> =
      [];
    for (const task of tasks) {
      if (task.archivedAt || task.status === 'completed') continue;
      const haystack = new Set(similarWords(task.title).map((w) => w.toLowerCase()));
      const matched = words.filter((w) => haystack.has(w.toLowerCase()));
      const sameRecord =
        !!query.recordType &&
        task.recordType === query.recordType &&
        task.recordId === query.recordId;
      if (matched.length >= 2 || sameRecord) found.push({ task, matched, sameRecord });
    }
    found.sort((a, b) => b.matched.length - a.matched.length);
    return found.slice(0, 5).map((f) => ({
      id: f.task.id,
      title: f.task.title,
      ownerName: f.task.ownerName,
      status: f.task.status,
      matched: f.matched,
      sameRecord: f.sameRecord,
      linkable: canLinkTask(auth, f.task),
    }));
  }

  async function link(
    auth: ApplicationAuth,
    id: string,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = roiTaskLinkSchema.parse(input);
    if (data.targetId === id) throw new RoiServiceError('invalid', 'A task cannot link to itself.');
    return withTransaction(pool, async (client) => {
      const first = await findRoiTask(client, id, true);
      const second = await findRoiTask(client, data.targetId, true);
      if (!first || !second) throw new RoiServiceError('not-found', 'The task was not found.');
      if (!canLinkTask(auth, first) || !canLinkTask(auth, second))
        throw new RoiServiceError('forbidden', 'You can only link tasks you created and own.');
      if (data.assignToProfileId !== undefined) {
        if (!isAdmin(auth))
          throw new RoiServiceError('forbidden', 'Only administrators can assign the linked task.');
        const exists = await client.query('SELECT 1 FROM profiles WHERE id = $1 AND active', [
          data.assignToProfileId,
        ]);
        if (!exists.rowCount) throw new RoiServiceError('not-found', 'That user was not found.');
      }
      if (!(await insertRoiTaskLink(client, id, data.targetId, auth.profileId)))
        throw new RoiServiceError('invalid', 'These tasks are already linked.');
      if (data.assignToProfileId !== undefined)
        await assignRoiTask(client, data.targetId, data.assignToProfileId, auth.profileId);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'roi.task_linked',
        targetType: 'roi_task',
        targetId: id,
        metadata: { other: data.targetId, assignedTo: data.assignToProfileId ?? null },
        requestId,
      });
      return {
        task: (await findRoiTask(client, id))!,
        other: (await findRoiTask(client, data.targetId))!,
      };
    });
  }

  async function unlink(
    auth: ApplicationAuth,
    id: string,
    otherId: string,
    requestId: string = randomUUID(),
  ) {
    return withTransaction(pool, async (client) => {
      const existing = await findRoiTaskLink(client, id, otherId);
      if (!existing) throw new RoiServiceError('not-found', 'These tasks are not linked.');
      // Only whoever made the link, or an administrator, can remove it.
      if (!isAdmin(auth) && existing.linkedBy !== auth.profileId)
        throw new RoiServiceError(
          'forbidden',
          'Only the person who linked them, or an administrator, can unlink.',
        );
      await deleteRoiTaskLink(client, id, otherId);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'roi.task_unlinked',
        targetType: 'roi_task',
        targetId: id,
        metadata: { other: otherId },
        requestId,
      });
    });
  }

  async function archiveMany(
    auth: ApplicationAuth,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = roiArchiveSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const archived = await archiveRoiTasks(
        client,
        data.ids,
        isAdmin(auth) ? null : auth.profileId,
      );
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'roi.tasks_archived',
        targetType: 'roi_task',
        metadata: { requested: data.ids.length, archived },
        requestId,
      });
      return { archived };
    });
  }

  async function remove(auth: ApplicationAuth, id: string) {
    return withTransaction(pool, async (client) => {
      const current = await findRoiTask(client, id, true);
      if (!current || (!isAdmin(auth) && current.ownerProfileId !== auth.profileId)) {
        throw new RoiServiceError('not-found', 'The task was not found.');
      }
      await deleteRoiTask(client, id);
    });
  }

  async function settings(auth: ApplicationAuth) {
    const saved = await withClient((client) => readRoiSettings(client, auth.profileId));
    // modification #299: the built-in To/Cc list belongs to the administrator's ROI. Everyone else
    // (CCE, Technical Supervisor, ...) starts with empty To and Cc and types or saves their own.
    const useDefaults = isAdmin(auth);
    return (
      saved ?? {
        toEmails: useDefaults ? [...roiDefaultRecipients.to] : [],
        ccEmails: useDefaults ? [...roiDefaultRecipients.cc] : [],
        signature: auth.displayName,
      }
    );
  }

  async function saveSettings(auth: ApplicationAuth, input: unknown) {
    const data = roiSettingsSchema.parse(input);
    await withTransaction(pool, (client) => saveRoiSettings(client, auth.profileId, data));
    return data;
  }

  async function logReport(
    auth: ApplicationAuth,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = roiReportLogSchema.parse(input);
    if (
      data.includesSummary &&
      !isAdmin(auth) &&
      !auth.permissions.includes('tasks.roi_management_summary')
    ) {
      throw new RoiServiceError(
        'forbidden',
        'Your role cannot include the Management Summary in an ROI.',
      );
    }
    return withTransaction(pool, async (client) => {
      const id = await insertRoiReport(client, auth.profileId, data);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'roi.report_drafted',
        targetType: 'roi_report',
        targetId: id,
        metadata: {
          week: `${data.weekYear}-W${data.weekNumber}`,
          source: data.source,
          includesSummary: data.includesSummary,
          ...data.counts,
        },
        requestId,
      });
      return id;
    });
  }

  // Role-specific ROI data blocks. A block is only returned when the caller holds its permission.
  async function blocks(
    auth: ApplicationAuth,
    query: { weekYear?: unknown; weekNumber?: unknown },
  ) {
    const year = Number(query.weekYear);
    const week = Number(query.weekNumber);
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      !Number.isInteger(week) ||
      week < 1 ||
      week > 53
    )
      throw new RoiServiceError('invalid', 'Give a valid week year and week number.');
    const allowed = (permission: string) => isAdmin(auth) || auth.permissions.includes(permission);
    return withClient(async (client) => {
      const out: RoiBlock[] = [];
      if (allowed('tasks.roi_customer_care')) out.push(await customerCareBlock(client, year, week));
      if (allowed('tasks.roi_field_ops')) out.push(await fieldOpsBlock(client, year, week));
      return out;
    });
  }

  async function reports(auth: ApplicationAuth) {
    return withClient((client) => listRoiReports(client, auth.profileId));
  }

  async function previewImport(file: UploadedSheet) {
    if (!/\.xlsx$/i.test(file.originalname)) {
      throw new RoiServiceError('invalid-file', 'Upload an .xlsx tracker workbook.');
    }
    const sheets = await parseTrackerWorkbook(file.buffer);
    if (!sheets.length) {
      throw new RoiServiceError(
        'invalid-file',
        'No task tables were found. Expected columns: Task Description, Status, % Complete, Remarks.',
      );
    }
    return { sheets };
  }

  async function importTasks(
    auth: ApplicationAuth,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = roiImportSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const added = await importRoiTasks(client, auth.profileId, data.tasks);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'roi.tasks_imported',
        targetType: 'roi_task',
        metadata: { received: data.tasks.length, added },
        requestId,
      });
      return { received: data.tasks.length, added, skipped: data.tasks.length - added };
    });
  }

  return {
    list,
    archiveMany,
    owners,
    create,
    update,
    remove,
    linkable,
    similar,
    link,
    unlink,
    settings,
    saveSettings,
    logReport,
    blocks,
    reports,
    previewImport,
    importTasks,
  };
}

export type RoiService = ReturnType<typeof createRoiService>;
