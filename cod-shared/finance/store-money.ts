/**
 * The store's money over its last days, each part counted on the day it
 * happened: what the parcels delivered brought in, in cash and online, the parcels that came back,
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
import { addDays, nextStoreDay, storeDateOf, storeDayOf, storeDayStart } from "../time/store-day";
import { onlineMoneySql } from "../payments/money";
import { fromMinor } from "./model";
import { costsSummary } from "./queries";

/** What the parcels whose delivery ended in some days came to. */
export interface EndedParcels {
  /** The cash collected and the online money kept, delivery fees included. */
  collected: number;
  delivered: number;
  returned: number;
}

export interface EndedDay extends EndedParcels {
  /** The store day, YYYY-MM-DD. */
  date: string;
}

export interface StoreMoney extends EndedParcels {
  /** First and last store day, both included; the last is today. */
  from: string;
  to: string;
  /** Days with at least one parcel delivered or returned, oldest first. */
  days: EndedDay[];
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

interface EndedRow extends EndedDay {
  delivery_cost: number;
  unpriced: number;
}

const parcelsOf = (rows: EndedRow[]): EndedParcels => ({
  collected: rows.reduce((sum, row) => sum + row.collected, 0),
  delivered: rows.reduce((sum, row) => sum + row.delivered, 0),
  returned: rows.reduce((sum, row) => sum + row.returned, 0),
});

const endedIn = (day: SQLiteColumn, from: string, to: string) => sql`${shipments.handoffState} = 'accepted' and ${day} >= ${storeDayStart(from)} and ${day} < ${storeDayStart(nextStoreDay(to))}`;

/** A parcel ends once: delivered, or brought back (the table's own check). */
const endedParcels = (leg: "delivered" | "returned", from: string, to: string) => {
  const day = leg === "delivered" ? shipments.deliveredAt : shipments.returnedAt;
  const [arrived, cash] = leg === "delivered" ? [sql`1`, sql`${shipments.codAmount} + ${onlineMoneySql}`] : [sql`0`, sql`0`];
  return sql`select ${day} as at, ${arrived} as arrived, ${cash} as cash, ${deliveryCostSql(leg)} as cost from ${shipments} join ${orders} on ${orders.id} = ${shipments.orderId} where ${endedIn(day, from, to)}`;
};

export async function storeMoney(db: AppDb, window: ActivityWindow, now: Date = new Date()): Promise<StoreMoney> {
  const to = storeDayOf(now.toISOString());
  const from = addDays(to, 1 - window);
  const before = addDays(from, -window);
  const [ended, [goods], spend, own] = await Promise.all([
    db.all<EndedRow>(sql`
      with ended as (${endedParcels("delivered", before, to)} union all ${endedParcels("returned", before, to)})
      select ${storeDateOf("at")} as date, total(cash) as collected, sum(arrived) as delivered, sum(1 - arrived) as returned, total(cost) as delivery_cost, sum(cost is null) as unpriced
      from ended group by date order by date`),
    db.all<{ cost: number; unknown: number }>(sql`
      select total(line.unit_cost * (line.quantity - line.returned_quantity)) as cost, total(case when line.unit_cost is null then line.quantity - line.returned_quantity end) as unknown
      from ${shipments} join order_products line on line.order_id = ${shipments.orderId}
      where ${endedIn(shipments.deliveredAt, from, to)}`),
    adSpendIn(db, { from, to }),
    costsSummary(db, from, to),
  ]);
  const recent = ended.filter((row) => row.date >= from);
  return {
    from,
    to,
    ...parcelsOf(recent),
    days: recent.map(({ date, collected, delivered, returned }) => ({ date, collected, delivered, returned })),
    previous: parcelsOf(ended.filter((row) => row.date < from)),
    goodsCost: goods!.cost,
    unknownCostUnits: goods!.unknown,
    deliveryCost: recent.reduce((sum, row) => sum + row.delivery_cost, 0),
    unpricedParcels: recent.reduce((sum, row) => sum + row.unpriced, 0),
    ads: Math.round(spend.dinars) + fromMinor(own.centimes.ads),
    costs: fromMinor(own.centimes.running + own.centimes.per_order),
    missingRates: [...new Set([...spend.unrated, ...own.missing.map((gap) => gap.currency)])].sort(),
  };
}
