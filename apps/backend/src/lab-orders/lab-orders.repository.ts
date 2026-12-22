import { Injectable } from '@nestjs/common';
import { AppException } from '../common/app-exception';
import { Database } from '../db/database';
import {
  OPEN_LAB_ORDER_GROUPS,
  OPEN_LAB_ORDER_STATUSES,
  TAT_TIER_HOURS,
  type IngestionReceiptRecord,
  type LabOrderRecord,
  type LabOrdersFilter,
  type LabOrderStatus,
  type OpenLabOrderCounts,
} from './lab-orders.schemas';
import { AT_RISK_SHARE, deadlineMsOf, openGroupOf } from './turnaround';

export interface TatSweepResult {
  breachedCount: number;
  breachedOrderIds: string[];
}

export interface OpenLabOrders {
  /** One page, in the order of spec 066 section 8.1. */
  orders: LabOrderRecord[];
  /** Over every match, not the page. */
  counts: OpenLabOrderCounts;
}

export type ReceiptDecision = (order: LabOrderRecord, receipts: readonly IngestionReceiptRecord[]) => IngestionReceiptRecord;

export abstract class LabOrdersRepository {
  abstract createOrder(record: LabOrderRecord): Promise<LabOrderRecord>;
  abstract findOrderById(tenantId: string, id: string): Promise<LabOrderRecord | null>;
  abstract findOrderByNumber(tenantId: string, orderNumber: string): Promise<LabOrderRecord | null>;
  /** Newest first. */
  abstract listOrders(tenantId: string, query: LabOrdersFilter & { status?: LabOrderStatus | undefined }): Promise<LabOrderRecord[]>;
  /** The open orders by group, then earliest deadline, then id. Grouped, counted and ordered before the page is cut, as of `nowMs`. */
  abstract listOpenOrders(tenantId: string, filter: LabOrdersFilter, nowMs: number): Promise<OpenLabOrders>;
  abstract markOrderResulted(
    tenantId: string,
    orderId: string,
    fillerOrderNumber: string | null,
    resultedAt: string,
    linkedReportId?: string | null,
  ): Promise<LabOrderRecord | null>;
  abstract sweepTatBreaches(tenantId: string, nowIso: string): Promise<TatSweepResult>;
  /**
   * Stores the receipt `decide` returns, unless it is one the order already has. `decide` sees the order and its receipts, newest first,
   * while the order is locked, so two messages that arrive together are decided one after the other.
   */
  abstract recordReceipt(tenantId: string, orderId: string, decide: ReceiptDecision): Promise<{ order: LabOrderRecord; receipt: IngestionReceiptRecord; isNew: boolean } | null>;
  abstract listReceiptsForOrder(tenantId: string, orderId: string): Promise<IngestionReceiptRecord[]>;
  /** One tenant's ingestion receipts, oldest first, in fixed-size pages. */
  abstract listReceipts(tenantId: string, page: { offset: number; limit: number }): Promise<IngestionReceiptRecord[]>;
}

const OPEN_TAT_STATUSES = new Set<LabOrderStatus>(['submitted', 'specimen-received', 'in-progress']);

@Injectable()
export class InMemoryLabOrdersRepository extends LabOrdersRepository {
  private readonly orders = new Map<string, LabOrderRecord>();
  private readonly receipts = new Map<string, IngestionReceiptRecord>();

  async createOrder(record: LabOrderRecord): Promise<LabOrderRecord> {
    for (const existing of this.orders.values()) {
      if (existing.tenantId === record.tenantId && existing.orderNumber === record.orderNumber) {
        throw AppException.conflict('An order with this orderNumber already exists in this organization.');
      }
    }
    const copy = structuredClone(record);
    this.orders.set(record.id, copy);
    return structuredClone(copy);
  }

  async findOrderById(tenantId: string, id: string): Promise<LabOrderRecord | null> {
    const found = this.orders.get(id);
    if (!found || found.tenantId !== tenantId) return null;
    return structuredClone(found);
  }

  async findOrderByNumber(tenantId: string, orderNumber: string): Promise<LabOrderRecord | null> {
    for (const order of this.orders.values()) {
      if (order.tenantId === tenantId && order.orderNumber === orderNumber) {
        return structuredClone(order);
      }
    }
    return null;
  }

  private matching(tenantId: string, filter: LabOrdersFilter): LabOrderRecord[] {
    return Array.from(this.orders.values())
      .filter((o) => o.tenantId === tenantId)
      .filter((o) => (!filter.patientId ? true : o.patientId === filter.patientId))
      .filter((o) => (filter.createdBy === undefined ? true : o.createdBy === filter.createdBy));
  }

