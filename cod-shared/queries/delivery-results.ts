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
import { addDays, nextStoreDay, storeDayOf, storeDayStart } from "../time/store-day";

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

export async function deliveryResults(db: AppDb, window: ResultWindow, now: Date = new Date()): Promise<DeliveryResults> {
  const to = storeDayOf(now.toISOString());
  const from = addDays(to, 1 - window);
  const at = (stages: readonly OrderStage[]): SQL => inArray(sql`stage`, [...stages]);
  const results = await db.all<DeliveryResult>(sql`
    with sent as (
      select ${shipments.kind} as kind, coalesce(${shipments.companyId}, ${shipments.driverId}) as carrier_id, ${orders.wilayaId} as wilaya_id, ${orderStageSql()} as stage,
        max(julianday(${shipments.deliveredAt}) - julianday(${shipments.createdAt}), 0) as days
      from ${shipments} join ${orders} on ${orders.id} = ${shipments.orderId}
      where ${shipments.handoffState} = 'accepted' and ${shipments.createdAt} >= ${storeDayStart(from)} and ${shipments.createdAt} < ${storeDayStart(nextStoreDay(to))}
    ), counted as (
      select kind, carrier_id, wilaya_id, sum(stage = 'delivered') as delivered, sum(${at(RETURNED_STAGES)}) as returned, sum(${at(ON_THE_WAY)}) as on_the_way, total(case when stage = 'delivered' then days end) as days
      from sent group by kind, carrier_id, wilaya_id
    )
    select counted.kind, carrier_id as "carrierId", coalesce(c.name, trim(d.first_name || ' ' || d.last_name)) as "carrierName", wilaya_id as "wilayaId", delivered, returned, on_the_way as "onTheWay", days as "daysToDeliver"
    from counted
    left join delivery_companies c on counted.kind = 'carrier' and c.id = carrier_id
    left join drivers d on counted.kind = 'driver' and d.id = carrier_id
    where delivered + returned + on_the_way > 0
    order by delivered + returned + on_the_way desc, carrier_id, wilaya_id`);
  return { from, to, results };
}
