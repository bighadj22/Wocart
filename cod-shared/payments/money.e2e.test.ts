/** The one rule of an order's money, in SQL and in code, held to each other and to every page that adds money up. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestD1, type TestD1 } from "../../cod-server/src/test-utils/d1";
import { staff } from "../../cod-server/src/test-utils/events";
import * as schema from "../db/schema";
import { storeMoney } from "../finance/store-money";
import { emptyMetrics, addOrder, loadReportFacts } from "../marketing/report";
import { loadLineFacts } from "../marketing/products";
import { handOffToDriver, reserveCarrierShipment } from "../shipments/handoff";
import { editOrderLines } from "../queries/order-lines";
import { dueOnDeliverySql, moneyToRefund, onlineMoney, onlineMoneySql } from "./money";

let d1: TestD1;
const T = "2026-12-20T10:00:00.000Z";
const NOW = new Date("2026-12-23T12:00:00.000Z");
beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  for (const table of ["business_events", "order_attribution", "order_products", "stock_movements", "shipment_events", "payments", "shipments", "orders", "customers", "drivers", "products", "delivery_companies"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amel", phone: "0551234567", wilaya: "Alger", createdAt: T });
  await d1.db.insert(schema.drivers).values({ id: "d1", firstName: "Ali", lastName: "B", phone: "0550000000", status: "active", createdAt: T, updatedAt: T } as never);
  await d1.db.insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "ياليدين", code: "yalidine", createdAt: T, updatedAt: T } as never);
  await d1.db.insert(schema.products).values({ id: "robe", name: "Robe", handle: "robe", price: 3000, sku: "R", status: "ACTIVE", trackInventory: false, inventory: 0, createdAt: T, updatedAt: T });
});

async function order(id: string, money: Partial<typeof schema.orders.$inferInsert> = {}, fee: number | null = null) {
  await d1.db.insert(schema.orders).values({ id, orderNumber: id, customerId: "c1", customerName: "Amel", phone: "0551234567", wilayaId: 16, address: "Rue 1", price: 3000, deliveryFee: 600, codAmount: 3600, status: "ready", createdAt: T, updatedAt: T, ...money });
  await d1.db.insert(schema.orderProducts).values({ id: `l-${id}`, orderId: id, productId: "robe", productName: "Robe", quantity: 1, pricePerUnit: 3000, lineTotal: 3000, unitCost: 1000, createdAt: T });
  if (fee !== null) {
    await d1.db.insert(schema.payments).values([
      { id: `p-${id}`, orderId: id, provider: "chargily", live: true, state: "paid", amountMinor: 360_000, currency: "DZD", reference: `r-${id}`, storeFeeMinor: fee * 100, paidAt: T, createdAt: T, updatedAt: T },
      { id: `f-${id}`, orderId: id, provider: "chargily", live: true, state: "failed", amountMinor: 360_000, currency: "DZD", reference: `f-${id}`, storeFeeMinor: 77_700, createdAt: T, updatedAt: T },
    ]);
  }
}
const parcel = (orderId: string, codAmount: number) =>
  d1.db.insert(schema.shipments).values({ id: `s-${orderId}`, orderId, kind: "carrier", companyId: "co", handoffState: "accepted", carrierParcelId: `cp-${orderId}`, trackingNumber: `t-${orderId}`, deliveryType: "home", codAmount, shippingCost: 450, deliveredAt: "2026-12-22T10:00:00.000Z", revision: `r-${orderId}`, createdAt: T, updatedAt: T } as never);
const online = { paymentMethod: "chargily", paidOnline: 3600, codAmount: 0 } as const;

describe("an order's money", () => {
  const cases = [
    { name: "cash", paidOnline: 0, refundedOnline: 0, cash: 3600, fees: 0, brings: 0, due: 3600, back: 0 },
    { name: "paid online", paidOnline: 3600, refundedOnline: 0, cash: 0, fees: 54, brings: 3546, due: 0, back: 0 },
    { name: "partly given back, the rest collected", paidOnline: 3600, refundedOnline: 1000, cash: 1000, fees: 54, brings: 2546, due: 1000, back: 0 },
    { name: "paid twice", paidOnline: 7200, refundedOnline: 0, cash: 0, fees: 54, brings: 3546, due: 0, back: 3600 },
    { name: "paid online after the courier was told to collect", paidOnline: 3600, refundedOnline: 0, cash: 3600, fees: 54, brings: -54, due: 0, back: 3600 },
    { name: "given back whole", paidOnline: 3600, refundedOnline: 3600, cash: 3600, fees: 54, brings: -54, due: 3600, back: 0 },
  ];
  it.each(cases)("$name", async ({ paidOnline, refundedOnline, cash, fees, brings, due, back }) => {
    await order("o", { paidOnline, refundedOnline, codAmount: due }, paidOnline ? fees : null);
    await parcel("o", cash);
    const row = await d1.db.select({ brings: onlineMoneySql, due: dueOnDeliverySql() }).from(schema.orders).leftJoin(schema.shipments, eq(schema.shipments.orderId, schema.orders.id)).get();
    expect(row).toEqual({ brings, due });
    const money = { total: 3600, paidOnline, refundedOnline, cash };
    expect(onlineMoney({ ...money, fees })).toBe(brings);
    expect(moneyToRefund(money, false)).toBe(back);
    expect(moneyToRefund(money, true)).toBe(paidOnline - refundedOnline);
  });
});

describe("every page counts an order paid online as one paid in cash, less the provider's fee", () => {
  beforeEach(async () => {
    await order("cash");
    await parcel("cash", 3600);
    await order("card", online, 54);
    await parcel("card", 0);
  });

  it("the store's money", async () => {
    expect(await storeMoney(d1.db, 7, NOW)).toMatchObject({ delivered: 2, collected: 3600 + 3546, goodsCost: 2000 });
  });

  it("the ads report and the products of ads", async () => {
    for (const id of ["cash", "card"]) await d1.db.insert(schema.orderAttribution).values({ orderId: id, method: "captured", channel: "paid_social", platform: "meta", adId: "1", createdAt: T, updatedAt: T } as never);
    const period = { from: "2026-12-19", to: "2026-12-21" };
    const metrics = emptyMetrics();
    for (const fact of (await loadReportFacts(d1.db, period)).orders) addOrder(metrics, fact);
    expect(metrics.collected).toBe(7146);
    expect((await loadLineFacts(d1.db, period))!.map((line) => (line.order.codAmount ?? 0) + (line.order.online ?? 0)).sort()).toEqual([3546, 3600]);
  });
});

describe("the cash a parcel collects", () => {
  it("is nothing for an order paid online, with a carrier or a driver", async () => {
    await order("a", online, 54);
    await order("b", online, 54);
    await order("c");
    const carrier = await reserveCarrierShipment(d1.db, { orderId: "a", companyId: "co", deliveryType: "home", stationCode: null, weight: null, isFragile: null, shippingCost: null, returnFee: null, createdBy: null });
    expect(carrier.ok).toBe(true);
    expect((await handOffToDriver(d1.db, { orderIds: ["b", "c"], driverId: "d1", author: staff() })).map((result) => result.ok)).toEqual([true, true]);
    expect((await d1.db.select({ id: schema.shipments.orderId, cash: schema.shipments.codAmount }).from(schema.shipments).orderBy(schema.shipments.orderId).all())).toEqual([{ id: "a", cash: 0 }, { id: "b", cash: 0 }, { id: "c", cash: 3600 }]);
  });

  it("is only what an edit added to an order paid online", async () => {
    await order("a", { ...online, status: "confirmed" }, 54);
    const edit = (quantity: number) => editOrderLines(d1.db, "a", { lines: [{ id: "l-a", quantity }] }, staff());
    expect(await edit(2)).toMatchObject({ ok: true });
    expect((await d1.db.select().from(schema.orders).get())!).toMatchObject({ price: 6000, codAmount: 3000, paidOnline: 3600 });
    expect(await edit(1)).toMatchObject({ ok: true });
    expect((await d1.db.select().from(schema.orders).get())!).toMatchObject({ price: 3000, codAmount: 0 });
  });
});