  async listOrders(tenantId: string, query: LabOrdersFilter & { status?: LabOrderStatus | undefined }): Promise<LabOrderRecord[]> {
    const offset = query.offset ?? 0;
    return this.matching(tenantId, query)
      .filter((o) => (!query.status ? true : o.status === query.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(offset, offset + query.limit)
      .map((o) => structuredClone(o));
  }

  async listOpenOrders(tenantId: string, filter: LabOrdersFilter, nowMs: number): Promise<OpenLabOrders> {
    const offset = filter.offset ?? 0;
    const open = this.matching(tenantId, filter)
      .filter((o) => (OPEN_LAB_ORDER_STATUSES as readonly LabOrderStatus[]).includes(o.status))
      .map((order) => ({ order, group: openGroupOf(order, nowMs), deadlineMs: deadlineMsOf(order) }));
    const counts: OpenLabOrderCounts = { attention: 0, lateOrAtRisk: 0, onTrack: 0, notSubmitted: 0 };
    for (const { group } of open) counts[group] += 1;
    open.sort(
      (a, b) =>
        OPEN_LAB_ORDER_GROUPS.indexOf(a.group) - OPEN_LAB_ORDER_GROUPS.indexOf(b.group) ||
        a.deadlineMs - b.deadlineMs ||
        (a.order.id < b.order.id ? -1 : a.order.id > b.order.id ? 1 : 0),
    );
    return { orders: open.slice(offset, offset + filter.limit).map(({ order }) => structuredClone(order)), counts };
  }

  async markOrderResulted(tenantId: string, orderId: string, fillerOrderNumber: string | null, resultedAt: string, linkedReportId?: string | null): Promise<LabOrderRecord | null> {
    const existing = this.orders.get(orderId);
    if (!existing || existing.tenantId !== tenantId) return null;
    existing.status = 'resulted';
    existing.fillerOrderNumber = fillerOrderNumber ?? existing.fillerOrderNumber;
    existing.linkedReportId = linkedReportId ?? existing.linkedReportId;
    existing.resultedAt = existing.resultedAt ?? resultedAt;
    existing.updatedAt = resultedAt;
    return structuredClone(existing);
  }

  async sweepTatBreaches(tenantId: string, nowIso: string): Promise<TatSweepResult> {
    const nowMs = Date.parse(nowIso);
    const breachedOrderIds: string[] = [];
    for (const order of this.orders.values()) {
      if (order.tenantId !== tenantId) continue;
      if (!OPEN_TAT_STATUSES.has(order.status) || order.resultedAt !== null || order.tatBreachedAt !== null) continue;
      const startMs = Date.parse(order.submittedAt ?? order.createdAt);
      const deadlineMs = startMs + TAT_TIER_HOURS[order.tatTier] * 3_600_000;
      if (Number.isFinite(deadlineMs) && nowMs >= deadlineMs) {
        order.tatBreachedAt = nowIso;
        order.updatedAt = nowIso;
        breachedOrderIds.push(order.id);
      }
    }
    breachedOrderIds.sort();
    return { breachedCount: breachedOrderIds.length, breachedOrderIds };
  }

  async recordReceipt(tenantId: string, orderId: string, decide: ReceiptDecision) {
    const order = this.orders.get(orderId);
    if (!order || order.tenantId !== tenantId) return null;
    // Insertion order reversed, then a stable sort: newest first, also for two receipts of the same millisecond.
    const receipts = Array.from(this.receipts.values())
      .filter((r) => r.tenantId === tenantId && r.orderId === orderId)
      .reverse()
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const receipt = decide(structuredClone(order), structuredClone(receipts));
    const isNew = !this.receipts.has(receipt.id);
    if (isNew) this.receipts.set(receipt.id, structuredClone(receipt));
    return { order: structuredClone(order), receipt: structuredClone(receipt), isNew };
  }

  async listReceiptsForOrder(tenantId: string, orderId: string): Promise<IngestionReceiptRecord[]> {
    return Array.from(this.receipts.values())
      .filter((r) => r.tenantId === tenantId && r.orderId === orderId)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .map((r) => structuredClone(r));
  }

  async listReceipts(tenantId: string, page: { offset: number; limit: number }): Promise<IngestionReceiptRecord[]> {
    return Array.from(this.receipts.values())
      .filter((r) => r.tenantId === tenantId)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
      .slice(page.offset, page.offset + page.limit)
      .map((r) => structuredClone(r));
  }
}

interface OrderRow {
  id: string;
  tenant_id: string;
  patient_id: string;
  created_by: string;
  order_number: string;
  filler_order_number: string | null;
  channel: LabOrderRecord['channel'];
  status: LabOrderStatus;
  panel_code: string;
  panel_display: string;
  target_genes: string[];
  specimen_type: LabOrderRecord['specimenType'];
  priority: LabOrderRecord['priority'];
  tat_tier: LabOrderRecord['tatTier'];
  consent_record_id: string;
  assay_manifest_id: string | null;
  outbound_payload_sha256: string;
  linked_report_id: string | null;
  tat_breached_at: Date | null;
  submitted_at: Date | null;
  resulted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface ReceiptRow {
  id: string;
  tenant_id: string;
  order_id: string | null;
  created_by: string;
  channel: IngestionReceiptRecord['channel'];
  status: IngestionReceiptRecord['status'];
  raw_payload_sha256: string;
  raw_payload_bytes: number;
  source_report_id: string | null;
  placer_order_number: string | null;
  filler_order_number: string | null;
  hold_reasons: IngestionReceiptRecord['holdReasons'];
  canonical_result: IngestionReceiptRecord['canonicalResult'];
  audit_attachments: IngestionReceiptRecord['auditAttachments'];
  received_at: Date;
}

function mapOrderRow(row: OrderRow): LabOrderRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    patientId: row.patient_id,
    createdBy: row.created_by,
    orderNumber: row.order_number,
    fillerOrderNumber: row.filler_order_number,
    channel: row.channel,
    status: row.status,
    panelCode: row.panel_code,
    panelDisplay: row.panel_display,
    targetGenes: row.target_genes,
    specimenType: row.specimen_type,
    priority: row.priority,
    tatTier: row.tat_tier,
    consentRecordId: row.consent_record_id,
    assayManifestId: row.assay_manifest_id,
    outboundPayloadSha256: row.outbound_payload_sha256,
    linkedReportId: row.linked_report_id ?? null,
    tatBreachedAt: row.tat_breached_at ? row.tat_breached_at.toISOString() : null,
    submittedAt: row.submitted_at ? row.submitted_at.toISOString() : null,
    resultedAt: row.resulted_at ? row.resulted_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapReceiptRow(row: ReceiptRow): IngestionReceiptRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    orderId: row.order_id,
    createdBy: row.created_by,
    channel: row.channel,
    status: row.status,
    rawPayloadSha256: row.raw_payload_sha256,
    rawPayloadBytes: row.raw_payload_bytes,
    sourceReportId: row.source_report_id,
    placerOrderNumber: row.placer_order_number,
    fillerOrderNumber: row.filler_order_number,
    holdReasons: row.hold_reasons,
    canonicalResult: row.canonical_result,
    auditAttachments: row.audit_attachments,
    receivedAt: row.received_at.toISOString(),
  };
}

@Injectable()
export class PostgresLabOrdersRepository extends LabOrdersRepository {
  constructor(private readonly db: Database) {
    super();
  }

