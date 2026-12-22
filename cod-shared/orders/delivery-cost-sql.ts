/**
 * What delivering a parcel, or bringing it back, cost the store, in SQL: the
 * rule of `deliveryCostFor` (marketing/report.ts), for totals added up by the
 * database. Null when nothing prices it.
 */
import { sql, type SQL } from "drizzle-orm";
import { orders, shipments } from "../db/schema";

export function deliveryCostSql(leg: "delivered" | "returned"): SQL<number | null> {
  const carrier =
    leg === "delivered"
      ? sql`when ${shipments.shippingCost} is not null then ${shipments.shippingCost} when ${orders.deliveryFee} > 0 then ${orders.deliveryFee}`
      : sql`else ${shipments.returnFee}`;
  return sql<number | null>`case when ${shipments.kind} = 'driver' then ${shipments.driverFee} ${carrier} end`;
}
