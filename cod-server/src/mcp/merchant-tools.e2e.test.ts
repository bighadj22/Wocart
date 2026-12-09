/**
 * The tools a merchant's agent sets a store up with, on real D1 and the
 * store's own (local) bucket: product photos, the Media Library, collections,
 * translations and the store overview. `fetch` is never reached: images come
 * as base64. Proved: what each writes and refuses, that a refusal keeps
 * nothing, and that a translation is gated by its resource's own permission.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import * as schema from "@/db/schema";
import { getProductTools } from "@/endpoints/products/ai-tools";
import { getCollectionTools, handleFromTitle } from "@/endpoints/collections/ai-tools";
import { getMediaTools } from "@/endpoints/media/ai-tools";
import { getStoreTools } from "@/endpoints/stores/ai-tools";
import { getTranslationTools } from "@/endpoints/translations/ai-tools";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import type { McpProps } from "./props";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const T = "2026-12-09T08:00:00.000Z";
const STORE = "store-1";

let d1: TestD1;
type Answer = { success: boolean; error?: string } & Record<string, any>;

const env = () => ({ DB: d1.raw, MEDIA_BUCKET: d1.bucket, ...TEST_MEDIA_VARS, STOREFRONT_URL: "https://shop.example" }) as never;
const props = (scopes: string[] = ["*"]): McpProps => ({ userId: "u-ada", role: "staff", scopes, name: "Ada", email: "ada@example.com" });

async function call(tools: Record<string, unknown>, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const t = tools[name] as { execute: (args: unknown, options: unknown) => Promise<Answer> };
  return t.execute(args, { toolCallId: "test", messages: [] });
}
const products = (name: string, args: Record<string, unknown> = {}) => call(getProductTools(d1.db, env()), name, args);
const collections = (name: string, args: Record<string, unknown> = {}, scopes?: string[]) => call(getCollectionTools(d1.db, env(), props(scopes)), name, args);
const media = (name: string, args: Record<string, unknown> = {}) => call(getMediaTools(d1.db, env()), name, args);
const translations = (name: string, args: Record<string, unknown>, scopes?: string[]) => call(getTranslationTools(d1.db, env(), props(scopes)), name, args);

const gallery = (productId = "p1") => d1.db.select().from(schema.productImages).where(eq(schema.productImages.productId, productId)).all();
const mediaRows = () => d1.db.select().from(schema.media).all();
const bucketKeys = async () => (await d1.bucket.list()).objects.map((object) => object.key).sort();
const upload = (args: Record<string, unknown> = {}) => products("uploadProductImage", { productId: "p1", imageBase64: PNG_1X1, contentType: "image/png", altText: "Front", ...args });

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  for (const table of [schema.translations, schema.activityLogs, schema.collectionProducts, schema.collections, schema.productImages, schema.media, schema.products, schema.storeLocales, schema.stores]) {
    await d1.db.delete(table);
  }
  const listed = await d1.bucket.list();
  if (listed.objects.length) await d1.bucket.delete(listed.objects.map((object) => object.key));
  await d1.db.insert(schema.stores).values({ id: STORE, name: "Dar Amina", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.storeLocales).values([
    { storeId: STORE, locale: "ar", published: true, createdAt: T },
    { storeId: STORE, locale: "fr", published: true, createdAt: T },
    { storeId: STORE, locale: "en", published: false, createdAt: T },
  ]);
  await d1.db.insert(schema.products).values([
    { id: "p1", name: "قفطان", handle: "caftan", sku: "C-1", price: 9000, createdAt: T, updatedAt: T },
    { id: "p2", name: "جلابة", handle: "djellaba", sku: "D-1", price: 7000, createdAt: T, updatedAt: T },
    { id: "p3", name: "حايك", handle: "haik", sku: "H-1", price: 5000, createdAt: T, updatedAt: T },
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("uploadProductImage", () => {
  it("fetches an image from the agent's public URL", async () => {
    const fetch = vi.fn(async () => new Response(Buffer.from(PNG_1X1, "base64"), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const answer = await products("uploadProductImage", { productId: "p1", imageUrl: "https://images.example/caftan.png", contentType: "image/png" });
    expect(answer.success, answer.error).toBe(true);
    expect(fetch).toHaveBeenCalledWith("https://images.example/caftan.png", expect.anything());
    expect(await gallery()).toHaveLength(1);
  });

  it("keeps the photo under products/, adds it last with its alt text, and answers the whole gallery", async () => {
    const first = await upload();
    const second = await upload({ altText: "Back" });

    expect(first.success, first.error).toBe(true);
    expect(second.image.position).toBe(2);
    expect(second.gallery.map((image: { altText: string }) => image.altText)).toEqual(["Front", "Back"]);
    const rows = await gallery();
    expect(rows.map((row) => [row.position, row.altText])).toEqual([[1, "Front"], [2, "Back"]]);
    expect(rows.every((row) => row.mediaKey!.startsWith("products/"))).toBe(true);
    expect(await bucketKeys()).toEqual(rows.map((row) => row.mediaKey).sort());
  });

  it("at position 1 becomes the main image, the others moving down one", async () => {
    await upload({ altText: "Old main" });
    const answer = await upload({ altText: "New main", position: 1 });

    expect(answer.image.position).toBe(1);
    expect((await gallery()).sort((a, b) => a.position - b.position).map((row) => row.altText)).toEqual(["New main", "Old main"]);
  });

  it("refuses an unknown product, a type the bytes are not, two sources or none, and keeps nothing", async () => {
    const unknown = await upload({ productId: "nope" });
    const mismatch = await upload({ contentType: "image/jpeg" });
    const two = await upload({ imageUrl: "https://example.com/a.png" });
    const none = await products("uploadProductImage", { productId: "p1", contentType: "image/png" });

    expect(unknown.error).toMatch(/Product not found with ID: nope\. listProducts/);
    expect(mismatch.error).toMatch(/the bytes are image\/png but contentType claimed image\/jpeg/);
    expect(two.error).toMatch(/exactly one of image/);
    expect(none.error).toMatch(/exactly one of image/);
    expect(await gallery()).toEqual([]);
    expect(await mediaRows()).toEqual([]);
    expect(await bucketKeys()).toEqual([]);
  });
});

describe("removeProductImage and reorderProductImages", () => {
  it("reorders with every image once, and refuses a partial or foreign list without changing anything", async () => {
    const a = (await upload({ altText: "A" })).image.id;
    const b = (await upload({ altText: "B" })).image.id;

    const partial = await products("reorderProductImages", { productId: "p1", imageIds: [b] });
    expect(partial.error).toMatch(/must include all images.*Nothing was changed/);
    const foreign = await products("reorderProductImages", { productId: "p1", imageIds: [a, "x"] });
    expect(foreign.error).toMatch(/does not belong to product p1/);
    expect((await gallery()).find((row) => row.id === a)?.position).toBe(1);

    const done = await products("reorderProductImages", { productId: "p1", imageIds: [b, a] });
    expect(done.gallery.map((image: { id: string }) => image.id)).toEqual([b, a]);
  });

  it("removes the image and releases its file; an unknown image is refused with where to look", async () => {
    const a = (await upload()).image;
    const missing = await products("removeProductImage", { productId: "p1", imageId: "nope" });
    expect(missing.error).toMatch(/getProductDetails lists/);

    const removed = await products("removeProductImage", { productId: "p1", imageId: a.id });
    expect(removed.gallery).toEqual([]);
    expect(await gallery()).toEqual([]);
    expect(await bucketKeys()).toEqual([]);
  });
});

describe("uploadStoreImage and listStoreImages", () => {
  it("keeps the image in the Media Library with no product, and lists it by key", async () => {
    const answer = await media("uploadStoreImage", { imageBase64: PNG_1X1, contentType: "image/png" });

    expect(answer.success, answer.error).toBe(true);
    expect(answer.image.key).toMatch(/^products\/[0-9a-f]{32}\.png$/);
    expect(answer.image.url).toBe(`${TEST_MEDIA_VARS.MEDIA_ORIGIN}/${answer.image.key}`);
    expect(await gallery()).toEqual([]);
    const listed = await media("listStoreImages");
    expect(listed.images.map((image: { key: string }) => image.key)).toEqual([answer.image.key]);
    expect((await media("listStoreImages", { folder: "landing" })).images).toEqual([]);
  });

  it("goes to landing/ when asked, and refuses bytes that are no image", async () => {
    expect((await media("uploadStoreImage", { imageBase64: PNG_1X1, contentType: "image/png", folder: "landing" })).image.key).toMatch(/^landing\//);
    const junk = await media("uploadStoreImage", { imageBase64: Buffer.from("hello").toString("base64"), contentType: "image/png" });
    expect(junk.error).toMatch(/not a recognized image/);
  });
});

describe("collections", () => {
  it("makes a handle from a latin title, asks for one for an Arabic title, and refuses a taken handle", async () => {
    expect(handleFromTitle("Best Sellers — Été 2026!")).toBe("best-sellers-ete-2026");
    expect(handleFromTitle("الأكثر مبيعا")).toBeNull();

    const made = await collections("createCollection", { title: "Best Sellers" });
    expect(made.collection.handle).toBe("best-sellers");
    const arabic = await collections("createCollection", { title: "الأكثر مبيعا" });
    expect(arabic.error).toMatch(/send handle too.*Nothing was created/);
    const taken = await collections("createCollection", { title: "Other", handle: "best-sellers" });
    expect(taken.error).toMatch(/already has the handle "best-sellers"/);
    expect((await collections("listCollections")).collections.map((c: { handle: string }) => c.handle)).toEqual(["best-sellers"]);
  });

  it("creates with products at once, or nothing when one is unknown", async () => {
    const bad = await collections("createCollection", { title: "Eid", productIds: ["p1", "ghost"] });
    expect(bad.error).toMatch(/Unknown products: ghost.*Nothing was created/);
    expect(await d1.db.select().from(schema.collections).all()).toEqual([]);

    const good = await collections("createCollection", { title: "Eid", productIds: ["p2", "p1"] });
    expect(good.collection.products.map((p: { id: string }) => p.id)).toEqual(["p2", "p1"]);
  });

  it("adds last or first keeping what is there, removes, sets the whole order, all by handle", async () => {
    await collections("createCollection", { title: "Featured", productIds: ["p1"] });

    const added = await collections("addProductsToCollection", { collection: "featured", productIds: ["p2", "p1"] });
    expect(added.collection.products.map((p: { id: string }) => p.id)).toEqual(["p1", "p2"]);
    const first = await collections("addProductsToCollection", { collection: "FEATURED", productIds: ["p3"], atStart: true });
    expect(first.collection.products.map((p: { id: string }) => p.id)).toEqual(["p3", "p1", "p2"]);
    const removed = await collections("removeProductsFromCollection", { collection: "featured", productIds: ["p1"] });
    expect(removed.collection.products.map((p: { id: string }) => p.id)).toEqual(["p3", "p2"]);
    const set = await collections("setCollectionProducts", { collection: "featured", productIds: ["p2", "p3"] });
    expect(set.collection.products.map((p: { id: string }) => p.id)).toEqual(["p2", "p3"]);
    const unknown = await collections("addProductsToCollection", { collection: "featured", productIds: ["ghost"] });
    expect(unknown.error).toMatch(/Unknown products: ghost.*Nothing was changed/);
    expect((await collections("getCollectionDetails", { collection: "featured" })).collection.products.map((p: { id: string }) => p.id)).toEqual(["p2", "p3"]);
  });

  it("names an unknown collection's way out, renames, deletes leaving the products, and records each change", async () => {
    expect((await collections("getCollectionDetails", { collection: "nope" })).error).toMatch(/No collection "nope"\. listCollections/);
    const made = await collections("createCollection", { title: "Summer", productIds: ["p1"] });
    const renamed = await collections("updateCollection", { collection: made.collection.id, title: "Summer sale" });
    expect(renamed.collection.title).toBe("Summer sale");
    expect((await collections("deleteCollection", { collection: "summer" })).message).toMatch(/1 product\(s\) stay/);
    expect((await collections("listCollections")).collections).toEqual([]);
    expect(await d1.db.select().from(schema.products).all()).toHaveLength(3);
    const logged = await d1.db.select().from(schema.activityLogs).all();
    expect(logged.map((row) => row.action).sort()).toEqual(["collection.created", "collection.deleted", "collection.updated"].sort());
  });

  it("lets createNewProduct name collections by handle, and says where to find one it does not know", async () => {
    await collections("createCollection", { title: "New arrivals" });
    const made = await products("createNewProduct", { name: "Burnous", sku: "B-1", price: 12000, collectionIds: ["new-arrivals"] });
    expect(made.success, made.error).toBe(true);
    expect(made.product.collectionIds).toHaveLength(1);

    const unknown = await products("createNewProduct", { name: "Gandoura", sku: "G-1", price: 3000, collectionIds: ["best-sellers"] });
    expect(unknown.error).toMatch(/Unknown collections: best-sellers\. listCollections .*Nothing was created/);
    expect(await d1.db.select().from(schema.products).where(eq(schema.products.sku, "G-1")).all()).toEqual([]);
  });
});

describe("translations", () => {
  it("writes a product's French name and SEO title, keeps the other fields, and reads every language back", async () => {
    await d1.db.update(schema.products).set({ metaTitle: "قفطان مطرز" }).where(eq(schema.products.id, "p1"));
    const saved = await translations("translateContent", { resource: "product", id: "p1", locale: "fr", values: { name: "Caftan", metaTitle: "Caftan brodé" } });
    expect(saved.success, saved.error).toBe(true);
    await translations("translateContent", { resource: "product", id: "p1", locale: "en", values: { name: "Kaftan" } });

    const read = await translations("getTranslations", { resource: "product", id: "p1" });
    expect(read.translations.sourceLocale).toBe("ar");
    expect(read.translations.targetLocales).toEqual([{ locale: "fr", published: true }, { locale: "en", published: false }]);
    expect(read.translations.translations.fr.name.value).toBe("Caftan");
    expect(read.translations.translations.fr.metaTitle.value).toBe("Caftan brodé");
    expect(read.translations.translations.en.name.value).toBe("Kaftan");
  });

  it("refuses the primary language, a language the store has not added, an unknown field, and an unknown id, saving nothing", async () => {
    const primary = await translations("translateContent", { resource: "product", id: "p1", locale: "ar", values: { name: "x" } });
    expect(primary.error).toMatch(/primary language — edit the product itself.*Nothing was saved/);
    await d1.db.delete(schema.storeLocales).where(eq(schema.storeLocales.locale, "en"));
    expect((await translations("translateContent", { resource: "product", id: "p1", locale: "en", values: { name: "x" } })).error).toMatch(/Add en to the store's languages/);
    expect((await translations("translateContent", { resource: "product", id: "p1", locale: "fr", values: { price: "x" } })).error).toMatch(/price is not a translatable field/);
    expect((await translations("translateContent", { resource: "product", id: "nope", locale: "fr", values: { name: "x" } })).error).toMatch(/Product not found/);
    expect(await d1.db.select().from(schema.translations).all()).toEqual([]);
  });

  it("is held to the resource's own permission, and finds a collection by handle", async () => {
    const productsOnly = [SCOPES.PRODUCTS_READ, SCOPES.PRODUCTS_UPDATE];
    const refused = await translations("translateContent", { resource: "collection", id: "x", locale: "fr", values: { title: "x" } }, productsOnly);
    expect(refused.error).toMatch(/may not change collection text \(it needs collections:manage\)/);
    expect((await translations("getTranslations", { resource: "offer", id: "x" }, productsOnly)).error).toMatch(/may not read offer text/);
    expect((await translations("translateContent", { resource: "product", id: "p1", locale: "fr", values: { name: "Caftan" } }, productsOnly)).success).toBe(true);

    await collections("createCollection", { title: "Best sellers" });
    const collection = await translations("translateContent", { resource: "collection", id: "best-sellers", locale: "fr", values: { title: "Meilleures ventes" } });
    expect(collection.success, collection.error).toBe(true);
    expect(collection.translations.translations.fr.title.value).toBe("Meilleures ventes");
  });
});

describe("getStoreOverview", () => {
  it("names the store, its primary language first, which languages shoppers can pick, and its address", async () => {
    const answer = await call(getStoreTools(d1.db, env()), "getStoreOverview");
    expect(answer.store).toMatchObject({
      name: "Dar Amina",
      primaryLanguage: "ar",
      languages: [
        { locale: "ar", primary: true, published: true },
        { locale: "fr", primary: false, published: true },
        { locale: "en", primary: false, published: false },
      ],
      currency: "DZD",
      storefrontUrl: "https://shop.example",
      cartEnabled: false,
    });
  });
});
