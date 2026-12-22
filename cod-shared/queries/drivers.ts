/**
 * Drivers Queries
 *
 * Drivers are not linked to shipping profiles (those define customer pricing).
 * Per-wilaya driver pay is stored in `driver_compensations` — sparse: a missing
 * row means the store has not configured pay for this driver in that wilaya
 * (assignment still works at driverFee = 0).
 *
 * deleteDriver stays in cod-server because it raises ConflictError.
 */

import { eq, and, count, sql, desc, exists, getTableColumns, inArray, isNotNull, notExists } from "drizzle-orm";
import { drivers, driverCompensations, driverPaymentLines, wilayas, orders, shipments } from "../db/schema";
import type { AppDb } from "../db/client";
import { searchIn } from "./search";
import { orderStageSql } from "../orders/stage-sql";

export interface DriverFilters {
  wilayaId?: number;
  status?: "available" | "busy" | "inactive";
  vehicleType?: "motorcycle" | "car" | "van";
  search?: string;
  limit?: number;
  offset?: number;
}

export interface CreateDriverData {
  firstName: string;
  lastName: string;
  phone: string;
  phone2?: string | null;
  vehicleType?: "motorcycle" | "car" | "van" | null;
  status: "available" | "busy" | "inactive";
  notes?: string | null;
}

export interface UpdateDriverData {
  firstName?: string;
  lastName?: string;
  phone?: string;
  phone2?: string | null;
  vehicleType?: "motorcycle" | "car" | "van" | null;
  notes?: string | null;
}

/** A shipment still out: not delivered, returned or cancelled. */
const OPEN_SHIPMENT = sql`${shipments.deliveredAt} is null and ${shipments.returnedAt} is null and ${shipments.cancelledAt} is null`;

export async function getAllDrivers(db: AppDb, filters?: DriverFilters) {
  const conditions = [];

  if (filters?.status) {
    conditions.push(eq(drivers.status, filters.status));
  }

  if (filters?.vehicleType) {
    conditions.push(eq(drivers.vehicleType, filters.vehicleType));
  }

  const searched = searchIn(filters?.search, { text: [drivers.firstName, drivers.lastName], phones: [drivers.phone] });
  if (searched) conditions.push(searched);

  if (filters?.wilayaId) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(driverCompensations)
          .where(
            and(
              eq(driverCompensations.driverId, drivers.id),
              eq(driverCompensations.wilayaId, filters.wilayaId),
            ),
          ),
      ),
    );
  }

  const limit = filters?.limit ?? 50;
  const offset = filters?.offset ?? 0;

  // One trip: each count is read through an index (the pay grid's
  // driver/wilaya key, and shipments_driver_open), never a scan.
  const rows = await db
    .select({
      ...getTableColumns(drivers),
      compensationWilayaCount: sql<number>`(select count(*) from ${driverCompensations} where ${driverCompensations.driverId} = "drivers"."id")`,
      openShipmentCount: sql<number>`(select count(*) from ${shipments} where ${shipments.driverId} = "drivers"."id" and ${OPEN_SHIPMENT})`,
    })
    .from(drivers)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .limit(limit)
    .offset(offset)
    .all();

  return rows.map((d) => ({ ...d, compensationWilayaCount: Number(d.compensationWilayaCount), openShipmentCount: Number(d.openShipmentCount) }));
}


/**
 * Driver cash reconciliation: the driver's denormalized pendingCash counter
 * against what it should be — the cash of their delivered shipments not yet
 * handed over (no `cod` settlement line). drift ≠ 0 means the counter and the
 * shipments disagree (an old bug, a manual D1 edit); surfaced so ops can see it.
 */
