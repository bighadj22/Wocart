/**
 * The store data an extension reads, on real D1: only with its scope, in the
 * shape the store's Business Events carry, a page at a time on an index.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { eventsOf, staff } from "@/test-utils/events";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import type { Env } from "@/types/env";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { createOrder } from "../../../cod-shared/queries/orders";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { extensionContext } from "./context";
import { extensionData, type ExtensionDataError } from "./data";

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
const orders = () => extensionData(d1.db, new Set([SCOPES.ORDERS_READ])).orders!;

beforeAll(async () => {
  d1 = await createTestD1();
  const db = d1.db;
  await d1.raw.prepare("INSERT INTO stores (id, name, created_at, updated_at) VALUES ('s1', 'Maison', ?1, ?1)").bind(T(0)).run();
  await db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0551234567", wilaya: "Alger", createdAt: T(0) });
  await db.insert(schema.products).values({
    id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2500, hasVariants: false, inventory: 50, lowStockThreshold: 1,
    trackInventory: true, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T(0), updatedAt: T(0),
  });
  const place = (id: string, createdAt: string) =>
    createOrder(
      db,
      { id, orderNumber: `ORD-${id}`, customerId: "c1", customerName: "Karim", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", price: 5000, deliveryFee: 400, codAmount: 5400, createdAt, updatedAt: createdAt },
      [{ id: `${id}-l1`, orderId: id, productId: "robe", productName: "Robe", quantity: 2, pricePerUnit: 2500, lineTotal: 5000, createdAt }],
      staff("u-samira", "Samira"),
    );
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
    expect(order).toEqual(created!.data.order);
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
    const member = (scopes: string[]) => ({ id: "u1", name: "Amina", email: "a@shop.dz", scopes });
    expect((await extensionContext({ passport: AFFILIATES, env: ENV(), member: member([SCOPES.ORDERS_READ]) })).data?.orders).toBeTruthy();
    expect("data" in (await extensionContext({ passport: AFFILIATES, env: ENV(), member: member([SCOPES.PRODUCTS_READ]) }))).toBe(false);
    expect("data" in (await extensionContext({ passport: AFFILIATES, env: ENV(), member: member([SCOPES.ORDERS_READ_ASSIGNED]) }))).toBe(false);
    expect("data" in (await extensionContext({ passport: { ...AFFILIATES, scopes: [SCOPES.PRODUCTS_READ] }, env: ENV(), member: member(["*"]) }))).toBe(false);
    expect((await extensionContext({ passport: AFFILIATES, env: ENV(), member: null })).data?.orders).toBeTruthy();
    expect(extensionData(d1.db, new Set([SCOPES.ORDERS_UPDATE]))).toEqual({});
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
    const spied = extensionData(getDb(spy), new Set([SCOPES.ORDERS_READ])).orders!;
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
