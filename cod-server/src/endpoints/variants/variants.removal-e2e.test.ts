/**
 * Removing a variant — real D1, through the real merchant and store routers.
 *
 * A merchant reported a variant they removed (a value added by mistake) that
 * still showed on the product page and still took orders. Each case below
 * is a way that could happen, proven on the database and on what the
 * storefront serves and accepts:
 *
 * - the product editor saves the options and the whole list of variants in
 *   one write (`PUT /products/{id}/variants`): what it leaves out is gone, a
 *   refused save writes nothing, options included, and a SKU freed by a
 *   removal can be reused at once;
 * - a variant left over from options changed some other way is neither shown
 *   nor sold, and a product sold by variant is never sold without one;
 * - an offer locked to a removed variant is paused, never widened, and goes
 *   live again only once the merchant chooses its variant again.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Miniflare } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { storeAuthMiddleware } from "@/middleware/storeAuth";
import storeRouter from "../store/routes";
import productsRouter from "../products/routes";
import offersRouter from "../offers/routes";
import * as schema from "@/db/schema";
import type { AppDb } from "@/db";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import { syncProductVariants } from "../../../../cod-shared/queries/variants";
import { optionKey } from "../../../../cod-shared/i18n/translations";
import { signIn } from "@/test-utils/sign-in";

let db: AppDb;
let rawD1: D1Database;
let app: OpenAPIHono<AppContext>;
const STORE_KEY = "store-key-variant-removal";
const registry: Miniflare[] = [];

beforeAll(async () => {
  const mf = new Miniflare({
    script: "export default { fetch() { return new Response('ok'); } }",
    modules: true,
    d1Databases: { DB: "variant-removal-db" },
  });
  registry.push(mf);
  rawD1 = await mf.getD1Database("DB");
  const dir = resolve(__dirname, "../../db/migrations");
  const prepared: D1PreparedStatement[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const statements = readFileSync(`${dir}/${file}`, "utf8")
      .split("--> statement-breakpoint")
      .flatMap((s) => s.split(/;\s*\n/))
      .map((s) => s.replace(/;+\s*$/, "").trim())
      .filter((s) => s.replace(/--[^\n]*/g, "").trim().length > 0);
    for (const statement of statements) prepared.push(rawD1.prepare(statement));
  }
  for (let i = 0; i < prepared.length; i += 50) await rawD1.batch(prepared.slice(i, i + 50));
  db = drizzle(rawD1 as unknown as D1Database, { schema }) as unknown as AppDb;

  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: rawD1 as any, ...TEST_MEDIA_VARS } as any;
    if (c.req.path.startsWith("/products") || c.req.path.startsWith("/offers")) {
      signIn(c, { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", status: "active", apiKey: null, createdAt: NOW(), updatedAt: NOW() } as any);
    }
    await next();
  });
  app.use("/store/*", storeAuthMiddleware);
  app.onError(errorHandler);
  app.route("/store", storeRouter);
  app.route("/products", productsRouter);
  app.route("/offers", offersRouter);

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(STORE_KEY));
  const keyHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.insert(schema.stores).values({ id: "store-1", name: "Store", lang: "ar", currency: "DZD", currencySymbol: "دج", createdAt: NOW(), updatedAt: NOW() });
  await db.insert(schema.storeApiKeys).values({ id: "sak-1", storeId: "store-1", keyHash, name: "test", createdAt: NOW() });
}, 120_000);

afterAll(async () => {
  for (const mf of registry) await mf.dispose();
});

