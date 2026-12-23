/**
 * Winning back abandoned checkouts, on real D1 and through the real routes:
 * what counts as abandoned, what each view holds, contacts, follow-up members,
 * and the order made from a checkout.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { plansOf } from "@/test-utils/plans";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import * as schema from "@/db/schema";
import { sweepAbandonedOrders } from "@/cron/sweep-abandoned-orders";
import { exampleEvent } from "@/events/examples";
import { EVENT_DATA_SCHEMAS } from "@/events/catalogue";
import type { Env } from "@/types";
import { readEventLog } from "../../../../cod-shared/events/log";
import { sweepPendingToAbandoned } from "../../../../cod-shared/queries/abandoned-orders";
import { listCheckouts, recoveryStats } from "../../../../cod-shared/queries/checkout-recovery";
import abandonedOrders from "./routes";
import orders from "../orders/routes";
import users from "../users/routes";

let d1: TestD1;
const T = "2026-10-01T00:00:00.000Z";
const NOW = new Date();
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const DAY = 24 * 60;
const ROUTES = { "/api/abandoned-orders": abandonedOrders, "/api/orders": orders, "/api/users": users };
const admin = () => apiAs(d1, ADMIN, ROUTES);
const as = (scopes: string[]) => apiAs(d1, staff(scopes), ROUTES);
const FOLLOW_UP = ["abandoned_orders:read", "abandoned_orders:manage"];

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  await d1.raw.batch(["order_attribution", "business_events", "order_products", "stock_movements", "orders", "abandoned_orders", "customers", "products", "shipping_rules", "shipping_profiles", "activity_logs", "user_scopes", "users", "stores"].map((table) => d1.raw.prepare(`DELETE FROM ${table}`)));
  await d1.db.insert(schema.stores).values({ id: "s", name: "Boutique", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "admin_1", name: "Admin", email: "admin@example.com", role: "admin", status: "active" },
    { id: "staff_1", name: "Staff", email: "staff@example.com", role: "staff", status: "active" },
    { id: "reader", name: "Reader", email: "reader@example.com", role: "staff", status: "active" },
    { id: "gone", name: "Gone", email: "gone@example.com", role: "admin", status: "inactive" },
  ] as never);
  await d1.db.insert(schema.userScopes).values([
    { id: "g1", userId: "staff_1", scope: "abandoned_orders:manage", grantedAt: T },
    { id: "g2", userId: "reader", scope: "abandoned_orders:read", grantedAt: T },
  ] as never);
  await d1.db.insert(schema.shippingProfiles).values({ id: "default", name: "Default", isDefault: true, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.shippingRules).values({ id: "r16", profileId: "default", wilayaId: 16, homePrice: 600, stopDeskPrice: 300, homeEnabled: true, stopDeskEnabled: true, createdAt: T });
  await d1.db.insert(schema.products).values({ id: "robe", name: "Robe", handle: "robe", price: 3000, sku: "ROBE", status: "ACTIVE", trackInventory: true, inventory: 10, createdAt: T, updatedAt: T });
  await d1.db.insert(schema.customers).values({ id: "amel", name: "Amel Kaci", phone: "0551234567", wilaya: "Alger", createdAt: T });
});

type Checkout = typeof schema.abandonedOrders.$inferInsert;
async function checkout(id: string, values: Partial<Checkout> = {}) {
  const at = values.createdAt ?? ago(60);
  await d1.db.insert(schema.abandonedOrders).values({ id, sessionId: `session-${id}`, customerName: "Amel Kaci", phone: "0551234567", productId: "robe", productName: "Robe", price: 3000, status: "abandoned", abandonedAt: values.status === "pending" ? null : at, createdAt: at, updatedAt: at, ...values });
}
const stored = (id: string) => d1.db.select().from(schema.abandonedOrders).where(eq(schema.abandonedOrders.id, id)).get();

async function order(id: string, values: Partial<typeof schema.orders.$inferInsert> = {}) {
  await d1.db.insert(schema.orders).values({ id, orderNumber: `N-${id}`, customerId: "amel", customerName: "Amel Kaci", phone: "0551234567", price: 3000, status: "new", deliveryType: "home", deliveryFee: 600, codAmount: 3600, createdAt: ago(5), updatedAt: ago(5), ...values });
}

const newOrder = (extra: Record<string, unknown> = {}) => ({
  customerId: "amel",
  customerName: "Amel Kaci",
  phone: "0551234567",
  wilayaId: 16,
  communeId: "c-16-001",
  address: "Rue 1",
  price: 3000,
  products: [{ productId: "robe", productName: "Robe", quantity: 1, pricePerUnit: 3000, lineTotal: 3000 }],
  ...extra,
});

const ids = async (query: string) => (await admin().get(`/api/abandoned-orders?${query}`)).body.data.map((row: { id: string }) => row.id);

describe("calling a checkout abandoned", () => {
  it("waits 30 minutes from the last keystroke, and dates it at that keystroke", async () => {
    await checkout("typing", { status: "pending", createdAt: ago(120), updatedAt: ago(29) });
    await checkout("left", { status: "pending", createdAt: ago(120), updatedAt: ago(31) });
    expect(await sweepPendingToAbandoned(d1.db, NOW)).toBe(1);
    expect(await stored("typing")).toMatchObject({ status: "pending", abandonedAt: null });
    expect(await stored("left")).toMatchObject({ status: "abandoned", abandonedAt: ago(31), updatedAt: NOW.toISOString() });
  });

  it("dates the ones an older server swept without a date, and touches nothing else", async () => {
    await checkout("old", { abandonedAt: null, createdAt: ago(300) });
    await checkout("dated", { createdAt: ago(400), abandonedAt: ago(350) });
    await checkout("ordinary", { status: "converted", abandonedAt: null });
    expect(await sweepPendingToAbandoned(d1.db, NOW)).toBe(0);
    expect((await stored("old"))!.abandonedAt).toBe(ago(300));
    expect((await stored("dated"))!.abandonedAt).toBe(ago(350));
    expect((await stored("ordinary"))!.abandonedAt).toBeNull();
  });
});

describe("telling that a checkout was left", () => {
  const told = async () => (await d1.db.select().from(schema.businessEvents)).map((row) => ({ ...row, data: JSON.parse(row.data) }));
  const left = (id: string, values: Partial<Checkout> = {}) => checkout(id, { status: "pending", createdAt: ago(60), updatedAt: ago(40), ...values });

  it("says it once, with what the shopper had filled in, about no order", async () => {
    await left("c", { wilayaName: "Alger", communeName: "Hydra", variantId: "v", variantLabel: "Rouge" });
    await sweepPendingToAbandoned(d1.db, NOW);
    await sweepPendingToAbandoned(d1.db, new Date(NOW.getTime() + 60_000));
    const [event, ...more] = await told();
    expect(more).toEqual([]);
    expect(event).toMatchObject({ type: "checkout.abandoned", version: 1, subjectType: "checkout", subjectId: "c", orderId: "", actorKind: "system", actorId: null, origin: "schedule", occurredAt: ago(40) });
    expect(event!.data).toEqual({
      checkout: {
        id: "c", customer: { name: "Amel Kaci", phone: "0551234567" }, destination: { wilaya: "Alger", commune: "Hydra" },
        lines: [{ productId: "robe", variantId: "v", name: "Robe", variantLabel: "Rouge", quantity: 1 }],
        subtotal: { amount: "3000.00", currency: "DZD" }, startedAt: ago(60), abandonedAt: ago(40),
      },
    });
    expect((await readEventLog(d1.db, { limit: 10 })).events[0]!.orderId).toBeNull();
  });

  it("says one thing for each checkout, whatever each one holds", async () => {
    const basket = JSON.stringify([{ productId: "robe", productName: "Robe", variantId: null, variantLabel: null, quantity: 2, unitPrice: 3000 }, { productId: "sac", productName: "Sac", quantity: 1, unitPrice: 500 }]);
    await left("basket", { phone: "0660000001", itemsJson: basket, price: 6500 });
    await left("nothing", { phone: "0660000002", productId: null, productName: null, price: null });
    await left("damaged", { phone: "0660000003", itemsJson: "{oops" });
    await left("strange", { phone: "0660000004", itemsJson: JSON.stringify(["x", 3, null, { quantity: 2 }, { productId: "robe" }]) });
    expect(await sweepPendingToAbandoned(d1.db, NOW)).toBe(4);
    const events = await told();
    expect(new Set(events.map((event) => event.id)).size).toBe(4);
    for (const event of events) expect(EVENT_DATA_SCHEMAS["checkout.abandoned"].safeParse(event.data).error, event.subjectId).toBeUndefined();
    const lines = Object.fromEntries(events.map((event) => [event.subjectId, event.data.checkout.lines.map((line: { name: string; quantity: number }) => `${line.quantity} ${line.name}`)]));
    expect(lines).toEqual({ basket: ["2 Robe", "1 Sac"], nothing: [], damaged: ["1 Robe"], strange: ["1 "] });
    expect(events.find((event) => event.subjectId === "nothing")!.data.checkout.subtotal).toBeNull();
  });

  it("says nothing of a shopper who ordered since, one still typing, or one left long ago", async () => {
    await left("ordered");
    await order("since", { createdAt: ago(35) });
    await left("before", { phone: "0660000001" });
    await checkout("typing", { status: "pending", phone: "0660000002", updatedAt: ago(5) });
    await checkout("long-ago", { phone: "0660000003", createdAt: ago(500) });
    expect(await sweepPendingToAbandoned(d1.db, NOW)).toBe(2);
    expect((await told()).map((event) => event.subjectId)).toEqual(["before"]);
  });

  it("an order placed before the checkout does not silence it", async () => {
    await order("earlier", { createdAt: ago(90) });
    await left("c");
    await sweepPendingToAbandoned(d1.db, NOW);
    expect(await told()).toHaveLength(1);
  });

  it("the schedule wakes the drain when there is something to tell, and only then", async () => {
    const sent: unknown[] = [];
    const env = { DB: d1.raw, EVENTS_QUEUE: { send: async (message: unknown) => void sent.push(message) } } as unknown as Env;
    await sweepAbandonedOrders(env);
    expect(sent).toEqual([]);
    await left("c");
    await sweepAbandonedOrders(env);
    expect(sent).toEqual([{ kind: "drain" }]);
  });

  it("its example is what the store records", async () => {
    await left("c", { wilayaName: "Alger" });
    await sweepPendingToAbandoned(d1.db, NOW);
    const shape = (value: unknown): unknown => (Array.isArray(value) ? value.map(shape) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)])) : null);
    expect(shape((await told())[0]!.data)).toEqual(shape(exampleEvent("checkout.abandoned").data));
  });
});

describe("the views", () => {
  beforeEach(async () => {
    await checkout("waiting", { phone: "0660000001", createdAt: ago(100) });
    await checkout("ordered-elsewhere", { createdAt: ago(90) });
    await checkout("called", { status: "contacted", phone: "0660000002", createdAt: ago(80) });
    await checkout("won", { status: "converted", phone: "0660000003", createdAt: ago(70), convertedOrderId: "o-won", convertedOrderNumber: "N-o-won" });
    await checkout("no-thanks", { status: "lost", phone: "0660000004", createdAt: ago(60) });
    await checkout("ordinary", { status: "converted", abandonedAt: null, phone: "0660000005", convertedOrderId: "o-ordinary", convertedOrderNumber: "N-o-ordinary", createdAt: ago(50) });
    await checkout("typing", { status: "pending", phone: "0660000006", createdAt: ago(5) });
    await order("o-later");
    await order("o-won", { price: 2500, createdAt: ago(3) });
    await order("o-ordinary", { price: 9000, createdAt: ago(2) });
  });

  it("hold what they say, the latest first", async () => {
    expect(await ids("view=to_contact")).toEqual(["waiting"]);
    expect(await ids("view=contacted")).toEqual(["called"]);
    expect(await ids("view=recovered")).toEqual(["won"]);
    expect(await ids("view=lost")).toEqual(["no-thanks"]);
    expect(await ids("")).toEqual(["no-thanks", "won", "called", "ordered-elsewhere", "waiting"]);
    expect(await ids("status=pending")).toEqual(["typing"]);
    expect(await ids("status=abandoned")).toEqual(["ordered-elsewhere", "waiting"]);
  });

  it("an ordinary order is never counted as won back, and the numbers are the lists'", async () => {
    const { body } = await admin().get("/api/abandoned-orders/stats");
    expect(body.data).toEqual({
      totalAbandoned: 1,
      totalConverted: 1,
      views: { to_contact: 1, contacted: 1, recovered: 1, lost: 1, all: 5 },
      stillOrdering: 1,
      recoveredLately: { days: 30, orders: 1, value: 2500 },
    });
  });

  it("names the order the same phone placed since", async () => {
    const { body } = await admin().get("/api/abandoned-orders/ordered-elsewhere");
    expect(body.data.orderedSince).toEqual({ id: "o-later", orderNumber: "N-o-later" });
    expect((await admin().get("/api/abandoned-orders/waiting")).body.data.orderedSince).toBeNull();
  });

  it("a shopper who left several is there to contact once, with the latest, whatever becomes of it", async () => {
    await checkout("waiting-too", { phone: "0660000001", createdAt: ago(40) });
    const answers = async () => Object.fromEntries((await admin().get("/api/abandoned-orders?limit=50")).body.data.map((row: { id: string; leftAgain: boolean }) => [row.id, row.leftAgain]));
    expect(await ids("view=to_contact")).toEqual(["waiting-too"]);
    expect((await recoveryStats(d1.db, NOW)).views).toMatchObject({ to_contact: 1, all: 6 });
    expect(await answers()).toMatchObject({ waiting: true, "waiting-too": false, called: false });
    await admin().post("/api/abandoned-orders/waiting-too/contacts", { channel: "call" });
    expect(await ids("view=to_contact")).toEqual([]);
    expect(await ids("")).toContain("waiting");
  });

  it("nobody is called while they order again; a later checkout deleted, or whose order was deleted, gives the earlier one back", async () => {
    await checkout("again", { phone: "0660000001", status: "pending", createdAt: ago(3) });
    expect(await ids("view=to_contact")).toEqual([]);
    await d1.db.update(schema.abandonedOrders).set({ status: "converted" }).where(eq(schema.abandonedOrders.id, "again"));
    expect(await ids("view=to_contact")).toEqual(["waiting"]);
    await d1.db.update(schema.abandonedOrders).set({ status: "pending" }).where(eq(schema.abandonedOrders.id, "again"));
    await admin().delete("/api/abandoned-orders/again");
    expect(await ids("view=to_contact")).toEqual(["waiting"]);
  });

  it("two checkouts of the very same moment leave one to contact", async () => {
    await checkout("wa", { phone: "0660000001", createdAt: ago(100) });
    expect(await ids("view=to_contact")).toEqual(["waiting"]);
  });

  it("counts who may still finish by shopper, and not one who ordered meanwhile", async () => {
    await checkout("typing-twice", { status: "pending", phone: "0660000006", createdAt: ago(4) });
    await checkout("typing-other", { status: "pending", phone: "0660000007", createdAt: ago(4) });
    await checkout("typed-then-ordered", { status: "pending", createdAt: ago(20) });
    expect((await recoveryStats(d1.db, NOW)).stillOrdering).toBe(2);
  });

  it("an order placed before the checkout says nothing about it", async () => {
    await d1.db.update(schema.orders).set({ createdAt: ago(95) });
    expect(await ids("view=to_contact")).toEqual(["ordered-elsewhere", "waiting"]);
  });

  it("the money won back leaves out cancelled orders and those older than 30 days", async () => {
    await order("o-cancelled", { status: "cancelled" });
    await order("o-old", { createdAt: ago(31 * DAY) });
    await order("o-recent", { createdAt: ago(29 * DAY), price: 400 });
    for (const id of ["o-cancelled", "o-old", "o-recent"]) await checkout(`for-${id}`, { status: "converted", convertedOrderId: id, createdAt: ago(40 * DAY) });
    expect((await recoveryStats(d1.db, NOW)).recoveredLately).toEqual({ days: 30, orders: 2, value: 2900 });
  });
});

describe("the list", () => {
  it("answers counts and money of zero for a store with none", async () => {
    expect((await admin().get("/api/abandoned-orders/stats")).body.data).toEqual({ totalAbandoned: 0, totalConverted: 0, views: { to_contact: 0, contacted: 0, recovered: 0, lost: 0, all: 0 }, stillOrdering: 0, recoveredLately: { days: 30, orders: 0, value: 0 } });
    expect((await admin().get("/api/abandoned-orders")).body).toMatchObject({ data: [], total: 0 });
  });

  it("pages through every checkout once, with the total", async () => {
    for (let i = 0; i < 7; i++) await checkout(`c${i}`, { createdAt: ago(60) });
    const pages = await Promise.all([0, 3, 6, 9].map((offset) => admin().get(`/api/abandoned-orders?limit=3&offset=${offset}`)));
    expect(pages.map((page) => page.body.total)).toEqual([7, 7, 7, 7]);
    expect(pages.flatMap((page) => page.body.data.map((row: { id: string }) => row.id))).toEqual(["c6", "c5", "c4", "c3", "c2", "c1", "c0"]);
  });

  it("finds by name, phone, and any product of the basket", async () => {
    const items = (name: string) => JSON.stringify([{ productId: "a", productName: "Robe", quantity: 1, unitPrice: 1 }, { productId: "b", productName: name, quantity: 2, unitPrice: 5 }]);
    await checkout("basket", { customerName: "Sara", phone: "0660000001", itemsJson: items("Sac 100%"), itemCount: 2 });
    await checkout("single", { customerName: "Nour", phone: "0770000002", productName: "Montre" });
    expect(await ids("search=sar")).toEqual(["basket"]);
    expect(await ids("search=077000")).toEqual(["single"]);
    expect(await ids("search=montr")).toEqual(["single"]);
    expect(await ids(`search=${encodeURIComponent("100%")}`)).toEqual(["basket"]);
    expect(await ids("search=absent")).toEqual([]);
    expect(await ids(`search=${encodeURIComponent("  ")}`)).toHaveLength(2);
    const { body } = await admin().get("/api/abandoned-orders/basket");
    expect(body.data.items.map((item: { productName: string }) => item.productName)).toEqual(["Robe", "Sac 100%"]);
    expect(body.data).not.toHaveProperty("itemsJson");
    expect(body.data).not.toHaveProperty("attributionJson");
  });

  it("the order a checkout became is not one placed since", async () => {
    await checkout("came-back", { status: "converted", createdAt: ago(30), convertedOrderId: "o", convertedOrderNumber: "N-o" });
    await order("o");
    expect((await admin().get("/api/abandoned-orders/came-back")).body.data).toMatchObject({ convertedOrderId: "o", orderedSince: null });
  });

  it("filters by who follows it up", async () => {
    await checkout("mine", { assigneeId: "staff_1", lastRecoveryBy: "admin_1" });
    await checkout("nobody");
    expect(await ids("assignee=staff_1")).toEqual(["mine"]);
    expect(await ids("assignee=none")).toEqual(["nobody"]);
    const listed = (await admin().get("/api/abandoned-orders?assignee=staff_1")).body.data[0];
    expect(listed).toMatchObject({ assigneeId: "staff_1", assigneeName: "Staff", lastRecoveryByName: "Admin", convertedOrderId: null, orderedSince: null });
    expect((await admin().get("/api/abandoned-orders/mine")).body.data).toEqual(listed);
  });

  it("refuses a view, a status or a page size it does not know", async () => {
    for (const query of ["view=other", "status=bogus", "limit=201", "limit=0", "offset=-1"]) expect((await admin().get(`/api/abandoned-orders?${query}`)).status, query).toBe(400);
  });
});

describe("following a checkout up", () => {
  it("a call or a message counts one attempt, says who and how, and moves it to contacted", async () => {
    await checkout("c");
    const { status, body } = await admin().post("/api/abandoned-orders/c/contacts", { channel: "whatsapp" });
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ status: "contacted", recoveryAttempts: 1, lastRecoveryBy: "admin_1", lastRecoveryByName: "Admin", lastRecoveryChannel: "whatsapp", abandonedAt: ago(60) });
    await as(FOLLOW_UP).post("/api/abandoned-orders/c/contacts", { channel: "call" });
    expect(await stored("c")).toMatchObject({ recoveryAttempts: 2, lastRecoveryBy: "staff_1", lastRecoveryChannel: "call" });
    const log = await d1.db.select().from(schema.activityLogs).all();
    expect(log.map((row) => row.action)).toEqual(["abandoned_order.contacted", "abandoned_order.contacted"]);
  });

  it("who follows it and where it stands are in the activity, by name", async () => {
    await checkout("c");
    await d1.raw.prepare("DELETE FROM activity_logs").run();
    await admin().patch("/api/abandoned-orders/c", { status: "contacted", assigneeId: "staff_1" });
    await admin().patch("/api/abandoned-orders/c", { assigneeId: null });
    const log = await d1.db.select().from(schema.activityLogs).all();
    expect(log.map((row) => [row.action, JSON.parse(row.metadata!)])).toEqual([
      ["abandoned_order.status_changed", { status: "contacted" }],
      ["abandoned_order.assigned", { to: "staff_1", member: "Staff" }],
      ["abandoned_order.assigned", { to: null, member: null }],
    ]);
  });

  it("a call never reopens what is closed", async () => {
    for (const status of ["lost", "converted"] as const) {
      await checkout(status, { status });
      await admin().post(`/api/abandoned-orders/${status}/contacts`, { channel: "call" });
      expect(await stored(status)).toMatchObject({ status, recoveryAttempts: 1 });
    }
  });

  it("a shopper called while still typing counts as abandoned from their last keystroke", async () => {
    await checkout("fresh", { status: "pending", createdAt: ago(20), updatedAt: ago(10) });
    await admin().post("/api/abandoned-orders/fresh/contacts", { channel: "call" });
    expect(await stored("fresh")).toMatchObject({ status: "contacted", abandonedAt: ago(10) });
  });

  it("changes only what it is given", async () => {
    await checkout("c", { note: "Call after 6" });
    await admin().patch("/api/abandoned-orders/c", { status: "lost" });
    expect(await stored("c")).toMatchObject({ status: "lost", note: "Call after 6", assigneeId: null, abandonedAt: ago(60) });
    await admin().patch("/api/abandoned-orders/c", { note: "  Wants red  " });
    expect(await stored("c")).toMatchObject({ status: "lost", note: "Wants red" });
    await admin().patch("/api/abandoned-orders/c", { note: "" });
    expect((await stored("c"))!.note).toBeNull();
    await admin().patch("/api/abandoned-orders/c/status", { status: "abandoned" });
    expect((await stored("c"))!.status).toBe("abandoned");
  });

  it("closing one while it is still being typed dates it at the last keystroke; leaving it pending does not", async () => {
    await checkout("fresh", { status: "pending", createdAt: ago(20), updatedAt: ago(10) });
    await admin().patch("/api/abandoned-orders/fresh", { status: "pending" });
    expect((await stored("fresh"))!.abandonedAt).toBeNull();
    await checkout("closed", { status: "pending", createdAt: ago(20), updatedAt: ago(10) });
    await admin().patch("/api/abandoned-orders/closed", { status: "lost" });
    expect(await stored("closed")).toMatchObject({ status: "lost", abandonedAt: ago(10) });
    expect(await ids("view=lost")).toEqual(["closed"]);
  });

  it("goes only to an active member who may follow up", async () => {
    await checkout("c");
    expect((await admin().get("/api/abandoned-orders/members")).body.data).toEqual([{ userId: "admin_1", name: "Admin" }, { userId: "staff_1", name: "Staff" }]);
    expect((await admin().patch("/api/abandoned-orders/c", { assigneeId: "staff_1" })).body.data).toMatchObject({ assigneeId: "staff_1", assigneeName: "Staff" });
    for (const assigneeId of ["reader", "gone", "nobody-like-that"]) {
      const refused = await admin().patch("/api/abandoned-orders/c", { assigneeId });
      expect(refused.status, assigneeId).toBe(400);
      expect(JSON.stringify(refused.body)).toContain("CANNOT_FOLLOW_UP");
    }
    expect((await stored("c"))!.assigneeId).toBe("staff_1");
    expect((await admin().patch("/api/abandoned-orders/c", { assigneeId: null })).body.data.assigneeId).toBeNull();
  });

  it("a deactivated member's open checkouts go back to nobody; what they closed stays theirs", async () => {
    await checkout("open", { assigneeId: "staff_1" });
    await checkout("called", { assigneeId: "staff_1", status: "contacted" });
    await checkout("won", { assigneeId: "staff_1", status: "converted" });
    await checkout("other", { assigneeId: "admin_1" });
    const answer = await admin().patch("/api/users/staff_1", { status: "inactive" });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect((await d1.db.select({ id: schema.abandonedOrders.id, assigneeId: schema.abandonedOrders.assigneeId }).from(schema.abandonedOrders).orderBy(schema.abandonedOrders.id)).map((row) => [row.id, row.assigneeId])).toEqual([["called", null], ["open", null], ["other", "admin_1"], ["won", "staff_1"]]);
  });

  it("deletes one for good, and says when there is none", async () => {
    await checkout("c");
    expect((await admin().delete("/api/abandoned-orders/c")).status).toBe(200);
    expect(await stored("c")).toBeUndefined();
    const answers = await Promise.all([
      admin().get("/api/abandoned-orders/c"),
      admin().delete("/api/abandoned-orders/c"),
      admin().patch("/api/abandoned-orders/c", { note: "x" }),
      admin().patch("/api/abandoned-orders/c/status", { status: "lost" }),
      admin().post("/api/abandoned-orders/c/contacts", { channel: "call" }),
    ]);
    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(JSON.stringify(answer.body)).toContain("ABANDONED_ORDER_NOT_FOUND");
    }
  });

  it("refuses a change that changes nothing, an unknown channel and a note too long", async () => {
    await checkout("c");
    expect((await admin().patch("/api/abandoned-orders/c", {})).status).toBe(400);
    expect((await admin().patch("/api/abandoned-orders/c", { note: "x".repeat(1001) })).status).toBe(400);
    expect((await admin().post("/api/abandoned-orders/c/contacts", { channel: "sms" })).status).toBe(400);
  });

  it("reading needs one permission, acting another", async () => {
    await checkout("c");
    const reader = as(["abandoned_orders:read"]);
    for (const path of ["", "/stats", "/members", "/c"]) {
      expect((await reader.get(`/api/abandoned-orders${path}`)).status, path).toBe(200);
      expect((await as(["orders:read"]).get(`/api/abandoned-orders${path}`)).status, path).toBe(403);
    }
    expect((await reader.patch("/api/abandoned-orders/c", { note: "x" })).status).toBe(403);
    expect((await reader.patch("/api/abandoned-orders/c/status", { status: "lost" })).status).toBe(403);
    expect((await reader.post("/api/abandoned-orders/c/contacts", { channel: "call" })).status).toBe(403);
    expect((await reader.delete("/api/abandoned-orders/c")).status).toBe(403);
    expect(await stored("c")).toMatchObject({ status: "abandoned", note: null, recoveryAttempts: 0 });
  });
});

describe("the order made from a checkout", () => {
  const ad = { at: ago(6 * DAY + 10), params: { utm_source: "facebook", utm_medium: "paid_social", utm_campaign: "120200000000000001", fbclid: "IwAR2F4-dbP0l7Mn1" }, path: "/products/robe", ref: "l.facebook.com" };

  it("closes the checkout and keeps the shopper's ad, Meta ids and device", async () => {
    await checkout("c", { status: "contacted", createdAt: ago(6 * DAY), abandonedAt: ago(6 * DAY), fbc: "fb.1.1.abc", fbp: "fb.1.1.def", ipAddress: "41.0.0.1", userAgent: "Phone", attributionJson: JSON.stringify({ last: ad, visit: ad, first: null, source: null }) });
    const answer = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    const { id: orderId, orderNumber } = answer.body.data;
    expect(await stored("c")).toMatchObject({ status: "converted", convertedOrderId: orderId, convertedOrderNumber: orderNumber, abandonedAt: ago(6 * DAY) });
    expect(await d1.db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get()).toMatchObject({ orderNumber, fbc: "fb.1.1.abc", fbp: "fb.1.1.def", ipAddress: "41.0.0.1", userAgent: "Phone", price: 3000 });
    expect(await d1.db.select().from(schema.orderAttribution).where(eq(schema.orderAttribution.orderId, orderId)).get()).toMatchObject({ method: "captured", channel: "paid_social", campaignId: "120200000000000001", platform: "meta" });
    expect((await admin().get("/api/abandoned-orders/stats")).body.data).toMatchObject({ totalConverted: 1, recoveredLately: { orders: 1, value: 3000 } });
  });

  it("credits the ad as of when the shopper left, however late the call that won them back", async () => {
    const left = ago(400 * DAY);
    const click = { ...ad, at: new Date(Date.parse(left) - 60_000).toISOString() };
    await checkout("late", { createdAt: left, abandonedAt: left, attributionJson: JSON.stringify({ last: click, visit: click, first: null, source: null }) });
    const { body } = await admin().post("/api/orders", newOrder({ abandonedOrderId: "late" }));
    expect(await d1.db.select().from(schema.orderAttribution).where(eq(schema.orderAttribution.orderId, body.data.id)).get()).toMatchObject({ channel: "paid_social", campaignId: "120200000000000001" });
  });

  it("without a captured visit, it is an order the store entered", async () => {
    await checkout("c");
    const { body } = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(await d1.db.select().from(schema.orderAttribution).where(eq(schema.orderAttribution.orderId, body.data.id)).get()).toMatchObject({ method: "entered" });
  });

  it("is made once: a second press, or two members at once, are refused with the first order named", async () => {
    await checkout("c");
    const both = await Promise.all([admin().post("/api/orders", newOrder({ abandonedOrderId: "c" })), admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }))]);
    expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const made = both.find((answer) => answer.status === 201)!.body.data;
    const again = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).toContain("CHECKOUT_ALREADY_ORDERED");
    expect(JSON.stringify(again.body)).toContain(made.id);
    expect(await d1.db.select().from(schema.orders).all()).toHaveLength(1);
    expect((await d1.db.select().from(schema.products).get())!.inventory).toBe(9);
  });

  it("two members at the very same moment: the database takes one, and the other writes nothing", async () => {
    await checkout("c");
    await order("first", { checkoutKey: "abandoned:c" });
    const refused = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain("CHECKOUT_ALREADY_ORDERED");
    expect((await d1.db.select().from(schema.products).get())!.inventory).toBe(10);
    expect((await stored("c"))!.status).toBe("abandoned");
  });

  it("can be made again once its order is deleted, which the list then no longer links", async () => {
    await checkout("c");
    const first = (await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }))).body.data;
    expect((await admin().get("/api/abandoned-orders/c")).body.data.convertedOrderId).toBe(first.id);
    expect((await admin().delete(`/api/orders/${first.id}`)).status).toBe(200);
    expect((await admin().get("/api/abandoned-orders/c")).body.data).toMatchObject({ convertedOrderId: null, convertedOrderNumber: first.orderNumber });
    const second = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(second.status).toBe(201);
    expect((await stored("c"))!.convertedOrderId).toBe(second.body.data.id);
  });

  it("an order that is refused leaves the checkout open", async () => {
    await checkout("c");
    const refused = await admin().post("/api/orders", newOrder({ abandonedOrderId: "c", products: [{ productId: "robe", productName: "Robe", quantity: 11, pricePerUnit: 3000, lineTotal: 33000 }], price: 33000 }));
    expect(refused).toMatchObject({ status: 422, body: { code: "INSUFFICIENT_STOCK" } });
    expect(await stored("c")).toMatchObject({ status: "abandoned", convertedOrderId: null });
  });

  it("needs a checkout that exists, and the permission to follow up", async () => {
    await checkout("c");
    expect((await admin().post("/api/orders", newOrder({ abandonedOrderId: "none" }))).status).toBe(404);
    const taker = as(["orders:create", "orders:read", "customers:read"]);
    const refused = await taker.post("/api/orders", newOrder({ abandonedOrderId: "c" }));
    expect(refused.status).toBe(403);
    expect((await taker.post("/api/orders", newOrder())).status).toBe(201);
    expect((await stored("c"))!.status).toBe("abandoned");
  });
});

describe("what each query reads", () => {
  it("the lists walk their index already in order, and never the orders or customers whole", async () => {
    for (const view of ["to_contact", "contacted", "recovered", "lost"] as const) {
      const [rows] = await plansOf(d1, (db) => listCheckouts(db, { view }));
      expect(rows, view).toContain("abandoned_orders_status_abandoned");
    }
    const every = await plansOf(d1, (db) => listCheckouts(db));
    expect(every[0]).toContain("abandoned_orders_abandoned");
    for (const plan of [...every, ...(await plansOf(d1, (db) => recoveryStats(db)))]) expect(plan).not.toMatch(/SCAN (o|c|later|orders|customers|assignee|contacted_by)\b/);
  });

  it("the sweep reads only what is open", async () => {
    for (const plan of await plansOf(d1, (db) => sweepPendingToAbandoned(db))) expect(plan).not.toMatch(/SCAN abandoned_orders/);
  });
});
