/**
 * What one order earned the merchant, by the Ads report's rules
 * (marketing/report.ts), so the order's page and the report never disagree:
 * - delivered: the cash collected and the online money kept, less what the units kept cost and what
 *   the delivery cost;
 * - returned: the goods come back, the return costs;
 * - not finished yet: what it will earn if it is delivered, at the price the
 *   customer will pay and the delivery's quoted or estimated cost;
 * - cancelled, or cancelled by the carrier: nothing, so no margin.
 * A unit whose cost was not known when the order was written, or a delivery
 * nothing prices, is never priced at zero: the margin is then unknown.
 */

import { deliveryCostFor, outcomeOf, type DeliveryCost, type DeliveryCostFacts } from "../marketing/report";

export interface MarginLine {
  quantity: number;
  returnedQuantity: number;
  /** What one unit cost the merchant, frozen on the line; null when not known. */
  unitCost: number | null;
}

export type MarginFacts = Parameters<typeof outcomeOf>[0] &
  DeliveryCostFacts & {
    /** What the customer owes on delivery, as the order says it. */
    owed: number;
    /** The cash the parcel carries; null before it is handed over. */
    codAmount: number | null;
    /** What it brings in online, the provider's fee taken off (`onlineMoney`). */
    online: number;
    lines: readonly MarginLine[];
  };

export interface OrderMargin {
  /** `delivered` and `returned` are final; `expected` is what a delivery would earn. */
  basis: "delivered" | "returned" | "expected";
  collected: number;
  goodsCost: number;
  /** Units kept whose cost is not known. */
  unknownCostUnits: number;
  delivery: DeliveryCost | null;
  /** Null when a unit's cost or the delivery's is not known. */
  margin: number | null;
}

export function orderMarginOf(order: MarginFacts): OrderMargin | null {
  const outcome = outcomeOf(order);
  if (outcome === "cancelled" || outcome === "delivery_cancelled") return null;
  if (outcome === "returned") {
    const delivery = deliveryCostFor("returned", order);
    return { basis: "returned", collected: 0, goodsCost: 0, unknownCostUnits: 0, delivery, margin: delivery === null ? null : -delivery.amount };
  }
  let goodsCost = 0;
  let unknownCostUnits = 0;
  for (const line of order.lines) {
    const kept = line.quantity - line.returnedQuantity;
    if (line.unitCost === null) unknownCostUnits += kept;
    else goodsCost += line.unitCost * kept;
  }
  const delivered = outcome === "delivered";
  const collected = delivered ? (order.codAmount ?? 0) + order.online : (order.codAmount ?? order.owed) + order.online;
  const delivery = deliveryCostFor("delivered", order);
  const margin = unknownCostUnits > 0 || delivery === null ? null : collected - goodsCost - delivery.amount;
  return { basis: delivered ? "delivered" : "expected", collected, goodsCost, unknownCostUnits, delivery, margin };
}
