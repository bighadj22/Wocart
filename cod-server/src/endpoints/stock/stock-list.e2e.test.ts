/**
 * The stock as a list and its counts, on a real D1: what is counted, with its
 * picture, searched, narrowed, ordered and paged; and quantities written only
 * over the ones their member was looking at.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { plansOf } from "@/test-utils/plans";
import { exportStock, listStock } from "../../../../cod-shared/queries/stock-list";
import { saveStockCounts } from "../../../../cod-shared/queries/stock-counts";
import { productStockRouter, stockRouter } from "./routes";

let d1: TestD1;
const at = (minute: number) => new Date(Date.UTC(2026, 10, 5, 10, minute)).toISOString();
const api = (user = ADMIN) => apiAs(d1, user, { "/api/stock": stockRouter, "/api/products": productStockRouter });
const listed = async (query = "") => (await api().get(`/api/stock${query}`)).body;
const keys = async (query = "") => (await listed(query)).data.map((row: any) => row.variantId ?? row.productId);
const exported = async (query = "") => (await api().get(`/api/stock/export${query}`)).body.data.map((row: any) => row.variantId ?? row.productId);
const count = (counts: Array<[productId: string, variantId: string | null, seen: number, inventory: number]>, user = ADMIN) =>
  api(user).post("/api/stock/counts", { counts: counts.map(([productId, variantId, seen, inventory]) => ({ productId, variantId, seen, inventory })) });

const product = (id: string, name: string, more: Partial<typeof schema.products.$inferInsert> = {}) =>
  d1.db.insert(schema.products).values({ id, name, handle: id, price: 100, inventory: 10, createdAt: at(0), updatedAt: at(0), ...more });
const variant = (id: string, productId: string, variations: Record<string, string>, more: Partial<typeof schema.productVariants.$inferInsert> = {}) =>
  d1.db.insert(schema.productVariants).values({ id, productId, variations: JSON.stringify(variations), sku: `SKU-${id}`, price: 200, inventory: 10, createdAt: at(0), updatedAt: at(0), ...more });
const image = (id: string, productId: string, position: number, mediaKey: string | null = `products/${id}.webp`) =>
  d1.db.insert(schema.productImages).values({ id, productId, position, mediaKey, width: 800, height: 600, createdAt: at(0), updatedAt: at(0) });
const stockOf = async (id: string) =>
  (await d1.db.select({ inventory: schema.productVariants.inventory, updatedAt: schema.productVariants.updatedAt }).from(schema.productVariants).where(eq(schema.productVariants.id, id)).get()) ??
  (await d1.db.select({ inventory: schema.products.inventory, updatedAt: schema.products.updatedAt }).from(schema.products).where(eq(schema.products.id, id)).get());
const movements = () => d1.db.select().from(schema.stockMovements);

beforeAll(async () => void (d1 = await createTestD1()), 120_000);
afterAll(async () => d1?.dispose());
beforeEach(async () => {
  for (const table of [schema.activityLogs, schema.stockMovements, schema.productImages, schema.productVariants, schema.products]) await d1.db.delete(table);
  await product("bag", "Sac", { sku: "BAG-1", inventory: 3, price: 1000, updatedAt: at(5) });
  await product("cap", "casquette", { inventory: 0, updatedAt: at(9) });
  await product("robe", "Robe", { hasVariants: true, inventory: 99 });
  await variant("robe-s", "robe", { Couleur: "Rouge", Taille: "S" }, { position: 1, inventory: 40 });
  await variant("robe-m", "robe", { Couleur: "Rouge", Taille: "M" }, { position: 2, inventory: 5 });
  await variant("robe-l", "robe", { Couleur: "Bleu", Taille: "L" }, { position: 3, inventory: 40 });
});

describe("the list", () => {
  it("holds each counted product or active variant, least first, with what the whole stock comes to", async () => {
    await product("ebook", "Ebook", { trackInventory: false });
    await variant("robe-x", "robe", { Couleur: "Vert", Taille: "X" }, { active: false });
    await variant("sac-old", "bag", { Couleur: "Noir" });
    const body = await listed();
    expect(body.data.map((row: any) => [row.productName, row.variantLabel, row.sku, row.inventory, row.price, row.isOutOfStock])).toEqual([
      ["casquette", null, null, 0, 100, true],
      ["Sac", null, "BAG-1", 3, 1000, false],
      ["Robe", "Rouge / M", "SKU-robe-m", 5, 200, false],
      ["Robe", "Rouge / S", "SKU-robe-s", 40, 200, false],
      ["Robe", "Bleu / L", "SKU-robe-l", 40, 200, false],
    ]);
    expect([body.count, body.total, body.summary]).toEqual([5, 5, { totalSkus: 5, outOfStockCount: 1, lowStockCount: 2, totalInventoryValue: 3000 + 85 * 200 }]);
  });

  it("shows a variant's own picture, else the product's first one, else none", async () => {
    await image("second", "robe", 2);
    await image("elsewhere", "robe", 0, null);
    await image("first", "robe", 1);
    await image("blue", "robe", 3);
    await d1.db.update(schema.productVariants).set({ imageId: "blue" }).where(eq(schema.productVariants.id, "robe-l"));
    await d1.db.update(schema.productVariants).set({ imageId: "elsewhere" }).where(eq(schema.productVariants.id, "robe-s"));
    const pictures = Object.fromEntries((await listed()).data.map((row: any) => [row.variantId ?? row.productId, row.image?.key ?? null]));
    expect(pictures).toEqual({ cap: null, bag: null, "robe-m": "products/first.webp", "robe-s": "products/first.webp", "robe-l": "products/blue.webp" });
    const [{ image: shown }] = (await listed("?search=bleu")).data;
    expect(shown).toMatchObject({ width: 800, height: 600, url: expect.stringContaining("products/blue.webp") });
  });

  it("is narrowed to what is low, or out, and says how many that leaves; the whole keeps its numbers", async () => {
    expect(await keys("?level=low")).toEqual(["bag", "robe-m"]);
    const out = await listed("?level=out");
    expect([out.data.length, out.total, out.summary.totalSkus]).toEqual([1, 1, 5]);
    await d1.db.update(schema.products).set({ inventory: -2 }).where(eq(schema.products.id, "bag"));
    expect(await keys("?level=out")).toEqual(["bag", "cap"]);
    expect(await keys("?level=low")).toEqual(["robe-m"]);
  });

  it("is searched by name, options as they are read, or SKU, inside the level", async () => {
    expect(await keys("?search=ROBE")).toEqual(["robe-m", "robe-s", "robe-l"]);
    expect(await keys(`?search=${encodeURIComponent("rouge / m")}`)).toEqual(["robe-m"]);
    expect(await keys("?search=bag-1")).toEqual(["bag"]);
    expect(await keys("?search=%20casq%20")).toEqual(["cap"]);
    expect(await keys("?search=robe&level=low")).toEqual(["robe-m"]);
    expect((await listed("?search=nothing")).total).toBe(0);
    expect((await listed(`?search=${encodeURIComponent("فستان صيفي طويل جدا للنساء بألوان مختلفة")}`)).total).toBe(0);
  });

  it("is ordered by name, whatever its capitals, or by when it changed, a product's variants in its own order", async () => {
    expect(await keys("?sort=name")).toEqual(["cap", "robe-s", "robe-m", "robe-l", "bag"]);
    expect(await keys("?sort=name&direction=desc")).toEqual(["bag", "robe-s", "robe-m", "robe-l", "cap"]);
    expect((await keys("?sort=updated&direction=desc")).slice(0, 2)).toEqual(["cap", "bag"]);
    expect(await keys("?direction=desc")).toEqual(["robe-s", "robe-l", "robe-m", "bag", "cap"]);
  });

  it("comes a page at a time, and whole, in the same order, for a file", async () => {
    expect([await keys("?limit=2"), await keys("?limit=2&offset=2"), await keys("?limit=2&offset=4")]).toEqual([["cap", "bag"], ["robe-m", "robe-s"], ["robe-l"]]);
    expect((await listed("?limit=2&offset=2")).total).toBe(5);
    expect(await exported("?sort=name")).toEqual(await keys("?sort=name"));
    expect(await exported("?level=low&search=robe")).toEqual(["robe-m"]);
    expect((await api().get("/api/stock/export")).body.data[0]).not.toHaveProperty("image");
  });

  it("is for who may read products", async () => {
    for (const path of ["/api/stock", "/api/stock/export"]) {
      expect((await api(staff(["orders:read"])).get(path)).status).toBe(403);
      expect((await api(staff(["products:read"])).get(path)).status).toBe(200);
    }
    expect((await api().get("/api/stock?level=high")).status).toBe(400);
    expect((await api().get("/api/stock?limit=101")).status).toBe(400);
  });

  it("answers for a store with nothing counted", async () => {
    await d1.db.delete(schema.products);
    expect(await listed()).toMatchObject({ data: [], total: 0, summary: { totalSkus: 0, outOfStockCount: 0, lowStockCount: 0, totalInventoryValue: 0 } });
  });
});

describe("a count", () => {
  it("writes each quantity over the one seen, with its movement and its trace", async () => {
    const { status, body } = await count([["bag", null, 3, 12], ["robe", "robe-s", 40, 38], ["robe", "robe-l", 40, 0]], staff(["products:manage"]));
    expect([status, body.data]).toEqual([200, { written: 3, moved: [] }]);
    expect([(await stockOf("bag"))!.inventory, (await stockOf("robe-s"))!.inventory, (await stockOf("robe-l"))!.inventory, (await stockOf("robe-m"))!.inventory]).toEqual([12, 38, 0, 5]);
    expect((await stockOf("robe"))!.inventory).toBe(99);
    const rows = await movements();
    expect(rows.map((row) => [row.productId, row.variantId, row.type, row.delta, row.qtyBefore, row.qtyAfter, row.reason]).sort()).toEqual([
      ["bag", null, "COUNT", 9, 3, 12, null],
      ["robe", "robe-l", "COUNT", -40, 40, 0, null],
      ["robe", "robe-s", "COUNT", -2, 40, 38, null],
    ]);
    const user = staff(["products:manage"]);
    expect(new Set(rows.map((row) => `${row.createdBy} ${row.createdByName}`))).toEqual(new Set([`${user.id} ${user.name}`]));
    expect((await stockOf("bag"))!.updatedAt).toBe(rows[0]!.createdAt);
    expect((await stockOf("robe-s"))!.updatedAt).toBe(rows[0]!.createdAt);
    expect((await stockOf("robe-m"))!.updatedAt).toBe(at(0));
    const logs = await d1.db.select().from(schema.activityLogs);
    expect(logs.map((log) => [log.action, log.entityType, log.entityId, log.entityLabel, JSON.parse(log.metadata!)])).toEqual(
      expect.arrayContaining([
        ["stock.adjusted", "stock", "bag", "Sac", { variantId: null, variant: null, stockType: "COUNT", delta: 9 }],
        ["stock.adjusted", "stock", "robe", "Robe", { variantId: "robe-s", variant: "Rouge / S", stockType: "COUNT", delta: -2 }],
      ]),
    );
    expect(logs).toHaveLength(3);
  });

  it("leaves alone what moved meanwhile, and gives back what it holds now", async () => {
    await api().post("/api/products/bag/stock/adjust", { type: "OFFLINE_SALE", delta: -1, reason: "x" });
    const { body } = await count([["bag", null, 3, 12], ["cap", null, 0, 7]]);
    expect(body.data).toEqual({ written: 1, moved: [{ productId: "bag", variantId: null, inventory: 2 }] });
    expect([(await stockOf("bag"))!.inventory, (await stockOf("cap"))!.inventory]).toEqual([2, 7]);
    expect((await movements()).filter((row) => row.type === "COUNT")).toHaveLength(1);
    expect((await count([["bag", null, 2, 12]])).body.data).toEqual({ written: 1, moved: [] });
  });

  it("says nothing moved when the stock is already what was counted", async () => {
    expect((await count([["bag", null, 3, 3], ["cap", null, 5, 0]])).body.data).toEqual({ written: 0, moved: [] });
    expect([(await movements()).length, (await d1.db.select().from(schema.activityLogs)).length, (await stockOf("bag"))!.updatedAt]).toEqual([0, 0, at(5)]);
  });

  it("tells what is gone, or not counted: removed, another product's variant, a product of variants, one no longer tracked", async () => {
    await product("ebook", "Ebook", { trackInventory: false, inventory: 1 });
    const { body } = await count([["gone", null, 1, 2], ["bag", "robe-s", 40, 2], ["robe", null, 99, 2], ["ebook", null, 1, 2]]);
    expect(body.data.written).toBe(0);
    expect(body.data.moved.map((row: any) => [row.productId, row.variantId, row.inventory]).sort()).toEqual([["bag", "robe-s", null], ["ebook", null, null], ["gone", null, null], ["robe", null, null]]);
    expect([(await stockOf("robe-s"))!.inventory, (await stockOf("robe"))!.inventory, (await stockOf("ebook"))!.inventory]).toEqual([40, 99, 1]);
  });

  it("of two members at once keeps the first, and tells the second", async () => {
    const [one, two] = await Promise.all([count([["bag", null, 3, 12]]), count([["bag", null, 3, 20]])]);
    const answers = [one.body.data, two.body.data];
    expect(answers.map((answer) => answer.written).sort()).toEqual([0, 1]);
    const inventory = (await stockOf("bag"))!.inventory;
    expect(answers.find((answer) => answer.written === 0)!.moved).toEqual([{ productId: "bag", variantId: null, inventory }]);
    expect(await movements()).toHaveLength(1);
  });

  it("takes a hundred at once, each with its trace", async () => {
    const many = Array.from({ length: 100 }, (_, n) => `many-${n}`);
    for (const id of many) await product(id, `Produit ${id}`);
    const { body } = await count(many.map((id, n) => [id, null, 10, n]));
    expect(body.data).toEqual({ written: 99, moved: [] });
    expect((await stockOf("many-73"))!.inventory).toBe(73);
    expect(await d1.db.select().from(schema.activityLogs)).toHaveLength(99);
  });

  it("is refused below nothing, not whole, twice for one, empty, or by who may only read", async () => {
    for (const [seen, inventory] of [[3, -1], [3, 1.5], [3, 1_000_000]]) expect((await count([["bag", null, seen!, inventory!]])).status).toBe(400);
    expect((await count([["bag", null, 3, 4], ["bag", null, 3, 5]])).status).toBe(400);
    expect((await count([])).status).toBe(400);
    expect((await count(Array.from({ length: 101 }, (_, n) => [`p${n}`, null, 1, 2]))).status).toBe(400);
    expect((await count([["bag", null, 3, 4]], staff(["products:read"]))).status).toBe(403);
    expect((await stockOf("bag"))!.inventory).toBe(3);
  });

  it("is in the product's history like any other movement", async () => {
    await count([["robe", "robe-m", 5, 8]]);
    const { body } = await api().get("/api/products/robe/stock/history?variantId=robe-m");
    expect(body.data.movements).toMatchObject([{ type: "COUNT", delta: 3, qtyBefore: 5, qtyAfter: 8 }]);
  });

  it("names its variant in the store's activity, as one adjustment does", async () => {
    expect((await api().post("/api/products/robe/variants/robe-m/stock/adjust", { type: "ADJUSTMENT_ADD", delta: 4, reason: "Found" })).status).toBe(200);
    expect((await api().post("/api/products/bag/stock/adjust", { type: "ADJUSTMENT_ADD", delta: 1, reason: "Found" })).status).toBe(200);
    const logs = await d1.db.select().from(schema.activityLogs);
    expect(Object.fromEntries(logs.map((log) => [log.entityId, JSON.parse(log.metadata!).variant ?? null]))).toEqual({ robe: "Rouge / M", bag: null });
  });
});

it("a page reads the catalog once and its pictures by an index; a count reads its own products only", async () => {
  const delivery = { host: "r2", publicUrl: "https://media.test" } as never;
  const list = (await plansOf(d1, (db) => listStock(db, delivery, { limit: 25, offset: 0 }))).join("\n");
  expect(list).not.toMatch(/SCAN (i|product_images)\b/);
  const file = (await plansOf(d1, (db) => exportStock(db, {}))).join("\n");
  expect(file).toContain("SCAN product");
  const saving = (await plansOf(d1, (db) => saveStockCounts(db, [{ productId: "bag", variantId: null, seen: 3, counted: 4 }], { id: "a", name: "A" }))).join("\n");
  expect(saving).not.toMatch(/SCAN (products|product_variants|stock_movements)/);
});