const NOW = () => new Date().toISOString();
let seq = 0;

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const pending: Promise<unknown>[] = [];
  const executionCtx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException: () => {}, props: {} };
  const res = await app.request(
    path,
    {
      method,
      headers: { "X-Store-API-Key": STORE_KEY, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    undefined,
    executionCtx as any,
  );
  await Promise.allSettled(pending);
  return { status: res.status, body: await res.json().catch(() => null) };
}

type Options = { name: string; values: string[] }[];
const optionsJson = (options: Options) => options.map((option) => ({ name: option.name, values: option.values.map((value) => ({ value })) }));

/** A product sold by variant, with the options given and no variant yet. */
async function product(options: Options, extra: Partial<typeof schema.products.$inferInsert> = {}) {
  const n = ++seq;
  const id = `prod-${n}`;
  await db.insert(schema.products).values({
    id, name: `Shirt ${n}`, handle: `shirt-${n}`, price: 2000, hasVariants: true,
    variantOptions: JSON.stringify(optionsJson(options)), inventory: 0, trackInventory: true,
    lowStockThreshold: 2, status: "ACTIVE", visibility: true, showInStore: true, createdAt: NOW(), updatedAt: NOW(),
    ...extra,
  });
  return { id, handle: `shirt-${n}` };
}

/** What the product editor sends for one row. */
const row = (variations: Record<string, string>, sku: string, extra: Record<string, unknown> = {}) => ({
  variations, sku, price: 2500, inventory: 10, lowStockThreshold: 2, active: true, ...extra,
});

/** The product editor's save: the product's options, then its whole list of variants. */
async function save(productId: string, options: Options | null, rows: unknown[]) {
  const patched = await call("PATCH", `/products/${productId}`, options === null
    ? { hasVariants: false, variantOptions: null, sku: `SIMPLE-${productId}` }
    : { hasVariants: true, variantOptions: optionsJson(options) });
  expect(patched.status).toBe(200);
  return call("PUT", `/products/${productId}/variants`, { variants: rows });
}

const variantsOf = (productId: string) =>
  db.select().from(schema.productVariants).where(eq(schema.productVariants.productId, productId)).orderBy(schema.productVariants.position).all();

const labels = (rows: { variations: string | Record<string, string> }[]) =>
  rows.map((r) => Object.values(typeof r.variations === "string" ? JSON.parse(r.variations) : r.variations).join(" / "));

let phone = 0;
function order(productId: string, variantId: string | null, variantLabel = "") {
  phone += 1;
  return call("POST", "/store/orders", {
    customerName: "Buyer", phone: `0555${String(100000 + phone).slice(-6)}`, wilayaId: 16, communeId: "c-16-001",
    address: "x", deliveryType: "home", productId, productName: "Shirt", quantity: 1, pricePerUnit: 1,
    ...(variantId ? { variantId } : {}), ...(variantLabel ? { variantLabel } : {}),
  });
}

const ordersOf = async (productId: string) =>
  (await db.select().from(schema.orderProducts).where(eq(schema.orderProducts.productId, productId)).all()).length;

describe("the merchant's report: a variant added by mistake, then removed", () => {
  it("is gone from the database, the product page and checkout", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue", "Grreen"] }];
    const { id, handle } = await product(colors);
    const first = await save(id, colors, [row({ Color: "Red" }, "T-RED"), row({ Color: "Blue" }, "T-BLUE"), row({ Color: "Grreen" }, "T-GRREEN")]);
    expect(first.status).toBe(200);
    const typo = first.body.data.find((v: any) => v.variations.Color === "Grreen").id;
    const kept = first.body.data.filter((v: any) => v.variations.Color !== "Grreen");

    const fixed = [{ name: "Color", values: ["Red", "Blue"] }];
    const second = await save(id, fixed, kept.map((v: any) => row(v.variations, v.sku, { id: v.id })));
    expect(second.status).toBe(200);
    expect(second.body.removed).toEqual([typo]);

    expect(labels(await variantsOf(id))).toEqual(["Red", "Blue"]);
    const page = await call("GET", `/store/products/${handle}`);
    expect(labels(page.body.data.variants)).toEqual(["Red", "Blue"]);

    const refused = await order(id, typo, "Grreen");
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("VARIANT_NOT_FOUND");
    expect(await ordersOf(id)).toBe(0);

    const red = kept.find((v: any) => v.variations.Color === "Red").id;
    expect((await order(id, red)).status).toBe(201);
  });

  it("a fixed value takes the removed variant's SKU in the same save", async () => {
    const before = [{ name: "Color", values: ["Rd"] }];
    const { id } = await product(before);
    expect((await save(id, before, [row({ Color: "Rd" }, "TEE-RED")])).status).toBe(200);

    const after = [{ name: "Color", values: ["Red"] }];
    const res = await save(id, after, [row({ Color: "Red" }, "TEE-RED")]);
    expect(res.status).toBe(200);
    const rows = await variantsOf(id);
    expect(rows.map((r) => [JSON.parse(r.variations).Color, r.sku])).toEqual([["Red", "TEE-RED"]]);
  });

  it("SKUs renumbered after a removal, or swapped between two variants, save", async () => {
    const sizes = [{ name: "Size", values: ["S", "M", "L"] }];
    const { id } = await product(sizes);
    const made = (await save(id, sizes, [row({ Size: "S" }, "A-001"), row({ Size: "M" }, "A-002"), row({ Size: "L" }, "A-003")])).body.data;
    const [s, , l] = made;

    const two = [{ name: "Size", values: ["S", "L"] }];
    const renumbered = await save(id, two, [row({ Size: "S" }, "A-001", { id: s.id }), row({ Size: "L" }, "A-002", { id: l.id })]);
    expect(renumbered.status).toBe(200);
    const swapped = await save(id, two, [row({ Size: "S" }, "A-002", { id: s.id }), row({ Size: "L" }, "A-001", { id: l.id })]);
    expect(swapped.status).toBe(200);
    expect((await variantsOf(id)).map((r) => [JSON.parse(r.variations).Size, r.sku])).toEqual([["S", "A-002"], ["L", "A-001"]]);
  });
});