export async function getDriverCashReconciliation(db: AppDb, driverId: string) {
  const [driverRow, pendingRow] = await Promise.all([
    db.select({ pendingCash: drivers.pendingCash }).from(drivers).where(eq(drivers.id, driverId)).get(),
    db
      .select({ total: sql<number>`coalesce(sum(${shipments.codAmount}), 0)`, c: count() })
      .from(shipments)
      .where(
        and(
          eq(shipments.kind, "driver"),
          eq(shipments.driverId, driverId),
          isNotNull(shipments.deliveredAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(driverPaymentLines)
              .where(and(eq(driverPaymentLines.shipmentId, shipments.id), eq(driverPaymentLines.component, "cod"))),
          ),
        ),
      )
      .get(),
  ]);

  const pendingCash = Number(driverRow?.pendingCash ?? 0);
  const pendingOrdersTotal = Number(pendingRow?.total ?? 0);
  const pendingOrdersCount = Number(pendingRow?.c ?? 0);

  return {
    pendingCash,
    pendingOrdersTotal,
    pendingOrdersCount,
    drift: pendingCash - pendingOrdersTotal,
  };
}

/** How many recent shipments a driver's detail lists. */
export const RECENT_SHIPMENTS = 10;

/** A driver's most recent shipments, newest first, with their order. */
export function getRecentDriverShipments(db: AppDb, driverId: string, limit = RECENT_SHIPMENTS) {
  return db
    .select({
      id: shipments.id,
      orderId: shipments.orderId,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      wilayaId: orders.wilayaId,
      deliveryType: shipments.deliveryType,
      codAmount: shipments.codAmount,
      driverFee: shipments.driverFee,
      providerStatus: shipments.providerStatus,
      outForDeliveryAt: shipments.outForDeliveryAt,
      deliveredAt: shipments.deliveredAt,
      returnedAt: shipments.returnedAt,
      deliveryAttempts: shipments.deliveryAttempts,
      stage: orderStageSql(),
      createdAt: shipments.createdAt,
    })
    .from(shipments)
    .innerJoin(orders, eq(orders.id, shipments.orderId))
    .where(eq(shipments.driverId, driverId))
    .orderBy(desc(shipments.createdAt))
    .limit(limit)
    .all();
}

export async function getDriverById(db: AppDb, driverId: string) {
  const driver = await db
    .select()
    .from(drivers)
    .where(eq(drivers.id, driverId))
    .get();

  if (!driver) return null;

  const compStats = await db
    .select({
      c: count(),
      totalFee: sql<number>`coalesce(sum(${driverCompensations.feePerDelivery}), 0)`,
    })
    .from(driverCompensations)
    .where(eq(driverCompensations.driverId, driverId))
    .get();

  const [recentShipments, openShipments, cashReconciliation] = await Promise.all([
    getRecentDriverShipments(db, driverId),
    db
      .select({ c: count() })
      .from(shipments)
      .where(and(eq(shipments.driverId, driverId), OPEN_SHIPMENT))
      .get(),
    getDriverCashReconciliation(db, driverId),
  ]);

  return {
    ...driver,
    compensationWilayaCount: compStats?.c ?? 0,
    recentShipments,
    openShipmentCount: Number(openShipments?.c ?? 0),
    cashReconciliation,
  };
}

