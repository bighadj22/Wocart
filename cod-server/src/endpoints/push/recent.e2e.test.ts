/** The bell's list through the API, on real D1: each member reads what concerns them, about orders they can still open. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { sampleOrder, sampleShipment } from "@/test-utils/events";
import * as schema from "@/db/schema";
import type { AuthUser } from "@/types";
import { exampleEvent } from "@/events/examples";
import { recordEvent } from "../../../../cod-shared/events/record";
import { PUSH_EVENTS, RECENT_SHOWN } from "../../../../cod-shared/push/model";
import router from "./routes";

const T = "2026-12-22T10:00:00.000Z";
const AGENT = { ...staff(["orders:read_assigned"]), id: "agent" } as AuthUser;
const STOCK = { ...staff(["products:read"]), id: "stock" } as AuthUser;
const NOBODY = { ...staff(["customers:read"]), id: "nobody" } as AuthUser;
const ALL_TYPES = PUSH_EVENTS.join(",");
let d1: TestD1;

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  for (const table of [schema.businessEvents, schema.orders, schema.customers, schema.users]) await d1.db.delete(table);
  await d1.db.insert(schema.users).values([ADMIN, AGENT, STOCK, NOBODY].map(({ id, role }) => ({ id, name: id, email: `${id}@acme.dz`, role })));
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Amina", phone: "0551234567", wilaya: "Alger", commune: "Alger Centre", address: "Rue 1", createdAt: T, updatedAt: T } as never);
});

const read = async (user: AuthUser, after = 0, types?: string) => (await apiAs(d1, user, { "/api/push": router }).get(`/api/push/recent?after=${after}${types === undefined ? "" : `&types=${types}`}`)).body.data;
const numbers = async (user: AuthUser, after = 0) => (await read(user, after)).notices.map((notice: { order: { number: string } }) => notice.order.number);

async function order(id: string, assignee: string | null = null) {
  await d1.raw.prepare(`INSERT INTO orders (id, order_number, customer_id, customer_name, phone, price, assignee_id, created_at, updated_at) VALUES (?, ?, 'c1', 'Amina', '0551234567', 2000, ?, ?, ?)`).bind(id, `N-${id}`, assignee, T, T).run();
}
type Told = "order.created" | "order.assigned" | "order.callback_due" | "order.confirmed";
async function happens(type: Told, id: string, { assignee = null, by = null }: { assignee?: string | null; by?: string | null } = {}) {
  const person = assignee ? { id: assignee, name: assignee } : null;
  const data = { order: { ...sampleOrder, id, number: `N-${id}`, assignee: person }, ...(type === "order.assigned" ? { assignee: person, previousAssignee: null, way: "automatic" } : {}) };
  const author = by ? { actor: { kind: "staff", id: by, name: by }, origin: "dashboard" } : { actor: { kind: "shopper", id: null, name: null }, origin: "storefront" };
  await d1.db.batch([recordEvent(d1.db, { type, subjectId: id, orderId: id, occurredAt: T, ...author, data } as never)]);
}

const SYSTEM = { actor: { kind: "system", id: null, name: null }, origin: "schedule" };
async function also(type: "review.submitted" | "stock.low" | "checkout.abandoned", data: object = exampleEvent(type).data, by: string | null = null) {
  const author = by ? { actor: { kind: "staff", id: by, name: by }, origin: "dashboard" } : SYSTEM;
  await d1.db.batch([recordEvent(d1.db, { type, subjectId: "x", orderId: type === "checkout.abandoned" ? null : "gone", occurredAt: T, ...author, data } as never)]);
}
async function parcel(type: "shipment.delivery_failed" | "shipment.returned", id: string, assignee: string | null = null) {
  const person = assignee ? { id: assignee, name: assignee } : null;
  const data = { shipment: sampleShipment, order: { ...sampleOrder, id, number: `N-${id}`, assignee: person }, reason: null, ...(type === "shipment.delivery_failed" ? { attempt: 1 } : {}) };
  await d1.db.batch([recordEvent(d1.db, { type, subjectId: "s1", orderId: id, occurredAt: T, ...SYSTEM, data } as never)]);
}

describe("the bell's list", () => {
  it("is each member's own: what a device of theirs would tell", async () => {
    await order("a");
    await order("b", AGENT.id);
    await happens("order.created", "a");
    await happens("order.created", "b", { assignee: AGENT.id });
    await happens("order.assigned", "b", { assignee: AGENT.id });
    await happens("order.confirmed", "a");
    await happens("order.callback_due", "a");
    expect(await numbers(ADMIN)).toEqual(["N-a", "N-b", "N-a"]);
    expect(await numbers(AGENT)).toEqual(["N-b"]);
    expect(await read(STOCK)).toEqual({ notices: [], cursor: 0 });
    expect(await read(NOBODY)).toEqual({ notices: [], cursor: 0 });
  });

  it("says what happened and on which order, and never who the customer is", async () => {
    await order("a");
    await happens("order.created", "a");
    const { notices } = await read(ADMIN);
    expect(notices).toEqual([{ id: expect.any(String), sequence: expect.any(Number), type: "order.created", occurredAt: T, order: { id: "a", number: "N-a", total: sampleOrder.total } }]);
    expect(JSON.stringify(notices)).not.toMatch(/Amina|0551/);
  });

  it("leaves out what the member did, a deleted order, and one given to someone else since", async () => {
    await order("mine");
    await happens("order.created", "mine", { by: ADMIN.id });
    await happens("order.created", "deleted");
    expect(await numbers(ADMIN)).toEqual([]);
    await order("moved", AGENT.id);
    await happens("order.assigned", "moved", { assignee: AGENT.id });
    expect(await numbers(AGENT)).toEqual(["N-moved"]);
    await d1.db.update(schema.orders).set({ assigneeId: ADMIN.id }).where(eq(schema.orders.id, "moved"));
    expect(await numbers(AGENT)).toEqual([]);
  });

  it("asked again from its cursor, gives only what is new", async () => {
    await order("a");
    await order("b");
    await happens("order.created", "a");
    await happens("order.confirmed", "a");
    const { cursor } = await read(ADMIN);
    expect(await read(ADMIN, cursor)).toEqual({ notices: [], cursor });
    await happens("order.created", "b");
    expect(await numbers(ADMIN, cursor)).toEqual(["N-b"]);
  });

  it("shows the latest thirty, and never walks the whole log", async () => {
    await order("a");
    for (let i = 0; i < RECENT_SHOWN + 5; i++) await happens("order.created", "a");
    expect(await numbers(ADMIN)).toHaveLength(RECENT_SHOWN);
    expect(RECENT_SHOWN).toBe(30);
    const plan = (await d1.raw.prepare("EXPLAIN QUERY PLAN SELECT e.id FROM business_events e LEFT JOIN orders o ON o.id = e.order_id WHERE e.seq > max(0, (SELECT coalesce(max(seq), 0) FROM business_events) - 1000) AND ((e.type IN ('order.created') AND o.id IS NOT NULL) OR e.type IN ('stock.low')) ORDER BY e.seq DESC LIMIT 200").all<{ detail: string }>()).results.map((row) => row.detail);
    expect(plan.join("\n")).toMatch(/SEARCH e USING INTEGER PRIMARY KEY \(rowid>\?\)/);
    expect(plan.join("\n")).not.toMatch(/TEMP B-TREE|SCAN o\b/);
  });

  it("a parcel's failed delivery and its return are told to whoever has the order, and to those who see every order", async () => {
    await order("mine", AGENT.id);
    await order("other");
    await parcel("shipment.delivery_failed", "mine", AGENT.id);
    await parcel("shipment.returned", "other");
    const listed = async (user: AuthUser) => (await read(user, 0, ALL_TYPES)).notices.map((notice: { type: string; order: { number: string } }) => [notice.type, notice.order.number]);
    expect(await listed(ADMIN)).toEqual([["shipment.returned", "N-other"], ["shipment.delivery_failed", "N-mine"]]);
    expect(await listed(AGENT)).toEqual([["shipment.delivery_failed", "N-mine"]]);
  });

  it("a review, low stock and a checkout left say what they are about, each to those who may read it", async () => {
    await also("review.submitted");
    await also("stock.low", undefined, ADMIN.id);
    await also("checkout.abandoned");
    const { notices } = await read(ADMIN, 0, ALL_TYPES);
    const { id: _, sequence: __, ...checkout } = notices[0];
    expect(checkout).toEqual({ type: "checkout.abandoned", occurredAt: T, checkout: { id: exampleEvent("checkout.abandoned").data.checkout.id, product: "Robe kabyle", products: 1, subtotal: { amount: "4500.00", currency: "DZD" } } });
    expect(notices[1]).toMatchObject({ type: "stock.low", stock: { productId: expect.any(String), name: "Robe kabyle", variantLabel: "Rouge / M", sku: expect.any(String), inventory: 3 } });
    expect(notices[2]).toMatchObject({ type: "review.submitted", review: { id: expect.any(String), product: "Robe kabyle", rating: 4 } });
    expect(JSON.stringify(notices)).not.toMatch(/Amina|Yasmine|0551|0661/);
    expect((await read(STOCK, 0, ALL_TYPES)).notices.map((notice: { type: string }) => notice.type)).toEqual(["stock.low"]);
    expect((await read(AGENT, 0, ALL_TYPES)).notices).toEqual([]);
  });

  it("a checkout with no product or price still lists", async () => {
    const { checkout } = exampleEvent("checkout.abandoned").data;
    await also("checkout.abandoned", { checkout: { ...checkout, lines: [], subtotal: null } });
    expect((await read(ADMIN, 0, ALL_TYPES)).notices[0].checkout).toEqual({ id: checkout.id, product: null, products: 0, subtotal: null });
  });

  it("lists only the kinds asked for: without a word, the three a dashboard before them knows", async () => {
    await order("a");
    await happens("order.created", "a");
    await parcel("shipment.returned", "a");
    await also("stock.low");
    const types = async (asked?: string) => (await read(ADMIN, 0, asked)).notices.map((notice: { type: string }) => notice.type);
    expect(await types()).toEqual(["order.created"]);
    expect(await types("stock.low")).toEqual(["stock.low"]);
    expect(await types("stock.low,shipment.returned,moon.landing,order.confirmed")).toEqual(["stock.low", "shipment.returned"]);
    expect(await types("moon.landing")).toEqual([]);
  });

  it("refuses a cursor that is not one", async () => {
    expect((await apiAs(d1, ADMIN, { "/api/push": router }).get("/api/push/recent?after=-1")).status).toBe(400);
  });
});