describe("the options and the variants in one write", () => {
  const productRow = (productId: string) => db.select().from(schema.products).where(eq(schema.products.id, productId)).get();
  const optionsOf = async (productId: string) => JSON.parse((await productRow(productId))!.variantOptions ?? "null");
  const put = (productId: string, options: Options, rows: unknown[]) =>
    call("PUT", `/products/${productId}/variants`, { options: optionsJson(options), variants: rows });

  it("a save that sends the options writes them with the variants", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await put(id, colors, [row({ Color: "Red" }, "OW-R"), row({ Color: "Blue" }, "OW-B")])).body.data;

    const res = await put(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "OW-R", { id: red.id })]);
    expect(res.status).toBe(200);
    expect(res.body.removed).toEqual([blue.id]);
    expect(await optionsOf(id)).toEqual(optionsJson([{ name: "Color", values: ["Red"] }]));
    expect(labels(await variantsOf(id))).toEqual(["Red"]);
  });

  it("a refused list leaves the options as they were", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await put(id, colors, [row({ Color: "Red" }, "RL-R"), row({ Color: "Blue" }, "RL-B")])).body.data;
    const other = await product(colors);
    await put(other.id, colors, [row({ Color: "Red" }, "RL-TAKEN")]);
    const before = await variantsOf(id);

    const res = await put(id, [{ name: "Color", values: ["Red", "Green"] }], [
      row({ Color: "Red" }, "RL-R", { id: red.id }),
      row({ Color: "Green" }, "RL-TAKEN"),
    ]);
    expect(res.status).toBe(409);
    expect(await optionsOf(id)).toEqual(optionsJson(colors));
    expect(await variantsOf(id)).toEqual(before);
    expect(before.map((v) => v.id)).toEqual([red.id, blue.id]);
  });

  it("a list that does not fit the options it sends writes neither", async () => {
    const colors = [{ name: "Color", values: ["Red"] }];
    const { id } = await product(colors);
    await put(id, colors, [row({ Color: "Red" }, "NF-R")]);

    const res = await put(id, [{ name: "Size", values: ["S"] }], [row({ Color: "Red" }, "NF-R")]);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
    expect(await optionsOf(id)).toEqual(optionsJson(colors));
  });

  it("no options and no variants make it a product sold by its own SKU", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors, { sku: "SIMPLE-OFF" });
    await put(id, colors, [row({ Color: "Red" }, "OFF2-R"), row({ Color: "Blue" }, "OFF2-B")]);

    const res = await put(id, [], []);
    expect(res.status).toBe(200);
    expect(res.body.removed).toHaveLength(2);
    expect(await productRow(id)).toMatchObject({ hasVariants: false, variantOptions: null, sku: "SIMPLE-OFF" });
    expect(await variantsOf(id)).toEqual([]);
  });

  it("is refused without its own SKU, and nothing changes", async () => {
    const colors = [{ name: "Color", values: ["Red"] }];
    const { id } = await product(colors);
    await put(id, colors, [row({ Color: "Red" }, "NOSKU-R")]);

    const res = await put(id, [], []);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
    expect(res.body.context?.fields?.[0]?.path).toBe("sku");
    expect(await productRow(id)).toMatchObject({ hasVariants: true });
    expect(labels(await variantsOf(id))).toEqual(["Red"]);
  });

  it("gives a product sold by its own SKU options and variants", async () => {
    const { id, handle } = await product([], { hasVariants: false, variantOptions: null, sku: "SIMPLE-ON" });
    const sizes = [{ name: "Size", values: ["S", "M"] }];

    const res = await put(id, sizes, [row({ Size: "S" }, "ON-S"), row({ Size: "M" }, "ON-M")]);
    expect(res.status).toBe(200);
    expect(await productRow(id)).toMatchObject({ hasVariants: true });
    expect(await optionsOf(id)).toEqual(optionsJson(sizes));
    expect(labels((await call("GET", `/store/products/${handle}`)).body.data.variants)).toEqual(["S", "M"]);
  });

  it("drops the translations of the values it removes, and keeps the others", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red] = (await put(id, colors, [row({ Color: "Red" }, "TR-R"), row({ Color: "Blue" }, "TR-B")])).body.data;
    for (const [key, value] of [[optionKey("Color", "Red"), "Rouge"], [optionKey("Color", "Blue"), "Bleu"]]) {
      await db.insert(schema.translations).values({ resourceType: "product", resourceId: id, locale: "fr", key, value, sourceDigest: "d", updatedAt: NOW() });
    }

    await put(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "TR-R", { id: red.id })]);
    const kept = await db.select().from(schema.translations).where(eq(schema.translations.resourceId, id)).all();
    expect(kept.map((t) => t.value)).toEqual(["Rouge"]);
  });

  it("a save without options keeps the stored ones", async () => {
    const colors = [{ name: "Color", values: ["Red"] }];
    const { id } = await product(colors);
    const res = await call("PUT", `/products/${id}/variants`, { variants: [row({ Color: "Red" }, "KEEP-R")] });
    expect(res.status).toBe(200);
    expect(await optionsOf(id)).toEqual(optionsJson(colors));
  });
});