export async function createDriver(db: AppDb, data: CreateDriverData) {
  // Check for duplicate phone number
  const existingDriver = await db
    .select({ id: drivers.id, phone: drivers.phone })
    .from(drivers)
    .where(eq(drivers.phone, data.phone))
    .get();

  if (existingDriver) {
    throw new Error(`Driver with phone "${data.phone}" already exists`);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.insert(drivers).values({
    id,
    firstName: data.firstName,
    lastName: data.lastName,
    phone: data.phone,
    phone2: data.phone2 ?? null,
    vehicleType: data.vehicleType ?? null,
    status: data.status,
    totalDelivered: 0,
    totalEarnings: 0,
    pendingCash: 0,
    totalPaid: 0,
    notes: data.notes ?? null,
    createdAt: now,
    updatedAt: now,
  });

  return getDriverById(db, id);
}

export async function updateDriver(db: AppDb, driverId: string, data: UpdateDriverData) {
  const existing = await getDriverById(db, driverId);
  if (!existing) return null;

  // Check for duplicate phone if phone is being updated
  if (data.phone && data.phone !== existing.phone) {
    const duplicateDriver = await db
      .select({ id: drivers.id, phone: drivers.phone })
      .from(drivers)
      .where(eq(drivers.phone, data.phone))
      .get();

    if (duplicateDriver) {
      throw new Error(`Driver with phone "${data.phone}" already exists`);
    }
  }

  const now = new Date().toISOString();

  await db
    .update(drivers)
    .set({ ...data, updatedAt: now })
    .where(eq(drivers.id, driverId));

  return getDriverById(db, driverId);
}

export async function updateDriverStatus(
  db: AppDb,
  driverId: string,
  status: "available" | "busy" | "inactive",
) {
  const existing = await getDriverById(db, driverId);
  if (!existing) return null;

  await db
    .update(drivers)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(drivers.id, driverId));

  return getDriverById(db, driverId);
}

// ─── Compensations ────────────────────────────────────────────────────────────

export interface DriverCompensationRow {
  wilayaId: number;
  wilayaName: string;
  wilayaNameAr: string;
  /** Null when the driver has no compensation row for this wilaya. */
  feePerDelivery: number | null;
}

/**
 * Every wilaya with the driver's configured fee (null when no row exists).
 * This is the shape the admin grid needs — always 58 rows, sparse overlay.
 */
export async function getCompensationsForDriver(
  db: AppDb,
  driverId: string,
): Promise<DriverCompensationRow[]> {
  const allWilayas = await db
    .select({ id: wilayas.id, name: wilayas.name, nameAr: wilayas.nameAr })
    .from(wilayas)
    .orderBy(wilayas.id)
    .all();

  const rows = await db
    .select()
    .from(driverCompensations)
    .where(eq(driverCompensations.driverId, driverId))
    .all();

  const feeMap = new Map(rows.map((r) => [r.wilayaId, r.feePerDelivery]));

  return allWilayas.map((w) => ({
    wilayaId: w.id,
    wilayaName: w.name,
    wilayaNameAr: w.nameAr,
    feePerDelivery: feeMap.has(w.id) ? feeMap.get(w.id)! : null,
  }));
}

export async function setCompensation(
  db: AppDb,
  driverId: string,
  wilayaId: number,
  feePerDelivery: number,
) {
  const now = new Date().toISOString();

  const existing = await db
    .select()
    .from(driverCompensations)
    .where(
      and(
        eq(driverCompensations.driverId, driverId),
        eq(driverCompensations.wilayaId, wilayaId),
      ),
    )
    .get();

  if (existing) {
    await db
      .update(driverCompensations)
      .set({ feePerDelivery, updatedAt: now })
      .where(eq(driverCompensations.id, existing.id));
  } else {
    await db.insert(driverCompensations).values({
      id: crypto.randomUUID(),
      driverId,
      wilayaId,
      feePerDelivery,
      createdAt: now,
      updatedAt: now,
    });
  }

  return db
    .select()
    .from(driverCompensations)
    .where(
      and(
        eq(driverCompensations.driverId, driverId),
        eq(driverCompensations.wilayaId, wilayaId),
      ),
    )
    .get();
}

export async function deleteCompensation(
  db: AppDb,
  driverId: string,
  wilayaId: number,
): Promise<boolean> {
  const existing = await db
    .select({ id: driverCompensations.id })
    .from(driverCompensations)
    .where(
      and(
        eq(driverCompensations.driverId, driverId),
        eq(driverCompensations.wilayaId, wilayaId),
      ),
    )
    .get();

  if (!existing) return false;

  await db.delete(driverCompensations).where(eq(driverCompensations.id, existing.id));
  return true;
}
