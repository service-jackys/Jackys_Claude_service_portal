import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  allCapacityItems,
  brandCatalogue,
  capacityCounts,
  listCapacityItems,
  recalculateCapacity,
  setItemCapacity,
  latestStockUploadFile,
  saveStockUploadFile,
  saveStockUploadReport,
  searchStockItems,
  stockFacets,
  stockMasterRows,
  stockStatus,
  upsertStockMaster,
} from '../../../../packages/db/src/stock-master.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import { buildCapacityWorkbook, buildStockMasterWorkbook } from './download.js';
import { getFridgeLogic } from '../../../../packages/db/src/revenue-rate-overrides.js';
import { buildBrandSupplierTemplate } from './supplier-template.js';
import { parseStockWorkbook, StockParseError } from './parser.js';

export class StockMasterServiceError extends Error {
  constructor(
    public readonly code: 'invalid-file' | 'no-data' | 'not-found',
    message: string,
  ) {
    super(message);
  }
}

export type UploadedStockFile = { originalname: string; size: number; buffer: Buffer };

export const MAX_STOCK_FILE_BYTES = 40 * 1024 * 1024;

const searchQuerySchema = z.object({
  q: z.string().trim().max(80).default(''),
  brand: z.string().trim().max(120).default(''),
  group: z.string().trim().max(120).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

const capacityListQuerySchema = z.object({
  filter: z.enum(['all', 'default', 'check', 'manual', 'derived']).default('all'),
  q: z.string().trim().max(80).default(''),
  size: z.enum(['any', 'small', 'large']).default('any'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const capacitySetSchema = z.object({ litres: z.number().min(1).max(5000).nullable() }).strict();

const REPORT_CHANGE_LIMIT = 100;

export function createStockMasterService(pool: Pool) {
  async function upload(
    file: UploadedStockFile,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    if (!/\.xlsx$/i.test(file.originalname)) {
      throw new StockMasterServiceError('invalid-file', 'Upload the ERP Item Listing as .xlsx.');
    }
    let parsed;
    try {
      parsed = await parseStockWorkbook(file.buffer);
    } catch (error) {
      if (error instanceof StockParseError) {
        throw new StockMasterServiceError('invalid-file', error.message);
      }
      throw error;
    }
    const sha = createHash('sha256').update(file.buffer).digest('hex');
    return withTransaction(pool, async (client) => {
      const result = await upsertStockMaster(client, {
        fileName: file.originalname,
        fileSha256: sha,
        rowCount: parsed.rowCount,
        items: parsed.items,
        uploadedBy: profileId,
      });
      const report = {
        sheet: parsed.sheetName,
        headerRow: parsed.headerRow,
        unchangedItems: result.unchangedItems,
        changeCount: result.changes.length,
        changes: result.changes.slice(0, REPORT_CHANGE_LIMIT),
        warnings: parsed.warnings,
        warningCount: parsed.warnings.length,
      };
      await saveStockUploadReport(client, result.uploadId, report);
      await saveStockUploadFile(client, result.uploadId, file.buffer);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.uploaded',
        targetType: 'stock_upload',
        targetId: result.uploadId,
        metadata: {
          fileName: file.originalname,
          rows: parsed.rowCount,
          items: parsed.items.size,
          newItems: result.newItems,
          changedItems: result.changedItems,
        },
        requestId,
      });
      return {
        id: result.uploadId,
        fileName: file.originalname,
        rowCount: parsed.rowCount,
        itemCount: parsed.items.size,
        newItems: result.newItems,
        changedItems: result.changedItems,
        report,
      };
    });
  }

  /**
   * Download for verification: the newest uploaded Item Listing exactly as
   * uploaded when the portal still holds it, otherwise an Excel rebuilt from the
   * stock master (same columns, so it can be uploaded again).
   */
  async function download(profileId: string, requestId: string = randomUUID()) {
    const stamp = new Date().toISOString().slice(0, 10);
    const client = await pool.connect();
    try {
      const latest = await latestStockUploadFile(client);
      let result: { fileName: string; buffer: Buffer; source: 'original' | 'rebuilt' };
      if (latest?.bytes) {
        result = { fileName: latest.fileName, buffer: latest.bytes, source: 'original' };
      } else {
        const rows = await stockMasterRows(client);
        if (rows.length === 0) {
          throw new StockMasterServiceError('no-data', 'The stock master is empty.');
        }
        result = {
          fileName: `Stock_master_${stamp}.xlsx`,
          buffer: await buildStockMasterWorkbook(rows),
          source: 'rebuilt',
        };
      }
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.downloaded',
        targetType: 'stock_download',
        metadata: { source: result.source, fileName: result.fileName },
        requestId,
      });
      return result;
    } finally {
      client.release();
    }
  }

  /** The brand supplier-details template for the sales team, pre-filled from the stock master. */
  async function supplierTemplate(profileId: string, requestId: string = randomUUID()) {
    const client = await pool.connect();
    try {
      const { brands, products } = await brandCatalogue(client);
      if (brands.length === 0) {
        throw new StockMasterServiceError(
          'no-data',
          'No MDA or SDA brands are in the stock master yet. Upload the ERP Item Listing first.',
        );
      }
      const stamp = new Date().toISOString().slice(0, 10);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.brand_template_downloaded',
        targetType: 'stock_download',
        metadata: { brands: brands.length },
        requestId,
      });
      return {
        fileName: `Brand_supplier_details_template_${stamp}.xlsx`,
        buffer: await buildBrandSupplierTemplate(brands, products),
        brands: brands.length,
      };
    } finally {
      client.release();
    }
  }

  async function capacityList(query: unknown) {
    const parsed = capacityListQuerySchema.parse(query);
    const { largeLitres } = await getFridgeLogic(pool);
    const result = await listCapacityItems(pool, {
      filter: parsed.filter,
      q: parsed.q,
      size: parsed.size,
      cutoff: largeLitres,
      limit: parsed.pageSize,
      offset: (parsed.page - 1) * parsed.pageSize,
    });
    return {
      items: result.rows,
      cutoff: largeLitres,
      counts: await capacityCounts(pool),
      pagination: {
        page: parsed.page,
        pageSize: parsed.pageSize,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / parsed.pageSize)),
      },
    };
  }

  /** The fridge capacity list as an Excel file: the filter and search of the screen apply (modification #376). */
  async function capacityDownload(
    query: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const parsed = capacityListQuerySchema.pick({ filter: true, q: true, size: true }).parse(query);
    const client = await pool.connect();
    try {
      const { largeLitres } = await getFridgeLogic(client);
      const rows = await allCapacityItems(client, {
        filter: parsed.filter,
        q: parsed.q,
        size: parsed.size,
        cutoff: largeLitres,
      });
      if (rows.length === 0) {
        throw new StockMasterServiceError('no-data', 'No fridges or freezers match what is shown.');
      }
      const stamp = new Date().toISOString().slice(0, 10);
      const fileName = `Fridge_capacity_${stamp}.xlsx`;
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.capacity_downloaded',
        targetType: 'stock_download',
        metadata: {
          fileName,
          filter: parsed.filter,
          size: parsed.size,
          search: parsed.q,
          rows: rows.length,
        },
        requestId,
      });
      return {
        fileName,
        buffer: await buildCapacityWorkbook(rows, largeLitres),
        rows: rows.length,
      };
    } finally {
      client.release();
    }
  }

  async function capacitySet(
    itemCode: string,
    body: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const parsed = capacitySetSchema.parse(body);
    return withTransaction(pool, async (client) => {
      const item = await setItemCapacity(client, itemCode, parsed.litres);
      if (!item) {
        throw new StockMasterServiceError(
          'not-found',
          'That item is not a fridge or freezer in the stock master.',
        );
      }
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.capacity_set',
        targetType: 'stock_item',
        metadata: { itemCode: item.itemCode, litres: parsed.litres, source: item.capacitySource },
        requestId,
      });
      return item;
    });
  }

  async function capacityRecalculate(profileId: string, requestId: string = randomUUID()) {
    return withTransaction(pool, async (client) => {
      const result = await recalculateCapacity(client);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'stock.capacity_recalculated',
        targetType: 'stock_master',
        metadata: result,
        requestId,
      });
      return { ...result, counts: await capacityCounts(client) };
    });
  }

  return {
    upload,
    download,
    supplierTemplate,
    capacityList,
    capacitySet,
    capacityDownload,
    capacityRecalculate,
    status: async () => ({
      ...(await stockStatus(pool)),
      capacityCounts: await capacityCounts(pool),
    }),
    async search(query: unknown) {
      const parsed = searchQuerySchema.parse(query);
      return {
        items: await searchStockItems(pool, {
          query: parsed.q,
          limit: parsed.limit,
          brand: parsed.brand,
          group: parsed.group,
        }),
      };
    },
    facets: () => stockFacets(pool),
  };
}

export type StockMasterService = ReturnType<typeof createStockMasterService>;
