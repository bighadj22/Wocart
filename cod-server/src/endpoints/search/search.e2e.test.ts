/**
 * The search bar on a real D1, asked as members with different permissions
 * ask it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { quickSearch } from "../../../../cod-shared/queries/quick-search";
import { getAllOrders } from "../../../../cod-shared/queries/orders";
import { getAllProducts } from "../../../../cod-shared/queries/products";
import { listCheckouts } from "../../../../cod-shared/queries/checkout-recovery";
import { getAllDrivers } from "../../../../cod-shared/queries/drivers";
import searchRoutes from "./routes";

let d1: TestD1;
const at = (minute: number) => new Date(Date.UTC(2026, 10, 7, 10, minute)).toISOString();
const media = { kind: "direct", origin: "https://media.example" } as never;

const as = (scopes?: string[]) => apiAs(d1, scopes ? staff(scopes) : ADMIN, { "/api/search": searchRoutes });
async function find(q: string, scopes?: string[]) {
  const { status, body } = await as(scopes).get(`/api/search?q=${encodeURIComponent(q)}`);
  expect(status).toBe(200);
  return body.data as Record<"orders" | "customers" | "products", { items: Array<Record<string, any>>; more: boolean } | undefined>;
}
const ids = (kind: { items: Array<{ id?: string }> } | undefined) => kind?.items.map((item) => item.id);

beforeAll(async () => {
  d1 = await createTestD1();
  const { db } = d1;
  await db.insert(schema.users).values({ id: "staff_1", name: "Staff", email: "staff@example.com", createdAt: new Date(), updatedAt: new Date() } as never);
  await db.insert(schema.drivers).values({ id: "dr", firstName: "Amine", lastName: "B", phone: "0661111111", createdAt: at(0), updatedAt: at(0) });
  await db.insert(schema.customers).values([
    { id: "c1", name: "Karim Ziani", phone: "0555123456", phone2: "0770998877", email: "karim@example.dz", wilaya: "الجزائر", wilayaId: 16, createdAt: at(1) },
    { id: "c2", name: "Karima", phone: "0661000000", wilaya: "وهران", wilayaId: 31, createdAt: at(2) },
  ]);
  const order = (id: string, minute: number, more: Partial<typeof schema.orders.$inferInsert> = {}) => ({ id, orderNumber: `ORD-20261107-${id}`, customerId: "c1", customerName: "Karim Ziani", phone: "0555123456", price: 1000, status: "new" as const, createdAt: at(minute), updatedAt: at(minute), ...more });
  await db.insert(schema.orders).values([order("0001", 1, { status: "ready" }), order("0002", 2, { assigneeId: "staff_1", unansweredCalls: 2, status: "unreachable" }), order("0003", 3, { customerId: "c2", customerName: "Karima", phone: "0661000000" })]);
  await db.insert(schema.shipments).values({ id: "s1", orderId: "0001", kind: "driver", driverId: "dr", trackingNumber: "YAL-778899", handoffState: "accepted", deliveryType: "home", codAmount: 0, revision: "r", createdAt: at(1), updatedAt: at(1), deliveredAt: at(5) });
  const product = (id: string, name: string, minute: number, more: Partial<typeof schema.products.$inferInsert> = {}) => ({ id, name, handle: id, price: 1000, status: "ACTIVE" as const, createdAt: at(minute), updatedAt: at(minute), ...more });
  await db.insert(schema.products).values([product("robe-ete", "Robe d'été", 1, { sku: "RB-1" }), product("robe-old", "Robe ancienne", 9, { status: "ARCHIVED" }), product("sac", "Sac", 2)]);
  await db.insert(schema.productVariants).values({ id: "v1", productId: "sac", name: "Noir", sku: "SAC-NOIR", variations: "{}", price: 1000, position: 0, createdAt: at(2), updatedAt: at(2) } as never);
  await db.insert(schema.productImages).values([{ id: "i2", productId: "sac", mediaKey: "products/b.webp", width: 10, height: 20, position: 1, createdAt: at(2), updatedAt: at(2) }, { id: "i1", productId: "sac", mediaKey: "products/a.webp", width: 800, height: 600, position: 0, createdAt: at(2), updatedAt: at(2) }] as never);
  await db.insert(schema.abandonedOrders).values({ id: "a1", sessionId: "s1", customerName: "Lina", phone: "0555123456", status: "abandoned", abandonedAt: at(1), createdAt: at(0), updatedAt: at(1) } as never);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("what it finds", () => {
  it("a person: their orders and themselves, newest first, with what a line shows", async () => {
    const answer = await find("karim");
    expect(ids(answer.orders)).toEqual(["0003", "0002", "0001"]);
    expect(answer.orders!.items[1]).toEqual({ id: "0002", orderNumber: "ORD-20261107-0002", customerName: "Karim Ziani", phone: "0555123456", stage: "unreachable", unansweredCalls: 2 });
    expect(answer.orders!.items[2].stage).toBe("delivered");
    expect(answer.customers).toEqual({ items: [{ id: "c2", name: "Karima", phone: "0661000000", wilayaId: 31, wilaya: "وهران" }, { id: "c1", name: "Karim Ziani", phone: "0555123456", wilayaId: 16, wilaya: "الجزائر" }], more: false });
    expect(answer.products).toEqual({ items: [], more: false });
  });

  it("an order by its number or its parcel's tracking number", async () => {
    expect(ids((await find("1107-0002")).orders)).toEqual(["0002"]);
    expect(ids((await find("yal-7788")).orders)).toEqual(["0001"]);
  });

  it("a phone however it is typed, the second one too, and an email", async () => {
    for (const typed of ["0555 12 34 56", "+213555123456", "0555-12"]) {
      const answer = await find(typed);
      expect(ids(answer.orders), typed).toEqual(["0002", "0001"]);
      expect(ids(answer.customers), typed).toEqual(["c1"]);
    }
    expect(ids((await find("0770998877")).customers)).toEqual(["c1"]);
    expect(ids((await find("karim@")).customers)).toEqual(["c1"]);
  });

  it("a product by its name, its SKU or a variant's, those on sale first, with its first picture", async () => {
    expect(ids((await find("robe")).products)).toEqual(["robe-ete", "robe-old"]);
    expect(ids((await find("rb-1")).products)).toEqual(["robe-ete"]);
    const [sac] = (await find("sac-noir")).products!.items;
    expect(sac).toMatchObject({ id: "sac", name: "Sac", sku: null, status: "ACTIVE", image: { width: 800, height: 600 } });
    expect(sac.image.url).toContain("products/a.webp");
    expect((await find("robe")).products!.items[0].image).toBeNull();
  });

  it("five of a kind at most, and says when others match", async () => {
    await d1.db.insert(schema.customers).values(Array.from({ length: 6 }, (_, n) => ({ id: `z${n}`, name: `Zohra ${n}`, phone: `066200000${n}`, wilaya: "الجزائر", createdAt: at(10) })));
    const six = await find("zohra");
    expect(ids(six.customers)).toEqual(["z5", "z4", "z3", "z2", "z1"]);
    expect(six.customers!.more).toBe(true);
    await d1.db.delete(schema.customers).where(eq(schema.customers.id, "z0"));
    expect((await find("zohra")).customers).toMatchObject({ items: { length: 5 }, more: false });
  });

  it("refuses what is too short to mean anything", async () => {
    for (const q of ["", "a", "  a  ", "x".repeat(101)]) expect((await as().get(`/api/search?q=${encodeURIComponent(q)}`)).status, q).toBe(400);
  });
});

describe("who finds what", () => {
  it("each kind needs the permission to read it", async () => {
    expect(Object.keys(await find("karim", ["orders:read"]))).toEqual(["orders"]);
    expect(Object.keys(await find("karim", ["customers:read"]))).toEqual(["customers"]);
    expect(Object.keys(await find("karim", ["products:read"]))).toEqual(["products"]);
    expect(await find("karim", ["reviews:read"])).toEqual({});
    const admin = apiAs(d1, { ...staff([]), role: "admin" } as never, { "/api/search": searchRoutes });
    expect(Object.keys((await admin.get("/api/search?q=karim")).body.data)).toEqual(["orders", "customers", "products"]);
    expect(Object.keys(await find("karim", ["*"]))).toEqual(["orders", "customers", "products"]);
  });

  it("a member who sees only their own orders finds only those", async () => {
    expect(ids((await find("karim", ["orders:read_assigned"])).orders)).toEqual(["0002"]);
    expect(ids((await find("karim", ["orders:read_assigned", "orders:read"])).orders)).toEqual(["0003", "0002", "0001"]);
  });
});

describe("the lists search the same way", () => {
  it("as the bar does, so its way to every match opens on the same ones", async () => {
    const typed = "+213 555 12 34 56";
    const bar = await quickSearch(d1.db, typed, { orders: {} }, media);
    expect((await getAllOrders(d1.db, { search: typed })).map((order) => order.id)).toEqual(ids(bar.orders));
    expect((await getAllOrders(d1.db, { search: "YAL-7788" })).map((order) => order.id)).toEqual(["0001"]);
    expect(await getAllOrders(d1.db, { search: "  " })).toHaveLength(3);
    expect((await listCheckouts(d1.db, { search: typed })).rows).toHaveLength(1);
    expect((await listCheckouts(d1.db, { search: "nobody" })).rows).toHaveLength(0);
    expect((await getAllDrivers(d1.db, { search: "0661-11 11 11" })).map((driver) => driver.id)).toEqual(["dr"]);
    expect((await getAllProducts(d1.db, media, { search: " SAC-NOIR " })).map((product) => product.id)).toEqual(["sac"]);
    expect(await getAllProducts(d1.db, media, { search: "  " })).toHaveLength(3);
  });
});