describe("changing the options", () => {
  it("renaming an option keeps every variant, its id and its stock", async () => {
    const colour = [{ name: "Colour", values: ["Red", "Blue"] }];
    const { id } = await product(colour);
    const made = (await save(id, colour, [row({ Colour: "Red" }, "R-1", { inventory: 7 }), row({ Colour: "Blue" }, "B-1", { inventory: 3 })])).body.data;

    const color = [{ name: "Color", values: ["Red", "Blue"] }];
    const res = await save(id, color, made.map((v: any) => row({ Color: v.variations.Colour }, v.sku, { id: v.id, inventory: v.inventory })));
    expect(res.status).toBe(200);
    expect(res.body.removed).toEqual([]);
    const rows = await variantsOf(id);
    expect(rows.map((r) => [r.id, JSON.parse(r.variations), r.inventory])).toEqual([
      [made[0].id, { Color: "Red" }, 7],
      [made[1].id, { Color: "Blue" }, 3],
    ]);
  });

  it("adding an option replaces the variants of the old combinations", async () => {
    const one = [{ name: "Color", values: ["Red"] }];
    const { id, handle } = await product(one);
    const old = (await save(id, one, [row({ Color: "Red" }, "OLD-RED")])).body.data[0];

    const two = [{ name: "Color", values: ["Red"] }, { name: "Size", values: ["S", "M"] }];
    const res = await save(id, two, [row({ Color: "Red", Size: "S" }, "RED-S"), row({ Color: "Red", Size: "M" }, "RED-M")]);
    expect(res.status).toBe(200);
    expect(res.body.removed).toEqual([old.id]);
    expect(labels(await variantsOf(id))).toEqual(["Red / S", "Red / M"]);
    expect(labels((await call("GET", `/store/products/${handle}`)).body.data.variants)).toEqual(["Red / S", "Red / M"]);
  });

  it("turning options off removes every variant", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    await save(id, colors, [row({ Color: "Red" }, "OFF-R"), row({ Color: "Blue" }, "OFF-B")]);
    const res = await save(id, null, []);
    expect(res.status).toBe(200);
    expect(res.body.removed).toHaveLength(2);
    expect(await variantsOf(id)).toEqual([]);
  });

  it("a save keeps what it does not send: compare-at price, barcode, weight, stock", async () => {
    const sizes = [{ name: "Size", values: ["S"] }];
    const { id } = await product(sizes);
    const [s] = (await save(id, sizes, [row({ Size: "S" }, "K-S", { inventory: 8, compareAtPrice: 3000, barcode: "6130000000001", weightKg: 0.4 })])).body.data;

    const res = await call("PUT", `/products/${id}/variants`, { variants: [{ id: s.id, variations: { Size: "S" }, sku: "K-S", price: 2400 }] });
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ price: 2400, compareAtPrice: 3000, barcode: "6130000000001", weightKg: 0.4, inventory: 8, active: true });
  });

  it("the list's order is the variants' order", async () => {
    const sizes = [{ name: "Size", values: ["S", "M", "L"] }];
    const { id } = await product(sizes);
    await save(id, sizes, [row({ Size: "L" }, "P-L"), row({ Size: "S" }, "P-S"), row({ Size: "M" }, "P-M")]);
    expect((await variantsOf(id)).map((r) => [JSON.parse(r.variations).Size, r.position])).toEqual([["L", 1], ["S", 2], ["M", 3]]);
  });
});