  async createOrder(record: LabOrderRecord): Promise<LabOrderRecord> {
    try {
      return await this.db.withTenant(record.tenantId, async (c) => {
        const { rows } = await c.query<OrderRow>(
          `INSERT INTO pgx_lab_orders (
             id, tenant_id, patient_id, created_by, order_number, filler_order_number, channel, status,
             panel_code, panel_display, target_genes, specimen_type, priority, tat_tier, consent_record_id,
             assay_manifest_id, outbound_payload_sha256, linked_report_id, tat_breached_at, submitted_at, resulted_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12, $13, $14, $15,
             $16, $17, $18, $19, $20, $21, $22, $23
           ) RETURNING *`,
          [
            record.id,
            record.tenantId,
            record.patientId,
            record.createdBy,
            record.orderNumber,
            record.fillerOrderNumber,
            record.channel,
            record.status,
            record.panelCode,
            record.panelDisplay,
            record.targetGenes,
            record.specimenType,
            record.priority,
            record.tatTier,
            record.consentRecordId,
            record.assayManifestId,
            record.outboundPayloadSha256,
            record.linkedReportId,
            record.tatBreachedAt,
            record.submittedAt,
            record.resultedAt,
            record.createdAt,
            record.updatedAt,
          ],
        );
        return mapOrderRow(rows[0]!);
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === '23505') {
        throw AppException.conflict('An order with this orderNumber already exists in this organization.');
      }
      throw error;
    }
  }

  async findOrderById(tenantId: string, id: string): Promise<LabOrderRecord | null> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<OrderRow>('SELECT * FROM pgx_lab_orders WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return rows[0] ? mapOrderRow(rows[0]) : null;
    });
  }

