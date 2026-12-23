/**
 * How deliveries end, to compare carriers and wilayas: the parcels sent in
 * the last days, by who carries them and where they go, and what became of
 * each by its order's stage. A parcel its carrier cancelled never left, so it
 * is not one that was sent.
 */
import { inArray, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { orders, shipments } from "../db/schema";
import { RETURNED_STAGES, type ResultWindow } from "../orders/delivery-record";
import type { OrderStage } from "../orders/stage";
import { orderStageSql } from "../orders/stage-sql";
import { addDays, nextStoreDay, storeDateOf, storeDayOf, storeDayStart } from "../time/store-day";

/** The parcels one carrier, or one of the store's drivers, took to one wilaya. */
export interface DeliveryResult {
  kind: "carrier" | "driver";
  carrierId: string;
  carrierName: string;
  /** Null for an order without a wilaya. */
  wilayaId: number | null;
  delivered: number;
  /** Coming back, or back. */
  returned: number;
  onTheWay: number;
  /** The days its delivered parcels took from the handoff to the customer, added up; a carrier that dates one before its handoff adds none. */
  daysToDeliver: number;
}

export interface DeliveryResults {
  /** First and last store day the parcels were sent, both included; the last is today. */
  from: string;
  to: string;
  results: DeliveryResult[];
}

const ON_THE_WAY: readonly OrderStage[] = ["in_transit", "out_for_delivery"];

const at = (stages: readonly OrderStage[]): SQL => inArray(sql`stage`, [...stages]);

/** What became of a group of parcels, from the rows of `sentParcels`. */
const outcomes = sql`sum(stage = 'delivered') as delivered, sum(${at(RETURNED_STAGES)}) as returned, sum(${at(ON_THE_WAY)}) as on_the_way, total(case when stage = 'delivered' then days end) as days`;

/** One row for each parcel a carrier or a driver took on store days `from` to `to`: who took it, where to, the day, its order's stage, and the days it took. */
const sentParcels = (from: string, to: string): SQL => sql`
  select ${shipments.kind} as kind, coalesce(${shipments.companyId}, ${shipments.driverId}) as carrier_id, ${orders.wilayaId} as wilaya_id, ${storeDateOf("shipments.created_at")} as date, ${orderStageSql()} as stage,
    max(julianday(${shipments.deliveredAt}) - julianday(${shipments.createdAt}), 0) as days
  from ${shipments} join ${orders} on ${orders.id} = ${shipments.orderId}
  where ${shipments.handoffState} = 'accepted' and ${shipments.createdAt} >= ${storeDayStart(from)} and ${shipments.createdAt} < ${storeDayStart(nextStoreDay(to))}`;

const windowOf = (window: ResultWindow, now: Date) => {
  const to = storeDayOf(now.toISOString());
  return { from: addDays(to, 1 - window), to };
};

export async function deliveryResults(db: AppDb, window: ResultWindow, now: Date = new Date()): Promise<DeliveryResults> {
  const { from, to } = windowOf(window, now);
  const results = await db.all<DeliveryResult>(sql`
    with sent as (${sentParcels(from, to)}), counted as (select kind, carrier_id, wilaya_id, ${outcomes} from sent group by kind, carrier_id, wilaya_id)
    select counted.kind, carrier_id as "carrierId", coalesce(c.name, trim(d.first_name || ' ' || d.last_name)) as "carrierName", wilaya_id as "wilayaId", delivered, returned, on_the_way as "onTheWay", days as "daysToDeliver"
    from counted
    left join delivery_companies c on counted.kind = 'carrier' and c.id = carrier_id
    left join drivers d on counted.kind = 'driver' and d.id = carrier_id
    where delivered + returned + on_the_way > 0
    order by delivered + returned + on_the_way desc, carrier_id, wilaya_id`);
  return { from, to, results };
}

/** What became of parcels, as `DeliveryResult` counts them. */
export type DeliveryOutcome = Pick<DeliveryResult, "delivered" | "returned" | "onTheWay" | "daysToDeliver">;

export interface DeliveryDay extends DeliveryOutcome {
  /** The store day they were handed off. */
  date: string;
}

export interface DeliveryDays {
  from: string;
  to: string;
  /** Days with at least one parcel sent, oldest first. */
  days: DeliveryDay[];
  /** The same number of days just before. */
  previous: DeliveryOutcome;
}

/** Whose parcels, and where to; what is left out is every one of them. */
export interface DeliveryFilter {
  carrier?: Pick<DeliveryResult, "kind" | "carrierId">;
  /** Null for the orders without a wilaya. */
  wilayaId?: number | null;
}

/** The same parcels as `deliveryResults`, by the day they were handed off, with the days before to compare them with. */
export async function deliveryDays(db: AppDb, window: ResultWindow, { carrier, wilayaId }: DeliveryFilter = {}, now: Date = new Date()): Promise<DeliveryDays> {
  const { from, to } = windowOf(window, now);
  const rows = await db.all<DeliveryDay>(sql`
    with sent as (${sentParcels(addDays(from, -window), to)}), counted as (
      select date, ${outcomes} from sent
      where ${carrier ? sql`kind = ${carrier.kind} and carrier_id = ${carrier.carrierId}` : sql`true`} and ${wilayaId === undefined ? sql`true` : sql`wilaya_id is ${wilayaId}`}
      group by date
    )
    select date, delivered, returned, on_the_way as "onTheWay", days as "daysToDeliver" from counted where delivered + returned + on_the_way > 0 order by date`);
  const previous: DeliveryOutcome = { delivered: 0, returned: 0, onTheWay: 0, daysToDeliver: 0 };
  for (const { date, ...outcome } of rows) {
    if (date >= from) continue;
    for (const part of Object.keys(previous) as Array<keyof DeliveryOutcome>) previous[part] += outcome[part];
  }
  return { from, to, days: rows.filter(({ date }) => date >= from), previous };
}
