import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { orderMarginOf, type MarginFacts } from "./margin";
import { addOrder, emptyMetrics, type OrderFact } from "../marketing/report";

const placed = (over: Partial<MarginFacts> = {}): MarginFacts => ({
  status: "confirmed", deliveryFee: 600, owed: 5_600, shipmentKind: null, handoffState: null, deliveredAt: null, returnedAt: null, cancelledAt: null,
  codAmount: null, online: 0, shippingCost: null, returnFee: null, driverFee: null, lines: [{ quantity: 2, returnedQuantity: 0, unitCost: 1_000 }], ...over,
});
const shipped = (over: Partial<MarginFacts> = {}) => placed({ status: "ready", shipmentKind: "carrier", handoffState: "accepted", codAmount: 5_600, shippingCost: 450, returnFee: 200, ...over });
const delivered = (over: Partial<MarginFacts> = {}) => shipped({ deliveredAt: "2026-12-10T10:00:00Z", ...over });

describe("orderMarginOf", () => {
  it("a delivered order earns the cash collected, less the units kept and the carrier's price", () => {
    expect(orderMarginOf(delivered())).toEqual({ basis: "delivered", collected: 5_600, goodsCost: 2_000, unknownCostUnits: 0, delivery: { amount: 450, source: "carrier" }, margin: 3_150 });
  });

  it("units refused at the door cost nothing: only the units kept are counted", () => {
    const margin = orderMarginOf(delivered({ codAmount: 3_100, lines: [{ quantity: 2, returnedQuantity: 1, unitCost: 1_000 }] }));
    expect(margin).toMatchObject({ goodsCost: 1_000, margin: 3_100 - 1_000 - 450 });
  });

  it("a returned parcel loses its return fee; the goods come back", () => {
    expect(orderMarginOf(shipped({ returnedAt: "2026-12-12T10:00:00Z" }))).toEqual({ basis: "returned", collected: 0, goodsCost: 0, unknownCostUnits: 0, delivery: { amount: 200, source: "carrier" }, margin: -200 });
    expect(orderMarginOf(shipped({ returnedAt: "2026-12-12T10:00:00Z", returnFee: null }))).toMatchObject({ basis: "returned", delivery: null, margin: null });
  });

  it("before delivery, it is what a delivery would earn: what the customer owes, at the delivery fee as an estimate", () => {
    expect(orderMarginOf(placed())).toEqual({ basis: "expected", collected: 5_600, goodsCost: 2_000, unknownCostUnits: 0, delivery: { amount: 600, source: "estimate" }, margin: 3_000 });
  });

  it("once handed over, it expects the parcel's cash and the carrier's quoted price", () => {
    expect(orderMarginOf(shipped({ codAmount: 5_000 }))).toMatchObject({ basis: "expected", collected: 5_000, delivery: { amount: 450, source: "carrier" }, margin: 2_550 });
    expect(orderMarginOf(shipped({ shipmentKind: "driver", driverFee: 300, shippingCost: null }))).toMatchObject({ basis: "expected", delivery: { amount: 300, source: "driver" }, margin: 3_300 });
  });

  it("a handoff not accepted yet is still an expectation", () => {
    expect(orderMarginOf(shipped({ handoffState: "pending" }))).toMatchObject({ basis: "expected" });
  });

  it("a cancelled order, or one the carrier cancelled, has no margin", () => {
    expect(orderMarginOf(placed({ status: "cancelled" }))).toBeNull();
    expect(orderMarginOf(shipped({ cancelledAt: "2026-12-11T10:00:00Z" }))).toBeNull();
  });

  it("never prices an unknown cost at zero: the margin is unknown and says how many units lack a cost", () => {
    const margin = orderMarginOf(delivered({ lines: [{ quantity: 2, returnedQuantity: 0, unitCost: 1_000 }, { quantity: 3, returnedQuantity: 1, unitCost: null }] }));
    expect(margin).toMatchObject({ goodsCost: 2_000, unknownCostUnits: 2, margin: null });
    expect(orderMarginOf(placed({ deliveryFee: 0 }))).toMatchObject({ delivery: null, margin: null });
  });

  it("says what the Ads report counts for the same order", () => {
    const facts = fc.record({
      deliveredAt: fc.option(fc.constant("2026-12-10T10:00:00Z")),
      returnedAt: fc.option(fc.constant("2026-12-12T10:00:00Z")),
      kind: fc.constantFrom("carrier", "driver"),
      codAmount: fc.integer({ min: 0, max: 50_000 }),
      shippingCost: fc.option(fc.integer({ min: 0, max: 1_500 })),
      returnFee: fc.option(fc.integer({ min: 0, max: 800 })),
      driverFee: fc.integer({ min: 0, max: 800 }),
      deliveryFee: fc.integer({ min: 0, max: 900 }),
      lines: fc.array(fc.record({ quantity: fc.integer({ min: 1, max: 5 }), refused: fc.integer({ min: 0, max: 5 }), unitCost: fc.option(fc.integer({ min: 0, max: 9_000 })) }), { minLength: 1, maxLength: 4 }),
    });
    fc.assert(
      fc.property(facts, (f) => {
        const lines = f.lines.map((l) => ({ quantity: l.quantity, returnedQuantity: Math.min(l.refused, l.quantity), unitCost: l.unitCost }));
        const order = delivered({ deliveredAt: f.deliveredAt, returnedAt: f.returnedAt, shipmentKind: f.kind, codAmount: f.codAmount, shippingCost: f.shippingCost, returnFee: f.returnFee, driverFee: f.driverFee, deliveryFee: f.deliveryFee, lines });
        const fact: OrderFact = {
          ...order, orderId: "o1", adId: "a1", confirmedAt: null, wilayaId: 16,
          goodsCost: lines.reduce((sum, l) => sum + (l.unitCost === null ? 0 : l.unitCost * (l.quantity - l.returnedQuantity)), 0),
          unknownCostUnits: lines.reduce((sum, l) => sum + (l.unitCost === null ? l.quantity - l.returnedQuantity : 0), 0),
        };
        const metrics = emptyMetrics();
        addOrder(metrics, fact);
        const margin = orderMarginOf(order);
        if (metrics.delivered === 0 && metrics.returned === 0) return margin?.basis === "expected" || margin === null;
        if (margin === null) return false;
        if (metrics.unknownDeliveryCost > 0 || metrics.unknownCostUnits > 0) return margin.margin === null;
        return margin.margin === metrics.collected - metrics.goodsCost - metrics.deliveryCost;
      }),
    );
  });
});