  async findOrderByNumber(tenantId: string, orderNumber: string): Promise<LabOrderRecord | null> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<OrderRow>('SELECT * FROM pgx_lab_orders WHERE tenant_id = $1 AND order_number = $2', [tenantId, orderNumber]);
      return rows[0] ? mapOrderRow(rows[0]) : null;
    });
  }

  async listOrders(tenantId: string, query: LabOrdersFilter & { status?: LabOrderStatus | undefined }): Promise<LabOrderRecord[]> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<OrderRow>(
        `SELECT * FROM pgx_lab_orders
          WHERE tenant_id = $1
            AND ($2::uuid IS NULL OR patient_id = $2::uuid)
            AND ($3::text IS NULL OR status = $3::text)
            AND ($5::text IS NULL OR created_by = $5::text)
          ORDER BY created_at DESC
          LIMIT $4 OFFSET $6`,
        [tenantId, query.patientId ?? null, query.status ?? null, query.limit, query.createdBy ?? null, query.offset ?? 0],
      );
      return rows.map(mapOrderRow);
    });
  }

  async listOpenOrders(tenantId: string, filter: LabOrdersFilter, nowMs: number): Promise<OpenLabOrders> {
    const tiers = Object.entries(TAT_TIER_HOURS);
    return this.db.withTenant(tenantId, async (c) => {
      // One statement, so the counts and the page are of the same moment. `totals` always has its one row: a page past the end still has its
      // counts, with no order beside them. The elapsed hours are turnaroundOf's, step for step in the same double arithmetic: milliseconds
      // (a stored microsecond is dropped, as the driver drops it), then hours rounded to 0.01.
      const { rows } = await c.query<{ [K in keyof OrderRow]: OrderRow[K] | null } & Record<'n_attention' | 'n_late' | 'n_on_track' | 'n_not_submitted', number>>(
        `WITH timed AS (
           SELECT o.*, tier.hours,
                  date_trunc('milliseconds', COALESCE(o.submitted_at, o.created_at)) AS started_at,
                  floor(($5::bigint - floor(extract(epoch FROM COALESCE(o.submitted_at, o.created_at)) * 1000))::float8 / 3600000 * 100 + 0.5) / 100 AS elapsed_hours
             FROM pgx_lab_orders o
             JOIN unnest($6::text[], $7::float8[]) AS tier(name, hours) ON tier.name = o.tat_tier
            WHERE o.tenant_id = $1
              AND o.status = ANY ($2::text[])
              AND ($3::uuid IS NULL OR o.patient_id = $3::uuid)
              AND ($4::text IS NULL OR o.created_by = $4::text)
         ), grouped AS MATERIALIZED (
           SELECT timed.*,
                  started_at + hours * interval '1 hour' AS deadline_at,
                  CASE WHEN status = 'failed' THEN 1
                       WHEN status = 'draft' THEN 4
                       WHEN tat_breached_at IS NOT NULL OR elapsed_hours >= hours * $8::float8 THEN 2
                       ELSE 3 END AS group_rank
             FROM timed
         ), totals AS (
           SELECT count(*) FILTER (WHERE group_rank = 1)::int AS n_attention,
                  count(*) FILTER (WHERE group_rank = 2)::int AS n_late,
                  count(*) FILTER (WHERE group_rank = 3)::int AS n_on_track,
                  count(*) FILTER (WHERE group_rank = 4)::int AS n_not_submitted
             FROM grouped
         ), page AS (
           SELECT * FROM grouped ORDER BY group_rank, deadline_at, id LIMIT $9 OFFSET $10
         )
         SELECT totals.*, page.* FROM totals LEFT JOIN page ON true
          ORDER BY page.group_rank, page.deadline_at, page.id`,
        [
          tenantId,
          OPEN_LAB_ORDER_STATUSES,
          filter.patientId ?? null,
          filter.createdBy ?? null,
          nowMs,
          tiers.map(([name]) => name),
          tiers.map(([, hours]) => hours),
          AT_RISK_SHARE,
          filter.limit,
          filter.offset ?? 0,
        ],
      );
      const totals = rows[0]!;
      return {
        orders: rows.filter((row): row is OrderRow & typeof row => row.id !== null).map(mapOrderRow),
        counts: { attention: totals.n_attention, lateOrAtRisk: totals.n_late, onTrack: totals.n_on_track, notSubmitted: totals.n_not_submitted },
      };
    });
  }

  async markOrderResulted(tenantId: string, orderId: string, fillerOrderNumber: string | null, resultedAt: string, linkedReportId?: string | null): Promise<LabOrderRecord | null> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<OrderRow>(
        `UPDATE pgx_lab_orders
            SET status = 'resulted',
                filler_order_number = COALESCE($3, filler_order_number),
                linked_report_id = COALESCE($5, linked_report_id),
                resulted_at = COALESCE(resulted_at, $4),
                updated_at = $4
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [tenantId, orderId, fillerOrderNumber, resultedAt, linkedReportId ?? null],
      );
      return rows[0] ? mapOrderRow(rows[0]) : null;
    });
  }

  async sweepTatBreaches(tenantId: string, nowIso: string): Promise<TatSweepResult> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `UPDATE pgx_lab_orders
            SET tat_breached_at = $2::timestamptz,
                updated_at = $2::timestamptz
          WHERE tenant_id = $1
            AND status IN ('submitted', 'specimen-received', 'in-progress')
            AND resulted_at IS NULL
            AND tat_breached_at IS NULL
            AND COALESCE(submitted_at, created_at) + (
              CASE tat_tier
                WHEN 'rapid-24h' THEN interval '24 hours'
                WHEN 'expedited-48h' THEN interval '48 hours'
                ELSE interval '120 hours'
              END
            ) <= $2::timestamptz
          RETURNING id`,
        [tenantId, nowIso],
      );
      const breachedOrderIds = rows.map((r) => r.id).sort();
      return { breachedCount: breachedOrderIds.length, breachedOrderIds };
    });
  }

  async recordReceipt(tenantId: string, orderId: string, decide: ReceiptDecision) {
    return this.db.withTenant(tenantId, async (c) => {
      const locked = await c.query<OrderRow>('SELECT * FROM pgx_lab_orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, orderId]);
      if (!locked.rows[0]) return null;
      const order = mapOrderRow(locked.rows[0]);
      const stored = await c.query<ReceiptRow>('SELECT * FROM pgx_ingestion_receipts WHERE tenant_id = $1 AND order_id = $2 ORDER BY received_at DESC', [tenantId, orderId]);
      const receipts = stored.rows.map(mapReceiptRow);
      const record = decide(order, receipts);
      if (receipts.some((receipt) => receipt.id === record.id)) return { order, receipt: record, isNew: false };
      const { rows } = await c.query<ReceiptRow>(
        `INSERT INTO pgx_ingestion_receipts (
           id, tenant_id, order_id, created_by, channel, status, raw_payload_sha256, raw_payload_bytes,
           source_report_id, placer_order_number, filler_order_number, hold_reasons, canonical_result,
           audit_attachments, received_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           $9, $10, $11, $12::jsonb, $13::jsonb,
           $14::jsonb, $15
         ) RETURNING *`,
        [
          record.id,
          record.tenantId,
          record.orderId,
          record.createdBy,
          record.channel,
          record.status,
          record.rawPayloadSha256,
          record.rawPayloadBytes,
          record.sourceReportId,
          record.placerOrderNumber,
          record.fillerOrderNumber,
          JSON.stringify(record.holdReasons),
          JSON.stringify(record.canonicalResult),
          JSON.stringify(record.auditAttachments),
          record.receivedAt,
        ],
      );
      return { order, receipt: mapReceiptRow(rows[0]!), isNew: true };
    });
  }

  async listReceiptsForOrder(tenantId: string, orderId: string): Promise<IngestionReceiptRecord[]> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<ReceiptRow>(
        `SELECT * FROM pgx_ingestion_receipts
          WHERE tenant_id = $1 AND order_id = $2
          ORDER BY received_at DESC`,
        [tenantId, orderId],
      );
      return rows.map(mapReceiptRow);
    });
  }

  async listReceipts(tenantId: string, page: { offset: number; limit: number }): Promise<IngestionReceiptRecord[]> {
    return this.db.withTenant(tenantId, async (c) => {
      const { rows } = await c.query<ReceiptRow>(
        `SELECT * FROM pgx_ingestion_receipts
          WHERE tenant_id = $1
          ORDER BY received_at ASC
          LIMIT $2 OFFSET $3`,
        [tenantId, page.limit, page.offset],
      );
      return rows.map(mapReceiptRow);
    });
  }
}