describe("a refused save writes nothing", () => {
  const colors = [{ name: "Color", values: ["Red", "Blue"] }];

  async function seeded() {
    const p = await product(colors);
    const made = (await save(p.id, colors, [row({ Color: "Red" }, `${p.id}-R`), row({ Color: "Blue" }, `${p.id}-B`)])).body.data;
    return { ...p, made, before: await variantsOf(p.id) };
  }

  it.each([
    ["a SKU twice", (ids: string[], pid: string) => [row({ Color: "Red" }, "SAME", { id: ids[0] }), row({ Color: "Blue" }, "SAME", { id: ids[1] })], 409, "DUPLICATE_SKU"],
    ["a combination twice", (ids: string[], pid: string) => [row({ Color: "Red" }, `${pid}-X`, { id: ids[0] }), row({ Color: "Red" }, `${pid}-Y`)], 400, "DUPLICATE_ENTITY"],
    ["a value the options do not have", (ids: string[], pid: string) => [row({ Color: "Red" }, `${pid}-R`, { id: ids[0] }), row({ Color: "Pink" }, `${pid}-P`)], 400, "VALIDATION_FAILED"],
    ["an option missing", (ids: string[], pid: string) => [row({}, `${pid}-R`, { id: ids[0] })], 400, "VALIDATION_FAILED"],
  ] as const)("%s", async (_name, rows, status, code) => {
    const { id, made, before } = await seeded();
    const res = await call("PUT", `/products/${id}/variants`, { variants: rows(made.map((v: any) => v.id), id) });
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(await variantsOf(id)).toEqual(before);
  });

  it("another product's variant, or its SKU", async () => {
    const mine = await seeded();
    const theirs = await seeded();
    const before = await variantsOf(theirs.id);

    const stolen = await call("PUT", `/products/${mine.id}/variants`, { variants: [row({ Color: "Red" }, "NEW-SKU", { id: theirs.made[0].id })] });
    expect(stolen.status).toBe(404);
    expect(stolen.body.code).toBe("VARIANT_NOT_FOUND");

    const taken = await call("PUT", `/products/${mine.id}/variants`, { variants: [row({ Color: "Red" }, theirs.made[0].sku, { id: mine.made[0].id })] });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe("DUPLICATE_SKU");

    expect(await variantsOf(mine.id)).toEqual(mine.before);
    expect(await variantsOf(theirs.id)).toEqual(before);
  });

  it("a variant edited or removed through another product's address", async () => {
    const mine = await seeded();
    const theirs = await seeded();
    expect((await call("PATCH", `/products/${mine.id}/variants/${theirs.made[0].id}`, { price: 1 })).status).toBe(404);
    expect((await call("DELETE", `/products/${mine.id}/variants/${theirs.made[0].id}`)).status).toBe(404);
    expect(await variantsOf(theirs.id)).toEqual(theirs.before);
  });
});

describe("the storefront sells only a variant the options offer", () => {
  it("a variant left over from options changed without saving the variants is neither shown nor sold", async () => {
    const colors = [{ name: "Color", values: ["Red", "Grreen"] }];
    const { id, handle } = await product(colors);
    const made = (await save(id, colors, [row({ Color: "Red" }, "LO-R"), row({ Color: "Grreen" }, "LO-G")])).body.data;
    const typo = made.find((v: any) => v.variations.Color === "Grreen").id;

    await call("PATCH", `/products/${id}`, { variantOptions: optionsJson([{ name: "Color", values: ["Red"] }]) });

    expect(labels((await call("GET", `/store/products/${handle}`)).body.data.variants)).toEqual(["Red"]);
    const listed = (await call("GET", "/store/products?limit=100")).body.data.find((p: any) => p.id === id);
    expect(listed.inventory).toBe(10);
    const refused = await order(id, typo);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("VARIANT_NOT_FOUND");
    expect(await ordersOf(id)).toBe(0);
  });

  it("a product sold by variant is not sold without one, tracked or not", async () => {
    for (const trackInventory of [true, false]) {
      const colors = [{ name: "Color", values: ["Red"] }];
      const { id } = await product(colors, { trackInventory, inventory: 50 });
      await save(id, colors, [row({ Color: "Red" }, `NV-${id}`)]);
      const refused = await order(id, null, "Grreen");
      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe("VARIANT_REQUIRED");
      expect(await ordersOf(id)).toBe(0);
    }
  });

  it("a variant row of a product no longer sold by variant is neither shown nor sold", async () => {
    const colors = [{ name: "Color", values: ["Red"] }];
    const { id, handle } = await product(colors, { inventory: 5 });
    const red = (await save(id, colors, [row({ Color: "Red" }, "SV-R")])).body.data[0].id;
    await call("PATCH", `/products/${id}`, { hasVariants: false, variantOptions: null, sku: "SV-SIMPLE" });

    expect((await call("GET", `/store/products/${handle}`)).body.data.variants).toEqual([]);
    const refused = await order(id, red);
    expect(refused.status).toBe(422);
    expect(await ordersOf(id)).toBe(0);
    expect((await order(id, null)).status).toBe(201);
  });

  it("a product whose variants were added through the API, with no options declared, still sells them", async () => {
    const { id, handle } = await product([]);
    await db.update(schema.products).set({ variantOptions: null }).where(eq(schema.products.id, id));
    const made = await call("POST", `/products/${id}/variants`, { variations: { Color: "Red" }, price: 2500, sku: `API-${id}`, inventory: 5 });
    expect(made.status).toBe(201);

    expect(labels((await call("GET", `/store/products/${handle}`)).body.data.variants)).toEqual(["Red"]);
    expect((await order(id, made.body.data.id)).status).toBe(201);
  });

  it("a variant typed with spaces in older saves still sells", async () => {
    const { id } = await product([{ name: "Color", values: ["Red"] }]);
    const vid = `spaced-${id}`;
    await db.insert(schema.productVariants).values({
      id: vid, productId: id, variations: JSON.stringify({ "Color ": " Red " }), price: 2500, sku: `SP-${id}`, inventory: 5,
      lowStockThreshold: 2, isDefault: false, active: true, position: 1, createdAt: NOW(), updatedAt: NOW(),
    });
    expect((await order(id, vid)).status).toBe(201);
  });
});

