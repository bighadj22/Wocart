/**
 * How deliveries end, on a real D1: the parcels sent in the window by who
 * carries them and where they go, each counted once by its order's stage.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import { deliveryDays, deliveryResults } from "../../../../cod-shared/queries/delivery-results";
import analyticsRouter from "./routes";

let d1: TestD1;
const NOW = "2026-12-15T10:00:00.000Z";
const api = (user = ADMIN) => apiAs(d1, user, { "/api/analytics": analyticsRouter });
const results = async (query = "") => (await api().get(`/api/analytics/deliveries${query}`)).body.data;

let sent = 0;
async function parcel(by: "zr" | "yal" | "ali" | "sam", wilayaId: number | null, more: Partial<typeof schema.shipments.$inferInsert> = {}, status = "ready") {
  const id = `o${(sent += 1)}`;
  const driver = by === "ali" || by === "sam";
  await d1.db.insert(schema.orders).values({ id, orderNumber: id, customerId: "c1", customerName: "Amel", phone: "0551234567", wilayaId, price: 1000, deliveryFee: 400, status, createdAt: "2026-01-01T08:00:00.000Z", updatedAt: NOW } as never);
  await d1.db.insert(schema.shipments).values({ id: `s-${id}`, orderId: id, kind: driver ? "driver" : "carrier", companyId: driver ? null : by, driverId: driver ? by : null, handoffState: "accepted", carrierParcelId: `p-${id}`, deliveryType: "home", codAmount: 1400, revision: id, createdAt: "2026-12-01T09:00:00.000Z", updatedAt: NOW, ...more });
}

beforeAll(async () => {
  d1 = await createTestD1();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  await d1?.dispose();
});
beforeEach(async () => {
  for (const table of ["shipments", "orders", "drivers", "delivery_companies", "customers"]) await d1.db.run(sql.raw(`delete from ${table}`));
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amel", phone: "0551234567", wilaya: "Alger", createdAt: NOW } as never);
  for (const [id, name] of [["zr", "ZR Express"], ["yal", "Yalidine"]]) await d1.db.insert(schema.deliveryCompanies).values({ id, name, nameAr: name, code: id, provider: "zr_express", createdAt: NOW, updatedAt: NOW } as never);
  for (const [id, firstName, lastName] of [["ali", "Ali", "Benali"], ["sam", "Sam", ""]]) await d1.db.insert(schema.drivers).values({ id, firstName, lastName, phone: `06610000${id!.length}${id![0]!.charCodeAt(0)}`, createdAt: NOW, updatedAt: NOW } as never);
});

describe("how deliveries end", () => {
  it("says what became of the parcels each carrier took to each wilaya, the largest first", async () => {
    await parcel("zr", 16, { deliveredAt: "2026-12-03T09:00:00.000Z" });
    await parcel("zr", 16, { deliveredAt: "2026-12-02T21:00:00.000Z" });
    await parcel("zr", 16, { returnStartedAt: "2026-12-04T09:00:00.000Z" });
    await parcel("zr", 16, { returnStartedAt: "2026-12-04T09:00:00.000Z", returnedAt: "2026-12-05T09:00:00.000Z" });
    await parcel("zr", 16);
    await parcel("zr", 31, { outForDeliveryAt: "2026-12-04T09:00:00.000Z" });
    await parcel("yal", 16, { returnedAt: "2026-12-05T09:00:00.000Z" });
    await parcel("yal", 16, { returnedAt: "2026-12-05T09:00:00.000Z" });
    const answer = await results();
    expect([answer.from, answer.to]).toEqual(["2026-09-17", "2026-12-15"]);
    expect(answer.results).toEqual([
      { kind: "carrier", carrierId: "zr", carrierName: "ZR Express", wilayaId: 16, delivered: 2, returned: 2, onTheWay: 1, daysToDeliver: expect.closeTo(3.5, 5) },
      { kind: "carrier", carrierId: "yal", carrierName: "Yalidine", wilayaId: 16, delivered: 0, returned: 2, onTheWay: 0, daysToDeliver: 0 },
      { kind: "carrier", carrierId: "zr", carrierName: "ZR Express", wilayaId: 31, delivered: 0, returned: 0, onTheWay: 1, daysToDeliver: 0 },
    ]);
  });

  it("counts each of the store's drivers on their own, and an order without a wilaya", async () => {
    await parcel("ali", 16, { deliveredAt: "2026-12-01T21:00:00.000Z" });
    await parcel("ali", 16, { deliveredAt: "2026-12-01T21:00:00.000Z" });
    await parcel("sam", null);
    expect((await results()).results).toEqual([
      { kind: "driver", carrierId: "ali", carrierName: "Ali Benali", wilayaId: 16, delivered: 2, returned: 0, onTheWay: 0, daysToDeliver: expect.closeTo(1, 5) },
      { kind: "driver", carrierId: "sam", carrierName: "Sam", wilayaId: null, delivered: 0, returned: 0, onTheWay: 1, daysToDeliver: 0 },
    ]);
  });

  it("leaves out what never left: a handoff not accepted, a parcel its carrier cancelled, a cancelled order", async () => {
    await parcel("zr", 16, { handoffState: "unknown", carrierParcelId: null });
    await parcel("zr", 16, { handoffState: "submitting", carrierParcelId: null });
    await parcel("zr", 31, { cancelledAt: "2026-12-02T09:00:00.000Z" });
    await parcel("yal", 31, {}, "cancelled");
    expect((await results()).results).toEqual([]);
    await parcel("zr", 16);
    expect((await results()).results).toMatchObject([{ carrierId: "zr", wilayaId: 16, delivered: 0, returned: 0, onTheWay: 1 }]);
  });

  it("goes by the store day a parcel was sent, whenever it was ordered or ended", async () => {
    await parcel("zr", 1, { createdAt: "2026-11-15T23:00:00.000Z" });
    await parcel("zr", 2, { createdAt: "2026-11-15T22:59:59.999Z", deliveredAt: "2026-12-10T09:00:00.000Z" });
    await parcel("zr", 3, { createdAt: "2026-12-15T22:59:59.999Z" });
    await parcel("zr", 4, { createdAt: "2026-12-15T23:00:00.000Z" });
    await parcel("zr", 5, { createdAt: "2026-06-18T23:00:00.000Z" });
    await parcel("zr", 6, { createdAt: "2026-06-18T22:59:59.999Z" });
    const wilayas = async (days: number) => (await results(`?days=${days}`)).results.map((row: { wilayaId: number }) => row.wilayaId);
    expect(await wilayas(30)).toEqual([1, 3]);
    expect(await wilayas(90)).toEqual([1, 2, 3]);
    expect(await wilayas(180)).toEqual([1, 2, 3, 5]);
    vi.setSystemTime(new Date("2026-12-15T23:30:00.000Z"));
    const late = await results("?days=30");
    vi.setSystemTime(new Date(NOW));
    expect([late.from, late.to, late.results.map((row: { wilayaId: number }) => row.wilayaId)]).toEqual(["2026-11-17", "2026-12-16", [3, 4]]);
  });

  it("counts no days for a parcel its carrier dates before the handoff", async () => {
    await parcel("zr", 16, { deliveredAt: "2026-11-30T23:00:00.000Z" });
    await parcel("zr", 16, { deliveredAt: "2026-12-03T09:00:00.000Z" });
    expect((await results()).results).toMatchObject([{ delivered: 2, daysToDeliver: expect.closeTo(2, 5) }]);
  });

  it("is for who may read the store's delivery", async () => {
    expect((await api(staff(["dashboard:view", "orders:read"])).get("/api/analytics/deliveries")).status).toBe(403);
    expect((await api(staff(["delivery:read"])).get("/api/analytics/deliveries")).status).toBe(200);
    expect((await api().get("/api/analytics/deliveries?days=7")).status).toBe(400);
  });
});

describe("the days parcels were sent", () => {
  const byDay = async (query = "") => (await api().get(`/api/analytics/deliveries/days${query}`)).body.data;
  const NOTHING = { delivered: 0, returned: 0, onTheWay: 0, daysToDeliver: 0 };

  it("counts each parcel on the store day it was handed off, and those of the days before on their own", async () => {
    await parcel("zr", 16, { createdAt: "2026-11-15T23:00:00.000Z", deliveredAt: "2026-11-17T11:00:00.000Z" });
    await parcel("zr", 16, { createdAt: "2026-11-16T09:00:00.000Z", returnStartedAt: "2026-11-18T09:00:00.000Z" });
    await parcel("yal", 31, { createdAt: "2026-12-15T22:59:59.999Z" });
    await parcel("zr", 16, { createdAt: "2026-12-15T23:00:00.000Z" });
    await parcel("zr", 16, { createdAt: "2026-11-15T22:59:59.999Z", deliveredAt: "2026-11-16T22:59:59.999Z" });
    await parcel("zr", 16, { createdAt: "2026-10-16T23:00:00.000Z", returnedAt: "2026-10-20T09:00:00.000Z" });
    await parcel("zr", 16, { createdAt: "2026-10-16T22:59:59.999Z", deliveredAt: "2026-10-20T09:00:00.000Z" });
    await parcel("zr", 16, { createdAt: "2026-12-01T09:00:00.000Z", cancelledAt: "2026-12-02T09:00:00.000Z" });
    await parcel("zr", 16, { createdAt: "2026-12-01T09:00:00.000Z", handoffState: "unknown", carrierParcelId: null });
    expect(await byDay("?days=30")).toEqual({
      from: "2026-11-16",
      to: "2026-12-15",
      days: [
        { date: "2026-11-16", delivered: 1, returned: 1, onTheWay: 0, daysToDeliver: expect.closeTo(1.5, 5) },
        { date: "2026-12-15", delivered: 0, returned: 0, onTheWay: 1, daysToDeliver: 0 },
      ],
      previous: { delivered: 1, returned: 1, onTheWay: 0, daysToDeliver: expect.closeTo(1, 5) },
    });
  });

  it("adds up to what the results say, for all, each carrier, each wilaya and both", async () => {
    const ends = [{ deliveredAt: "2026-12-14T09:00:00.000Z" }, { returnStartedAt: "2026-12-14T09:00:00.000Z" }, { returnedAt: "2026-12-14T09:00:00.000Z" }, {}, { outForDeliveryAt: "2026-12-14T09:00:00.000Z" }];
    let next = 0;
    for (const by of ["zr", "yal", "ali", "sam"] as const) {
      for (const wilayaId of [16, 31, null]) for (const day of ["2026-06-20", "2026-09-20", "2026-11-20", "2026-12-10"]) await parcel(by, wilayaId, { createdAt: `${day}T09:00:00.000Z`, ...ends[(next += 1) % ends.length] });
    }
    const add = (rows: (typeof NOTHING)[]) =>
      rows.reduce((sum, row) => ({ delivered: sum.delivered + row.delivered, returned: sum.returned + row.returned, onTheWay: sum.onTheWay + row.onTheWay, daysToDeliver: sum.daysToDeliver + row.daysToDeliver }), NOTHING);
    for (const days of [30, 90, 180]) {
      const all = (await results(`?days=${days}`)).results as (typeof NOTHING & { kind: string; carrierId: string; wilayaId: number | null })[];
      for (const carrier of ["", "carrier:zr", "carrier:yal", "driver:ali", "driver:sam", "driver:zr"]) {
        for (const wilaya of ["", "16", "31", "none", "9"]) {
          const query = new URLSearchParams({ days: String(days), ...(carrier && { carrier }), ...(wilaya && { wilaya }) });
          const kept = add(all.filter((row) => (!carrier || `${row.kind}:${row.carrierId}` === carrier) && (!wilaya || String(row.wilayaId ?? "none") === wilaya)));
          expect(add((await byDay(`?${query}`)).days), String(query)).toEqual({ ...kept, daysToDeliver: expect.closeTo(kept.daysToDeliver, 4) });
        }
      }
    }
    expect(add((await byDay("?days=180")).days).delivered).toBeGreaterThan(0);
  });

  it("is empty when nothing was sent, and refuses what is not a carrier or a wilaya", async () => {
    expect(await byDay()).toEqual({ from: "2026-09-17", to: "2026-12-15", days: [], previous: NOTHING });
    for (const query of ["days=7", "carrier=zr", "carrier=carrier:", "wilaya=Oran", "wilaya="]) expect((await api().get(`/api/analytics/deliveries/days?${query}`)).status, query).toBe(400);
  });

  it("is for who may read the store's delivery", async () => {
    expect((await api(staff(["dashboard:view", "orders:read"])).get("/api/analytics/deliveries/days")).status).toBe(403);
    expect((await api(staff(["delivery:read"])).get("/api/analytics/deliveries/days")).status).toBe(200);
  });
});

it("reads the window's parcels by their index, and nothing else whole", async () => {
  const now = new Date(NOW);
  for (const read of [
    (db: TestD1["db"]) => deliveryResults(db, 90, now),
    (db: TestD1["db"]) => deliveryDays(db, 90, {}, now),
    (db: TestD1["db"]) => deliveryDays(db, 90, { carrier: { kind: "carrier", carrierId: "zr" }, wilayaId: 16 }, now),
    (db: TestD1["db"]) => deliveryDays(db, 90, { carrier: { kind: "driver", carrierId: "ali" }, wilayaId: null }, now),
  ]) {
    const plans = (await plansOf(d1, read)).join("\n");
    expect(plans).toContain("shipments_shipped");
    expect(plans).not.toMatch(/SCAN (shipments|orders|c|d)\b/);
  }
});
