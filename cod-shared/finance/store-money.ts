/**
 * The store's money over its last days, each part counted on the day it
 * happened: the cash of the parcels delivered, the parcels that came back,
 * what the products sold and their delivery cost, the ads and the store's
 * other costs. It is no profit: what has no price is counted apart, never
 * at zero, and the team's pay is not in it.
 */
import { sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { AppDb } from "../db/client";
import { orders, shipments } from "../db/schema";
import { adSpendIn } from "../marketing/ad-spend";
import { deliveryCostSql } from "../orders/delivery-cost-sql";
import type { ActivityWindow } from "../queries/analytics";
import { addDays, nextStoreDay, storeDayOf, storeDayStart } from "../time/store-day";
import { fromMinor } from "./model";
import { costsSummary } from "./queries";

/** What the parcels whose delivery ended in some days came to. */
export interface EndedParcels {
  /** The cash collected, delivery fees included. */
  collected: number;
  delivered: number;
  returned: number;
}

export interface StoreMoney extends EndedParcels {
  /** First and last store day, both included; the last is today. */
  from: string;
  to: string;
  /** The same number of days just before. */
  previous: EndedParcels;
  /** What the units kept by customers cost the store. */
  goodsCost: number;
  /** Units kept whose cost is not known. */
  unknownCostUnits: number;
  /** What delivering, and bringing back, cost. */
  deliveryCost: number;
  /** Parcels delivered or returned that nothing prices. */
  unpricedParcels: number;
  /** Meta's spend on the followed accounts, and the ads entered as costs. */
  ads: number;
  /** The store's other costs. */
  costs: number;
  /** Currencies with days left out of `ads` or `costs`, as no rate was set. */
  missingRates: string[];
}

interface EndedRow extends EndedParcels {
  recent: number;
  delivery_cost: number;
  unpriced: number;
}

const NONE: EndedRow = { recent: 0, collected: 0, delivered: 0, returned: 0, delivery_cost: 0, unpriced: 0 };

const endedIn = (day: SQLiteColumn, from: string, to: string) => sql`${shipments.handoffState} = 'accepted' and ${day} >= ${storeDayStart(from)} and ${day} < ${storeDayStart(nextStoreDay(to))}`;

/** A parcel ends once: delivered, or brought back (the table's own check). */
const endedParcels = (leg: "delivered" | "returned", from: string, to: string) => {
  const day = leg === "delivered" ? shipments.deliveredAt : shipments.returnedAt;
  const [arrived, cash] = leg === "delivered" ? [sql`1`, sql`${shipments.codAmount}`] : [sql`0`, sql`0`];
  return sql`select ${day} as at, ${arrived} as arrived, ${cash} as cash, ${deliveryCostSql(leg)} as cost from ${shipments} join ${orders} on ${orders.id} = ${shipments.orderId} where ${endedIn(day, from, to)}`;
};

export async function storeMoney(db: AppDb, window: ActivityWindow, now: Date = new Date()): Promise<StoreMoney> {
  const to = storeDayOf(now.toISOString());
  const from = addDays(to, 1 - window);
  const before = addDays(from, -window);
  const [periods, [goods], spend, own] = await Promise.all([
    db.all<EndedRow>(sql`
      with ended as (${endedParcels("delivered", before, to)} union all ${endedParcels("returned", before, to)})
      select at >= ${storeDayStart(from)} as recent, total(cash) as collected, sum(arrived) as delivered, sum(1 - arrived) as returned, total(cost) as delivery_cost, sum(cost is null) as unpriced
      from ended group by recent`),
    db.all<{ cost: number; unknown: number }>(sql`
      select total(line.unit_cost * (line.quantity - line.returned_quantity)) as cost, total(case when line.unit_cost is null then line.quantity - line.returned_quantity end) as unknown
      from ${shipments} join order_products line on line.order_id = ${shipments.orderId}
      where ${endedIn(shipments.deliveredAt, from, to)}`),
    adSpendIn(db, { from, to }),
    costsSummary(db, from, to),
  ]);
  const recent = periods.find((row) => row.recent) ?? NONE;
  const { collected, delivered, returned } = periods.find((row) => !row.recent) ?? NONE;
  return {
    from,
    to,
    collected: recent.collected,
    delivered: recent.delivered,
    returned: recent.returned,
    previous: { collected, delivered, returned },
    goodsCost: goods!.cost,
    unknownCostUnits: goods!.unknown,
    deliveryCost: recent.delivery_cost,
    unpricedParcels: recent.unpriced,
    ads: Math.round(spend.dinars) + fromMinor(own.centimes.ads),
    costs: fromMinor(own.centimes.running + own.centimes.per_order),
    missingRates: [...new Set([...spend.unrated, ...own.missing.map((gap) => gap.currency)])].sort(),
  };
}