describe("an offer locked to a removed variant", () => {
  async function offerOn(productId: string, extra: Partial<typeof schema.offers.$inferInsert>) {
    const offerId = `offer-${++seq}`;
    await db.insert(schema.offers).values({
      id: offerId, name: "Gift", triggerProductId: productId, triggerQuantity: 1, rewardProductId: productId,
      rewardQuantity: 1, discountType: "free", status: "active", createdAt: NOW(), updatedAt: NOW(), ...extra,
    });
    return offerId;
  }
  const offer = (offerId: string) => db.select().from(schema.offers).where(eq(schema.offers.id, offerId)).get();

  it("is paused by the save that removes it, not widened to every variant", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id, handle } = await product(colors);
    const made = (await save(id, colors, [row({ Color: "Red" }, "OF-R"), row({ Color: "Blue" }, "OF-B")])).body.data;
    const [red, blue] = made;
    const onBlue = await offerOn(id, { triggerVariantId: blue.id });
    const giftsBlue = await offerOn(id, { rewardVariantId: blue.id });

    const res = await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "OF-R", { id: red.id })]);
    expect(res.status).toBe(200);
    expect(res.body.pausedOfferIds.sort()).toEqual([onBlue, giftsBlue].sort());
    expect(await offer(onBlue)).toMatchObject({ status: "inactive", triggerVariantId: null });
    expect(await offer(giftsBlue)).toMatchObject({ status: "inactive", rewardVariantId: null });
    expect((await call("GET", `/store/products/${handle}`)).body.data.offers).toEqual([]);
  });

  it("is paused when the variant is deleted on its own", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [, blue] = (await save(id, colors, [row({ Color: "Red" }, "OD-R"), row({ Color: "Blue" }, "OD-B")])).body.data;
    const onBlue = await offerOn(id, { triggerVariantId: blue.id });
    const anyVariant = await offerOn(id, {});

    expect((await call("DELETE", `/products/${id}/variants/${blue.id}`)).status).toBe(200);
    expect(await offer(onBlue)).toMatchObject({ status: "inactive" });
    expect(await offer(anyVariant)).toMatchObject({ status: "active" });
  });

  it("stays paused until the merchant chooses its variant again", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id, handle } = await product(colors);
    const [red, blue] = (await save(id, colors, [row({ Color: "Red" }, "RE-R"), row({ Color: "Blue" }, "RE-B")])).body.data;
    const onBlue = await offerOn(id, { triggerVariantId: blue.id });
    await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "RE-R", { id: red.id })]);

    const shown = await call("GET", `/offers/${onBlue}`);
    expect(shown.body.data).toMatchObject({ status: "inactive", pausedReason: "variant_removed", triggerVariant: null });

    const switchedOn = await call("PATCH", `/offers/${onBlue}`, { status: "active" });
    expect(switchedOn.status).toBe(409);
    expect(switchedOn.body.code).toBe("OFFER_VARIANT_REMOVED");
    const renamedOn = await call("PATCH", `/offers/${onBlue}`, { name: "Gift again", status: "active" });
    expect(renamedOn.status).toBe(409);
    expect(await offer(onBlue)).toMatchObject({ status: "inactive", pausedReason: "variant_removed", name: "Gift" });
    expect((await call("GET", `/store/products/${handle}`)).body.data.offers).toEqual([]);

    const chosen = await call("PATCH", `/offers/${onBlue}`, { status: "active", triggerVariantId: red.id, rewardVariantId: null });
    expect(chosen.status).toBe(200);
    expect(chosen.body.data).toMatchObject({ status: "active", pausedReason: null, triggerVariant: { id: red.id } });
    expect(await offer(onBlue)).toMatchObject({ status: "active", pausedReason: null, triggerVariantId: red.id });
  });

  it("goes live for every variant only when the merchant says so", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await save(id, colors, [row({ Color: "Red" }, "AV-R"), row({ Color: "Blue" }, "AV-B")])).body.data;
    const giftsBlue = await offerOn(id, { rewardVariantId: blue.id });
    await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "AV-R", { id: red.id })]);

    const triggerOnly = await call("PATCH", `/offers/${giftsBlue}`, { status: "active", triggerVariantId: null });
    expect(triggerOnly.status).toBe(409);
    expect(triggerOnly.body.code).toBe("OFFER_VARIANT_REMOVED");

    const anyVariant = await call("PATCH", `/offers/${giftsBlue}`, { status: "active", triggerVariantId: null, rewardVariantId: null });
    expect(anyVariant.status).toBe(200);
    expect(await offer(giftsBlue)).toMatchObject({ status: "active", pausedReason: null, triggerVariantId: null, rewardVariantId: null });
  });

  it("a free-delivery offer has no reward to choose: its trigger is enough", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await save(id, colors, [row({ Color: "Red" }, "FD-R"), row({ Color: "Blue" }, "FD-B")])).body.data;
    const delivery = await offerOn(id, { discountType: "free_shipping", rewardProductId: null, rewardQuantity: 0, triggerVariantId: blue.id });
    await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "FD-R", { id: red.id })]);

    const res = await call("PATCH", `/offers/${delivery}`, { status: "active", triggerVariantId: red.id });
    expect(res.status).toBe(200);
    expect(await offer(delivery)).toMatchObject({ status: "active", pausedReason: null, triggerVariantId: red.id });
  });

  it("an edit that leaves it off keeps it marked, and a choice made while off clears the mark", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await save(id, colors, [row({ Color: "Red" }, "OF2-R"), row({ Color: "Blue" }, "OF2-B")])).body.data;
    const onBlue = await offerOn(id, { triggerVariantId: blue.id });
    await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "OF2-R", { id: red.id })]);

    expect((await call("PATCH", `/offers/${onBlue}`, { name: "Renamed" })).status).toBe(200);
    expect(await offer(onBlue)).toMatchObject({ status: "inactive", pausedReason: "variant_removed", name: "Renamed" });

    expect((await call("PATCH", `/offers/${onBlue}`, { triggerVariantId: red.id, rewardVariantId: null })).status).toBe(200);
    expect(await offer(onBlue)).toMatchObject({ status: "inactive", pausedReason: null });
    expect((await call("PATCH", `/offers/${onBlue}`, { status: "active" })).status).toBe(200);
  });

  it("an offer already switched off is marked too, but is not reported as paused by the save", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [red, blue] = (await save(id, colors, [row({ Color: "Red" }, "SO-R"), row({ Color: "Blue" }, "SO-B")])).body.data;
    const off = await offerOn(id, { triggerVariantId: blue.id, status: "inactive" });

    const res = await save(id, [{ name: "Color", values: ["Red"] }], [row({ Color: "Red" }, "SO-R", { id: red.id })]);
    expect(res.body.pausedOfferIds).toEqual([]);
    expect(await offer(off)).toMatchObject({ status: "inactive", pausedReason: "variant_removed", triggerVariantId: null });
    expect((await call("PATCH", `/offers/${off}`, { status: "active" })).body.code).toBe("OFFER_VARIANT_REMOVED");
  });

  it("deleting the variant on its own marks the offer the same way", async () => {
    const colors = [{ name: "Color", values: ["Red", "Blue"] }];
    const { id } = await product(colors);
    const [, blue] = (await save(id, colors, [row({ Color: "Red" }, "DM-R"), row({ Color: "Blue" }, "DM-B")])).body.data;
    const onBlue = await offerOn(id, { triggerVariantId: blue.id });
    const off = await offerOn(id, { rewardVariantId: blue.id, status: "inactive" });
    const anyVariant = await offerOn(id, {});

    const res = await call("DELETE", `/products/${id}/variants/${blue.id}`);
    expect(res.status).toBe(200);
    expect(await offer(onBlue)).toMatchObject({ status: "inactive", pausedReason: "variant_removed" });
    expect(await offer(off)).toMatchObject({ status: "inactive", pausedReason: "variant_removed" });
    expect(await offer(anyVariant)).toMatchObject({ status: "active", pausedReason: null });
    expect((await call("PATCH", `/offers/${onBlue}`, { status: "active" })).body.code).toBe("OFFER_VARIANT_REMOVED");
  });

  it("never gives as its reward a variant left over from options since changed", async () => {
    const colors = [{ name: "Color", values: ["Red", "Grreen"] }];
    const { id } = await product(colors);
    const made = (await save(id, colors, [row({ Color: "Red" }, "RW-R"), row({ Color: "Grreen" }, "RW-G")])).body.data;
    const red = made.find((v: any) => v.variations.Color === "Red").id;
    const typo = made.find((v: any) => v.variations.Color === "Grreen").id;
    await offerOn(id, { rewardVariantId: typo });

    await call("PATCH", `/products/${id}`, { variantOptions: optionsJson([{ name: "Color", values: ["Red"] }]) });

    expect((await order(id, red)).status).toBe(201);
    const lines = await db.select().from(schema.orderProducts).where(eq(schema.orderProducts.productId, id)).all();
    expect(lines.map((line) => line.variantId)).toEqual([red]);
  });
});

