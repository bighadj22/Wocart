/**
 * The customer list on a real D1, called as the dashboard calls it: every
 * filter, order and page, the total they leave, and how each customer's
 * deliveries went.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, apiAs, type Api } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import * as schema from "@/db/schema";
import { countCustomers, getAllCustomers, getCustomerById } from "../../../../cod-shared/queries/customers";
import { customersStageCounts } from "../../../../cod-shared/queries/delivery-records";
import { deliveryRecordOf, isRiskyRecord } from "../../../../cod-shared/orders/delivery-record";
import customersRouter from "./routes";
import { getCustomerTools } from "./ai-tools";

let d1: TestD1;
let api: Api;
const at = (day: number, minute = 0) => new Date(Date.UTC(2026, 10, day, 10, minute)).toISOString();

type Outcome = "none" | "cancelled" | "in_transit" | "delivered" | "returning" | "returned" | "carrier_cancelled";
let orderNumber = 0;

async function customer(id: string, day: number, more: Partial<typeof schema.customers.$inferInsert> = {}) {
  await d1.db.insert(schema.customers).values({ id, name: id, phone: `05500000${String(day).padStart(2, "0")}`, wilaya: "الجزائر", wilayaId: 16, createdAt: at(day), ...more });
}

async function orders(customerId: string, outcomes: Outcome[], price = 1000) {
  for (const outcome of outcomes) {
    const id = `o${(orderNumber += 1)}`;
    const status = outcome === "none" ? "new" : outcome === "cancelled" ? "cancelled" : "ready";
    await d1.db.insert(schema.orders).values({ id, orderNumber: `ORD-${id}`, customerId, customerName: "K", phone: "0550000000", price, status, createdAt: at(20, orderNumber % 60), updatedAt: at(20) });
    await d1.db.insert(schema.orderProducts).values({ id: `${id}-l`, orderId: id, productName: "Robe", quantity: 1, pricePerUnit: price, lineTotal: price, createdAt: at(20) });
    if (outcome === "none" || outcome === "cancelled") continue;
    await d1.db.insert(schema.shipments).values({
      id: `s-${id}`, orderId: id, kind: "driver", driverId: "dr", handoffState: "accepted", deliveryType: "home", codAmount: 0, revision: "r", createdAt: at(20), updatedAt: at(21),
      deliveredAt: outcome === "delivered" ? at(21) : null,
      returnStartedAt: outcome === "returning" ? at(21) : null,
      returnedAt: outcome === "returned" ? at(21) : null,
      cancelledAt: outcome === "carrier_cancelled" ? at(21) : null,
    });
  }
}

const list = async (query = "") => {
  const { status, body } = await api.get(`/api/customers${query}`);
  expect(status).toBe(200);
  return { ids: body.data.map((row: { id: string }) => row.id) as string[], total: body.total as number, count: body.count as number, rows: body.data as Array<Record<string, any>> };
};

beforeAll(async () => {
  d1 = await createTestD1();
  api = apiAs(d1, ADMIN, { "/api/customers": customersRouter });
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of [schema.customerGroupMembers, schema.customerGroups, schema.customerTagAssignments, schema.customerTags, schema.shipments, schema.orderProducts, schema.orders, schema.customers, schema.drivers]) await d1.db.delete(table);
  await d1.db.insert(schema.drivers).values({ id: "dr", firstName: "Amine", lastName: "B", phone: "0661111111", createdAt: at(1), updatedAt: at(1) });
});

describe("its pages", () => {
  it("start with the newest customers, repeat and skip nobody even when many joined at once, and count everybody", async () => {
    for (let n = 0; n < 7; n += 1) await customer(`same-${n}`, 5, { phone: `066000000${n}` });
    await customer("newest", 9);
    await customer("oldest", 2);

    const pages = [await list("?limit=4"), await list("?limit=4&offset=4"), await list("?limit=4&offset=8")];
    expect(pages.flatMap((page) => page.ids)).toEqual(["newest", "same-6", "same-5", "same-4", "same-3", "same-2", "same-1", "same-0", "oldest"]);
    expect(pages.map((page) => [page.count, page.total])).toEqual([[4, 9], [4, 9], [1, 9]]);
    expect(await list("?limit=4&offset=40")).toMatchObject({ ids: [], total: 9, count: 0 });
  });

  it("settle every tie the same way whatever they are ordered by", async () => {
    for (const [n, id] of ["a", "b", "c", "d"].entries()) await customer(id, 5, { phone: `066000000${n}` });
    for (const sort of ["orders", "spent", "created"]) {
      expect([...(await list(`?sort=${sort}&limit=2`)).ids, ...(await list(`?sort=${sort}&limit=2&offset=2`)).ids], sort).toEqual(["d", "c", "b", "a"]);
    }
  });

  it("can start with the oldest", async () => {
    await customer("b", 3);
    await customer("a", 2);
    expect((await list("?direction=asc")).ids).toEqual(["a", "b"]);
  });

  it("go by name without minding capitals, by orders, or by what was spent", async () => {
    await customer("c1", 1, { name: "Zohra" });
    await customer("c2", 2, { name: "amina" });
    await customer("c3", 3, { name: "Bilal" });
    await orders("c1", ["delivered"], 9000);
    await orders("c2", ["none", "cancelled", "in_transit"], 20_000);
    await orders("c3", ["delivered", "delivered"], 1000);

    expect((await list("?sort=name&direction=asc")).ids).toEqual(["c2", "c3", "c1"]);
    expect((await list("?sort=name")).ids).toEqual(["c1", "c3", "c2"]);
    expect((await list("?sort=orders")).ids).toEqual(["c2", "c3", "c1"]);
    expect((await list("?sort=spent")).ids).toEqual(["c1", "c3", "c2"]);
    expect((await list("?sort=spent&direction=asc")).ids).toEqual(["c2", "c3", "c1"]);
  });
});

describe("its search", () => {
  beforeEach(async () => {
    await customer("karim", 1, { name: "Karim Ziani", phone: "0555123456", phone2: "0770998877", email: "karim@example.dz" });
    await customer("amina", 2, { name: "أمينة", phone: "0661000000" });
  });

  it.each([
    ["ziani", ["karim"]],
    ["أمينة", ["amina"]],
    ["0555 12 34", ["karim"]],
    ["+213 555 12 34 56", ["karim"]],
    ["0770998877", ["karim"]],
    ["karim@", ["karim"]],
    ["  ", ["amina", "karim"]],
    ["nobody", []],
  ])("finds %s", async (typed, found) => {
    expect(await list(`?search=${encodeURIComponent(typed)}`)).toMatchObject({ ids: found, total: found.length });
  });
});

describe("its filters", () => {
  it("wilaya, group and tag narrow the list and its total together", async () => {
    await customer("a", 1);
    await customer("b", 2, { wilayaId: 31 });
    await customer("c", 3);
    await d1.db.insert(schema.customerGroups).values({ id: "g", name: "VIP", createdAt: at(1), updatedAt: at(1) });
    await d1.db.insert(schema.customerTags).values({ id: "t", name: "Gros", createdAt: at(1), updatedAt: at(1) });
    await d1.db.insert(schema.customerGroupMembers).values(["a", "b"].map((id) => ({ id: `m-${id}`, groupId: "g", customerId: id, assignedAt: at(1) })));
    await d1.db.insert(schema.customerTagAssignments).values(["b", "c"].map((id) => ({ id: `x-${id}`, tagId: "t", customerId: id, assignedAt: at(1) })));

    expect(await list("?wilayaId=16")).toMatchObject({ ids: ["c", "a"], total: 2 });
    expect(await list("?groupId=g")).toMatchObject({ ids: ["b", "a"], total: 2 });
    expect(await list("?tagId=t")).toMatchObject({ ids: ["c", "b"], total: 2 });
    expect(await list("?groupId=g&tagId=t&limit=1")).toMatchObject({ ids: ["b"], total: 1 });
    expect(await list("?exceptGroupId=g")).toMatchObject({ ids: ["c"], total: 1 });
    expect(await list("?exceptTagId=t")).toMatchObject({ ids: ["a"], total: 1 });
    expect(await list("?groupId=g&tagId=t&wilayaId=16")).toMatchObject({ ids: [], total: 0 });
  });

  it("risky leaves only those who send back too many parcels, as the rule says for every customer", async () => {
    const histories: Record<string, Outcome[]> = {
      never: [],
      once: ["returned"],
      twice: ["returned", "returning"],
      half: ["delivered", "delivered", "returned", "returned"],
      mostly_kept: ["delivered", "delivered", "delivered", "returned", "returned"],
      refused_by_carrier: ["carrier_cancelled", "carrier_cancelled", "carrier_cancelled"],
      still_travelling: ["returned", "returned", "in_transit", "in_transit", "in_transit", "none", "cancelled"],
      good: ["delivered", "delivered", "delivered"],
    };
    let day = 1;
    for (const [id, outcomes] of Object.entries(histories)) {
      await customer(id, (day += 1));
      await orders(id, outcomes);
    }

    const everyone = await list();
    const byRule = everyone.rows.filter((row) => isRiskyRecord(row.deliveryRecord)).map((row) => row.id);
    const risky = await list("?risky=true");
    expect(risky.ids).toEqual(byRule);
    expect(risky.ids).toEqual(["still_travelling", "half", "twice"]);
    expect(risky.total).toBe(3);
    expect(await list("?risky=true&search=half")).toMatchObject({ ids: ["half"], total: 1 });
  });
});

describe("how each customer's deliveries went", () => {
  it("is the customer's own, and says the same as their page", async () => {
    await customer("a", 1);
    await customer("b", 2);
    await customer("fresh", 3);
    await orders("a", ["delivered", "returned", "returning", "cancelled", "none"], 2500);
    await orders("b", ["delivered"]);

    const { rows } = await list();
    const record = (id: string) => rows.find((row) => row.id === id)!;
    expect(record("a")).toMatchObject({ totalOrders: 5, totalSpent: 2500, deliveryRecord: { orders: 5, delivered: 1, returned: 2 } });
    expect(record("b")).toMatchObject({ totalOrders: 1, totalSpent: 1000, deliveryRecord: { orders: 1, delivered: 1, returned: 0 } });
    expect(record("fresh")).toMatchObject({ totalOrders: 0, totalSpent: 0, lastOrderAt: null, deliveryRecord: deliveryRecordOf([]) });
    for (const id of ["a", "b", "fresh"]) expect((await getCustomerById(d1.db, id))!.deliveryRecord).toEqual(record(id).deliveryRecord);
  });

  it("an assistant reads it too, with the total", async () => {
    await customer("a", 1);
    await customer("b", 2);
    await orders("a", ["returned", "returned"]);
    const tool = getCustomerTools(d1.db as never).listCustomers as unknown as { execute(args: unknown): Promise<any> };
    expect(await tool.execute({ limit: 1 })).toMatchObject({ success: true, count: 1, total: 2, customers: [{ id: "b" }] });
    expect(await tool.execute({ risky: "true" })).toMatchObject({ total: 1, customers: [{ id: "a", deliveryRecord: { orders: 2, delivered: 0, returned: 2 } }] });
  });
});

describe("what it reads", () => {
  it("the newest customers come from the index already in order, and totals only for the page", async () => {
    await customer("a", 1);
    const [page, rows, stages] = await plansOf(d1, (db) => getAllCustomers(db));
    expect(page).toContain("customers_created");
    expect(page).not.toContain("TEMP B-TREE");
    for (const plan of [rows, stages]) {
      expect(plan).not.toMatch(/SCAN (customers|orders|shipments|o|op|s)\b/);
      expect(plan).toContain("idx_orders_customer");
    }
  });

  it("a group, a tag and the records are each found through their index", async () => {
    const [group] = await plansOf(d1, (db) => countCustomers(db, { groupId: "g" }));
    const [tag] = await plansOf(d1, (db) => countCustomers(db, { tagId: "t" }));
    const [risky] = await plansOf(d1, (db) => countCustomers(db, { risky: true }));
    expect(group).toMatch(/SEARCH customer_group_members/);
    expect(tag).toMatch(/SEARCH customer_tag_assignments/);
    expect(risky).not.toMatch(/SCAN customers\b/);
  });

  it("a page of any size fits one parameter", async () => {
    for (let n = 0; n < 130; n += 1) await customer(`many-${n}`, 1, { phone: `0771${String(n).padStart(6, "0")}` });
    await orders("many-7", ["delivered"]);
    expect(await getAllCustomers(d1.db, { limit: 130 })).toHaveLength(130);
    expect(await customersStageCounts(d1.db, Array.from({ length: 130 }, (_, n) => `many-${n}`))).toEqual([{ customerId: "many-7", stage: "delivered", count: 1 }]);
  });
});
