/**
 * The store data an extension reads, on real D1: only with its scope, in the
 * shape the store's Business Events carry, a page at a time on an index.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { eventsOf, staff, type LoggedEvent } from "@/test-utils/events";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import type { Env } from "@/types/env";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { createOrder } from "../../../cod-shared/queries/orders";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { values } from "@/test-utils/extensions";
import { extensionContext } from "./context";
import { extensionData, type DataAuthor, type ExtensionDataError } from "./data";
import { reserveCarrierShipment } from "../../../cod-shared/shipments/handoff";

let d1: TestD1;
const T = (minute: number) => `2026-12-08T10:${String(minute).padStart(2, "0")}:00.000Z`;
const words = (text: string) => ({ ar: text, en: text, fr: text });
const AFFILIATES = defineExtension({ key: "affiliates", name: "Affiliates", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Partners"), permissions: {}, scopes: [SCOPES.ORDERS_READ] });
const ENV = () => ({ DB: d1.raw, BETTER_AUTH_URL: "https://admin.shop.dz", WORKER_SELF_URL: "https://api.shop.dz", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.shop.dz" }) as unknown as Env;
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as ExtensionDataError).code ?? String(error);
  }
  return "resolved";
};
const BY: DataAuthor = { author: { actor: { kind: "staff", id: "u1", name: "Amina" }, origin: "dashboard", extension: "affiliates" }, member: { id: "u1", name: "Amina", role: "staff" as const } };
const orders = () => extensionData(d1.db, new Set([SCOPES.ORDERS_READ]), BY).orders!;
const writer = (by: DataAuthor = BY) => extensionData(d1.db, new Set([SCOPES.ORDERS_READ, SCOPES.ORDERS_UPDATE]), by).orders!;

const place = (id: string, createdAt: string) =>
  createOrder(
    d1.db,
    { id, orderNumber: `ORD-${id}`, customerId: "c1", customerName: "Karim", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", price: 5000, deliveryFee: 400, codAmount: 5400, createdAt, updatedAt: createdAt },
    [{ id: `${id}-l1`, orderId: id, productId: "robe", productName: "Robe", quantity: 2, pricePerUnit: 2500, lineTotal: 5000, createdAt }],
    staff("u-samira", "Samira"),
  );

beforeAll(async () => {
  d1 = await createTestD1();
  const db = d1.db;
  await d1.raw.prepare("INSERT INTO stores (id, name, created_at, updated_at) VALUES ('s1', 'Maison', ?1, ?1)").bind(T(0)).run();
  await db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0551234567", wilaya: "Alger", createdAt: T(0) });
  await db.insert(schema.products).values({
    id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2500, hasVariants: false, inventory: 50, lowStockThreshold: 1,
    trackInventory: true, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T(0), updatedAt: T(0),
  });
  for (const [id, minute] of [["o1", 1], ["o2", 2], ["o3", 3], ["o4", 3], ["o5", 5]] as const) await place(id, T(minute));
  await d1.raw.prepare("UPDATE orders SET status = 'confirmed' WHERE id IN ('o2', 'o4')").run();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("orders an extension reads", () => {
  it("come in the shape the order's Business Events carry", async () => {
    const order = await orders().get("o1");
    const [created] = await eventsOf(d1.db, "o1");
    expect(order).toEqual((created as Extract<LoggedEvent, { type: "order.created" }>).data.order);
    expect(order).toMatchObject({ id: "o1", number: "ORD-o1", customer: { name: "Karim", phone: "0551234567" }, total: { amount: "5400.00", currency: "DZD" } });
    expect(Object.keys(order!)).not.toContain("unitCost");
    expect(await orders().get("missing")).toBeNull();
  });

  it("are listed newest first, a page at a time, each once, the status kept", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await orders().list({ limit: 2, cursor });
      seen.push(...page.items.map((order) => order.id));
      cursor = page.cursor;
    } while (cursor);
    expect(seen).toEqual(["o5", "o4", "o3", "o2", "o1"]);
    expect((await orders().list({ status: "confirmed" })).items.map((order) => order.id)).toEqual(["o4", "o2"]);
    const first = await orders().list({ status: "confirmed", limit: 1 });
    expect((await orders().list({ status: "confirmed", limit: 1, cursor: first.cursor })).items.map((order) => order.id)).toEqual(["o2"]);
    expect((await orders().list()).cursor).toBeNull();
  });

  it("refuses what is not a sane id, query or cursor", async () => {
    for (const id of ["", "x".repeat(129), "a\nb", 7]) expect(await code(orders().get(id as never)), String(id)).toBe("INVALID_ID");
    for (const limit of [0, 101, 2.5]) expect(await code(orders().list({ limit }))).toBe("INVALID_QUERY");
    expect(await code(orders().list({ status: "shipped" as never }))).toBe("INVALID_QUERY");
    expect(await code(orders().list(null as never))).toBe("INVALID_QUERY");
    for (const cursor of ["nope", btoa(JSON.stringify({ c: 1, i: "o1" })), btoa(JSON.stringify({ c: T(1), i: "o".repeat(600) }))]) expect(await code(orders().list({ cursor }))).toBe("INVALID_CURSOR");
  });

  it("are there only for an extension and member that may read orders", async () => {
    const member = (scopes: string[]) => ({ id: "u1", name: "Amina", email: "a@shop.dz", role: "staff" as const, scopes });
    expect((await extensionContext({ values: values(), passport: AFFILIATES, env: ENV(), origin: "dashboard", member: member([SCOPES.ORDERS_READ]) })).data?.orders).toBeTruthy();
    expect("data" in (await extensionContext({ values: values(), passport: AFFILIATES, env: ENV(), origin: "dashboard", member: member([SCOPES.PRODUCTS_READ]) }))).toBe(false);
    expect("data" in (await extensionContext({ values: values(), passport: AFFILIATES, env: ENV(), origin: "dashboard", member: member([SCOPES.ORDERS_READ_ASSIGNED]) }))).toBe(false);
    expect((await extensionContext({ values: values(), passport: { ...AFFILIATES, scopes: [SCOPES.PRODUCTS_READ] }, env: ENV(), origin: "dashboard", member: member(["*"]) })).data?.orders).toBeUndefined();
    expect((await extensionContext({ values: values(), passport: AFFILIATES, env: ENV(), origin: "dashboard", member: null })).data?.orders).toBeTruthy();
    expect(extensionData(d1.db, new Set([SCOPES.ORDERS_UPDATE]), BY)).toEqual({});
  });

  it("are read on an index, never by scanning the orders or sorting them", async () => {
    const sent = new Set<string>();
    const spy = new Proxy(d1.raw, {
      get(target, property) {
        if (property === "prepare") return (sql: string) => (sent.add(sql), target.prepare(sql));
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const spied = extensionData(getDb(spy), new Set([SCOPES.ORDERS_READ]), BY).orders!;
    await spied.get("o1");
    const page = await spied.list({ limit: 1 });
    await spied.list({ limit: 1, cursor: page.cursor });
    await spied.list({ status: "confirmed", limit: 1, cursor: page.cursor });
    expect(sent.size).toBe(4);
    for (const sql of sent) {
      const binds = (sql.match(/\?/g) ?? []).length;
      const { results } = await d1.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...Array.from({ length: binds }, () => "x")).all<{ parent: number; detail: string }>();
      const outer = results.filter((row) => row.parent === 0).map((row) => row.detail);
      expect(outer[0], sql).toMatch(/^(SEARCH|SCAN) orders USING (COVERING )?INDEX/);
      expect(outer.join(" | "), sql).not.toMatch(/TEMP B-TREE/);
    }
  });
});

describe("orders an extension changes", () => {
  const eventRows = (id: string) => d1.raw.prepare("SELECT type, actor_kind, actor_id, origin, extension_key FROM business_events WHERE order_id = ?1 ORDER BY seq").bind(id).all().then((r) => r.results);

  it("move on by the lifecycle, recorded as the member's change through the extension", async () => {
    const seen = (await orders().get("o1"))!;
    const change = await writer().setStatus!(seen, "confirmed");
    expect(change).toMatchObject({ ok: true, order: { id: "o1", status: "confirmed" } });
    expect((await eventRows("o1")).at(-1)).toEqual({ type: "order.confirmed", actor_kind: "staff", actor_id: "u1", origin: "dashboard", extension_key: "affiliates" });
    expect((await eventRows("o1"))[0]).toMatchObject({ type: "order.created", extension_key: null });
    const [created] = await eventsOf(d1.db, "o1");
    expect(created!.type).toBe("order.created");
    const log = await d1.raw.prepare("SELECT actor_id, action, metadata FROM activity_logs WHERE entity_id = 'o1'").first<{ actor_id: string; action: string; metadata: string }>();
    expect(log).toMatchObject({ actor_id: "u1", action: "order.status_changed" });
    expect(JSON.parse(log!.metadata)).toEqual({ from: "new", to: "confirmed", extension: "affiliates" });
  });

  it("never overwrite a change made since the extension read the order", async () => {
    const seen = (await orders().get("o3"))!;
    await d1.raw.prepare("UPDATE orders SET status = 'cancelled' WHERE id = 'o3'").run();
    expect(await writer().setStatus!(seen, "confirmed")).toEqual({ ok: false, reason: "changed" });
    await d1.raw.prepare("UPDATE orders SET status = 'new' WHERE id = 'o3'").run();
    expect(await writer().setStatus!({ ...seen, unansweredCalls: 4 }, "confirmed")).toEqual({ ok: false, reason: "changed" });
    expect((await orders().get("o3"))!.status).toBe("new");
    expect((await eventRows("o3")).map((row) => (row as { type: string }).type)).toEqual(["order.created"]);
  });

  it("refuse a move the lifecycle does not allow, saying which it does", async () => {
    const seen = (await orders().get("o5"))!;
    const refused = await writer().setStatus!(seen, "ready");
    expect(refused).toMatchObject({ ok: false, reason: "not_allowed" });
    expect(refused.ok === false && refused.reason === "not_allowed" ? refused.allowed : []).toContain("confirmed");
    expect(await writer().setStatus!({ id: "missing", status: "new", unansweredCalls: 0 }, "confirmed")).toEqual({ ok: false, reason: "not_found" });
  });

  it("refuse an order a carrier already has", async () => {
    await d1.db.insert(schema.deliveryCompanies).values({ id: "co", name: "Yalidine", nameAr: "-", code: "yalidine", provider: "yalidine", createdAt: T(0), updatedAt: T(0) });
    await d1.raw.prepare("UPDATE orders SET status = 'ready' WHERE id = 'o2'").run();
    const reserved = await reserveCarrierShipment(d1.db, { orderId: "o2", companyId: "co", deliveryType: "home", stationCode: null, weight: null, isFragile: null, shippingCost: null, returnFee: null, createdBy: null });
    expect(reserved.ok).toBe(true);
    expect(await writer().setStatus!((await orders().get("o2"))!, "cancelled")).toEqual({ ok: false, reason: "has_shipment" });
  });

  it("record a scheduled change as the system's, with no member in the activity log", async () => {
    const system: DataAuthor = { author: { actor: { kind: "system", id: null, name: null }, origin: "schedule", extension: "affiliates" }, member: null };
    const before = await d1.raw.prepare("SELECT COUNT(*) AS n FROM activity_logs").first<{ n: number }>();
    expect((await writer(system).setStatus!((await orders().get("o5"))!, "confirmed")).ok).toBe(true);
    expect((await eventRows("o5")).at(-1)).toEqual({ type: "order.confirmed", actor_kind: "system", actor_id: null, origin: "schedule", extension_key: "affiliates" });
    expect(await d1.raw.prepare("SELECT COUNT(*) AS n FROM activity_logs").first()).toEqual(before);
  });

  it("carry the extension's key and the member or the system from the context it is handed", async () => {
    const passport = { ...AFFILIATES, scopes: [SCOPES.ORDERS_UPDATE] };
    await place("o6", T(6));
    await place("o7", T(7));
    const member = { id: "u2", name: "Yacine", email: "y@shop.dz", role: "staff" as const, scopes: [SCOPES.ORDERS_READ, SCOPES.ORDERS_UPDATE] };
    const asMember = await extensionContext({ values: values(), passport, env: ENV(), origin: "api", member });
    expect((await asMember.data!.orders!.setStatus!((await orders().get("o6"))!, "confirmed")).ok).toBe(true);
    expect((await eventRows("o6")).at(-1)).toEqual({ type: "order.confirmed", actor_kind: "staff", actor_id: "u2", origin: "api", extension_key: "affiliates" });
    const scheduled = await extensionContext({ values: values(), passport, env: ENV(), origin: "schedule", member: null });
    expect((await scheduled.data!.orders!.setStatus!((await orders().get("o7"))!, "confirmed")).ok).toBe(true);
    expect((await eventRows("o7")).at(-1)).toEqual({ type: "order.confirmed", actor_kind: "system", actor_id: null, origin: "schedule", extension_key: "affiliates" });
  });

  it("are open only with orders:update, held by both the extension and its member", async () => {
    expect(orders().setStatus).toBeUndefined();
    const member = (scopes: string[]) => ({ id: "u1", name: "Amina", email: "a@shop.dz", role: "staff" as const, scopes });
    const passport = { ...AFFILIATES, scopes: [SCOPES.ORDERS_UPDATE] };
    expect((await extensionContext({ values: values(), passport, env: ENV(), origin: "dashboard", member: member([SCOPES.ORDERS_READ]) })).data?.orders?.setStatus).toBeUndefined();
    expect((await extensionContext({ values: values(), passport, env: ENV(), origin: "dashboard", member: member([SCOPES.ORDERS_READ, SCOPES.ORDERS_UPDATE]) })).data?.orders?.setStatus).toBeTypeOf("function");
    expect((await extensionContext({ values: values(), passport: AFFILIATES, env: ENV(), origin: "dashboard", member: member(["*"]) })).data?.orders?.setStatus).toBeUndefined();
  });

  it("refuse what is not the order as it was read, or not a status", async () => {
    const seen = (await orders().get("o4"))!;
    for (const bad of [null, {}, { ...seen, status: "shipped" }, { ...seen, unansweredCalls: 1.5 }, { ...seen, id: "" }]) expect(await code(writer().setStatus!(bad as never, "confirmed"))).toMatch(/INVALID_(QUERY|ID)/);
    expect(await code(writer().setStatus!(seen, "shipped" as never))).toBe("INVALID_QUERY");
    expect(await code(writer().setStatus!(seen, "new"))).toBe("resolved");
  });
});