describe("stock history", () => {
  it("records a save's stock changes and a new variant's opening stock", async () => {
    const sizes = [{ name: "Size", values: ["S", "M"] }];
    const { id } = await product(sizes);
    const [s] = (await save(id, [{ name: "Size", values: ["S"] }], [row({ Size: "S" }, "ST-S", { inventory: 4 })])).body.data;
    await save(id, sizes, [row({ Size: "S" }, "ST-S", { id: s.id, inventory: 9 }), row({ Size: "M" }, "ST-M", { inventory: 6 })]);

    const moves = await db.select().from(schema.stockMovements).where(eq(schema.stockMovements.productId, id)).all();
    const byVariant = (variantId: string) => moves.filter((m) => m.variantId === variantId).map((m) => [m.qtyBefore, m.qtyAfter]).sort((a, b) => a[0] - b[0]);
    const m = (await variantsOf(id)).find((r) => JSON.parse(r.variations).Size === "M")!;
    expect(byVariant(s.id)).toEqual([[0, 4], [4, 9]]);
    expect(byVariant(m.id)).toEqual([[0, 6]]);
  });
});

describe("a save within D1's limits, and stock it does not send", () => {
  it("removes 60 variants in one save and pauses the offers locked to them", async () => {
    const sizes = Array.from({ length: 61 }, (_, i) => `S${i}`);
    const all = [{ name: "Size", values: sizes }];
    const { id } = await product(all);
    const made = (await save(id, all, sizes.map((size) => row({ Size: size }, `BIG-${id}-${size}`)))).body.data;
    expect(made).toHaveLength(61);
    const offerId = `offer-${++seq}`;
    await db.insert(schema.offers).values({
      id: offerId, name: "Gift", triggerProductId: id, triggerQuantity: 1, triggerVariantId: made[60].id, rewardProductId: id,
      rewardQuantity: 1, discountType: "free", status: "active", createdAt: NOW(), updatedAt: NOW(),
    });

    const res = await save(id, [{ name: "Size", values: ["S0"] }], [row({ Size: "S0" }, `BIG-${id}-S0`, { id: made[0].id })]);
    expect(res.status).toBe(200);
    expect(res.body.pausedOfferIds).toEqual([offerId]);
    expect(labels(await variantsOf(id))).toEqual(["S0"]);
  });

  it("an order taken while the save runs keeps its stock when the save leaves stock out", async () => {
    const colors = [{ name: "Color", values: ["Red"] }];
    const { id } = await product(colors);
    const [red] = (await save(id, colors, [row({ Color: "Red" }, `RACE-${id}`)])).body.data;
    const orderMeanwhile = new Proxy(db, {
      get(target, key) {
        if (key === "batch") {
          return async (statements: unknown) => {
            await rawD1.prepare("UPDATE product_variants SET inventory = inventory - 1 WHERE id = ?").bind(red.id).run();
            return (target as any).batch(statements);
          };
        }
        const value = (target as any)[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as AppDb;

    const outcome = await syncProductVariants(orderMeanwhile, id, [{ id: red.id, variations: { Color: "Red" }, sku: `RACE-${id}`, price: 3100 }]);
    expect(outcome.ok).toBe(true);
    const [after] = await variantsOf(id);
    expect(after).toMatchObject({ price: 3100, inventory: 9 });
  });
});
