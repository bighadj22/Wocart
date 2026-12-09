/**
 * What a merchant's agent found refused, unclear or missing while setting a
 * store up, on real D1: references checked before a product is written, one
 * SKU per store across products and variants, variants held to their
 * product's options, swatches in hex, offers and coupons refused in words,
 * and the store's settings, menus and photo alt text, each written through
 * the dashboard's own queries. Text pages: store-pages-tools.e2e.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import * as schema from "@/db/schema";
import { getProductTools } from "@/endpoints/products/ai-tools";
import { getVariantTools } from "@/endpoints/variants/ai-tools";
import { getOfferTools } from "@/endpoints/offers/ai-tools";
import { getCouponTools } from "@/endpoints/coupons/ai-tools";
import { getStoreTools } from "@/endpoints/stores/ai-tools";
import { getMenuTools } from "@/endpoints/menus/ai-tools";
import { getTranslationTools } from "@/endpoints/translations/ai-tools";
import { getMediaTools } from "@/endpoints/media/ai-tools";
import type { McpProps } from "./props";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const T = "2026-12-09T08:00:00.000Z";
const STORE = "store-1";

let d1: TestD1;
type Answer = { success: boolean; error?: string } & Record<string, any>;

const env = () => ({ DB: d1.raw, MEDIA_BUCKET: d1.bucket, ...TEST_MEDIA_VARS, STOREFRONT_URL: "https://shop.example" }) as never;
const props = (role: "admin" | "staff" = "admin"): McpProps => ({ userId: "u-yacine", role, scopes: ["*"], name: "Yacine", email: "yacine@example.com" });

async function call(tools: Record<string, unknown>, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const t = tools[name] as { execute: (args: unknown, options: unknown) => Promise<Answer> };
  return t.execute(args, { toolCallId: "test", messages: [] });
}
const products = (name: string, args: Record<string, unknown> = {}) => call(getProductTools(d1.db, env()), name, args);
const variants = (name: string, args: Record<string, unknown> = {}) => call(getVariantTools(d1.db), name, args);
const offers = (name: string, args: Record<string, unknown> = {}) => call(getOfferTools(d1.db), name, args);
const coupons = (name: string, args: Record<string, unknown> = {}) => call(getCouponTools(d1.db), name, args);
const store = (name: string, args: Record<string, unknown> = {}, role?: "admin" | "staff") => call(getStoreTools(d1.db, env(), props(role)), name, args);
const menus = (name: string, args: Record<string, unknown> = {}) => call(getMenuTools(d1.db, props()), name, args);
const translations = (name: string, args: Record<string, unknown>, role?: "admin" | "staff") => call(getTranslationTools(d1.db, env(), props(role)), name, args);
const media = (name: string, args: Record<string, unknown>) => call(getMediaTools(d1.db, env()), name, args);

const productNamed = (name: string) => d1.db.select().from(schema.products).where(eq(schema.products.name, name)).all();
const variantsOf = (productId: string) => d1.db.select().from(schema.productVariants).where(eq(schema.productVariants.productId, productId)).all();

const OPTIONS = JSON.stringify([{ name: "لون السوار", values: [{ value: "أسود" }, { value: "بني" }] }]);

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  for (const table of [
    schema.translations,
    schema.activityLogs,
    schema.storeMenuItems,
    schema.storeMenus,
    schema.storePageTranslations,
    schema.storePages,
    schema.storeLegalProfile,
    schema.coupons,
    schema.offers,
    schema.productImages,
    schema.media,
    schema.productVariants,
    schema.products,
    schema.productCategories,
    schema.storeLocales,
    schema.stores,
  ]) {
    await d1.db.delete(table);
  }
  await d1.db.insert(schema.stores).values({ id: STORE, name: "متجر التطوير", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.storeLocales).values([
    { storeId: STORE, locale: "ar", published: true, createdAt: T },
    { storeId: STORE, locale: "fr", published: true, createdAt: T },
  ]);
  await d1.db.insert(schema.productCategories).values({ id: "cat-men", name: "ساعات رجالية", slug: "men-watches", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.products).values([
    { id: "atlas", name: "أطلس", handle: "atlas-chronograph", sku: "WT-ATL-001", price: 7500, createdAt: T, updatedAt: T },
    { id: "classic", name: "كلاسيك", handle: "classic-steel", sku: "WT-OLD", hasVariants: true, variantOptions: OPTIONS, price: 6900, createdAt: T, updatedAt: T },
  ]);
  await d1.db.insert(schema.productVariants).values({ id: "v-black", productId: "classic", variations: JSON.stringify({ "لون السوار": "أسود" }), price: 6900, sku: "WT-CLS-BLK", createdAt: T, updatedAt: T });
});

describe("a product's category and SKU", () => {
  it("refuses an unknown category in words, creating nothing, and takes a category by slug", async () => {
    const unknown = await products("createNewProduct", { name: "لونا", price: 4800, sku: "WT-LUN-001", categoryId: "no-such-category" });
    const bySlug = await products("createNewProduct", { name: "ديفر", price: 12500, sku: "WT-DIV-001", categoryId: "men-watches" });

    expect(unknown.error).toBe('Unknown category "no-such-category". listProductGroups gives every category\'s id and slug; createProductGroup makes a new one. Nothing was created.');
    expect(await productNamed("لونا")).toEqual([]);
    expect(bySlug.success, bySlug.error).toBe(true);
    expect((await productNamed("ديفر"))[0]?.categoryId).toBe("cat-men");
  });

  it("refuses an unknown category on update, changing nothing", async () => {
    const answer = await products("updateProductDetails", { productId: "atlas", updates: { categoryId: "nope", price: 1 } });
    expect(answer.error).toMatch(/^Unknown category "nope"\..*Nothing was changed\.$/);
    expect((await productNamed("أطلس"))[0]).toMatchObject({ categoryId: null, price: 7500 });
  });

  it("keeps one SKU per store: a product cannot take a variant's SKU, on create or update", async () => {
    const created = await products("createNewProduct", { name: "سمارت", price: 8900, sku: "WT-CLS-BLK" });
    const updated = await products("updateProductDetails", { productId: "atlas", updates: { sku: "WT-CLS-BLK" } });

    expect(created.error).toBe(`SKU "WT-CLS-BLK" is already used by product classic (as its own SKU or one of its variants'). Use a different SKU. Nothing was created.`);
    expect(updated.error).toBe(`SKU "WT-CLS-BLK" is already used by product classic (as its own SKU or one of its variants'). Every SKU in the store is different. Nothing was changed.`);
    expect((await productNamed("أطلس"))[0]?.sku).toBe("WT-ATL-001");
  });

  it("refuses a swatch that is no hex color, and keeps #rrggbb or an empty one as none", async () => {
    const gold = await products("createNewProduct", { name: "ذهبي", price: 1, hasVariants: true, variantOptions: [{ name: "Color", values: [{ value: "Gold", hexColor: "gold" }] }] });
    const hex = await products("createNewProduct", {
      name: "ملون",
      price: 1,
      hasVariants: true,
      variantOptions: [{ name: "Color", values: [{ value: "Gold", hexColor: "#C9A24B" }, { value: "Plain", hexColor: "" }] }],
    });

    expect(gold.error).toMatch(/hexColor is a color like #c9a24b/);
    expect(await productNamed("ذهبي")).toEqual([]);
    expect(hex.success, hex.error).toBe(true);
    expect(JSON.parse((await productNamed("ملون"))[0]!.variantOptions!)[0].values).toEqual([{ value: "Gold", hexColor: "#C9A24B" }, { value: "Plain", hexColor: null }]);
  });
});

describe("a variant against its product", () => {
  const add = (variations: Record<string, string>, sku = "WT-CLS-BRN", productId = "classic") =>
    variants("createProductVariant", { productId, variant: { variations, price: 6900, sku } });

  it("names each option and value it does not have, a missing option, and a taken combination, creating nothing", async () => {
    const key = await add({ Color: "بني" });
    const value = await add({ "لون السوار": "ذهبي" });
    const missing = await add({});
    const twin = await add({ "لون السوار": "أسود" });

    expect(key.error).toBe(`"Color" is not one of this product's options ("لون السوار"). Name each option exactly as the product does. Nothing was created.`);
    expect(value.error).toBe(`"ذهبي" is not a value of the option "لون السوار" ("أسود", "بني"). Add it to the product's variantOptions with updateProductDetails first, or pick one of these. Nothing was created.`);
    expect(missing.error).toMatch(/^The variant has no value for the option "لون السوار"/);
    expect(twin.error).toBe("Variant v-black is already that combination; change it with updateVariant instead. Nothing was created.");
    expect(await variantsOf("classic")).toHaveLength(1);
  });

  it("asks for options first on a product without them", async () => {
    const answer = await add({ Color: "Black" }, "WT-ATL-BLK", "atlas");
    expect(answer.error).toMatch(/^This product has no options yet\. Give it variantOptions first with updateProductDetails/);
  });

  it("refuses another product's SKU but keeps its own product's old one, and creates a fitting variant", async () => {
    const foreign = await add({ "لون السوار": "بني" }, "WT-ATL-001");
    const ownOld = await add({ "لون السوار": "بني" }, "WT-OLD");

    expect(foreign.error).toMatch(/SKU "WT-ATL-001" is already the SKU of another product/);
    expect(ownOld.success, ownOld.error).toBe(true);
    expect((await variantsOf("classic")).map((row) => row.sku).sort()).toEqual(["WT-CLS-BLK", "WT-OLD"]);
  });

  it("holds a variant's new combination to the options, and lets it keep its own", async () => {
    const wrong = await variants("updateVariant", { variantId: "v-black", updates: { variations: { "لون السوار": "ذهبي" } } });
    const same = await variants("updateVariant", { variantId: "v-black", updates: { variations: { "لون السوار": "أسود" }, price: 7000 } });

    expect(wrong.error).toMatch(/^"ذهبي" is not a value of the option "لون السوار".*Nothing was changed\.$/);
    expect(same.success, same.error).toBe(true);
    expect((await variantsOf("classic"))[0]?.price).toBe(7000);
  });
});

describe("offers and coupons refused in words", () => {
  it("says what a gift offer lacks and which offer a new one clashes with", async () => {
    const live = await offers("createOffer", { name: "Pair offer", discountType: "quantity_price", triggerProductId: "atlas", tiers: [{ quantity: 2, price: 14000 }] });
    const clash = await offers("createOffer", { name: "Second", discountType: "free_shipping", triggerProductId: "atlas", triggerQuantity: 2 });
    const inactive = await offers("createOffer", { name: "Later", discountType: "free_shipping", triggerProductId: "atlas", triggerQuantity: 2, status: "inactive" });
    const noGift = await offers("updateOffer", { offerId: live.offer.id, updates: { discountType: "free", tiers: [] } });
    const ending = await offers("createOffer", { name: "Winter", discountType: "quantity_price", triggerProductId: "classic", tiers: [{ quantity: 2, price: 12000 }], endsAt: "2099-01-31T23:00:00.000Z" });
    const beforeEnd = await offers("createOffer", { name: "Spring", discountType: "free_shipping", triggerProductId: "classic", triggerQuantity: 2 });

    expect(live.success, live.error).toBe(true);
    expect(clash.error).toBe(
      `The offer "Pair offer" (${live.offer.id}) already applies to this product at that time, and a quantity-price offer is never live beside another offer for the same product. Change that offer or set its status "inactive" with updateOffer, give that offer an endsAt with updateOffer (it has no end date) and start this one after it, or create this one with status "inactive". Nothing was created.`,
    );
    expect(ending.success, ending.error).toBe(true);
    expect(beforeEnd.error).toMatch(new RegExp(`^The offer "Winter" \\(${ending.offer.id}\\) already applies.* set this one's startsAt after 2099-01-31T23:00:00(\\.000)?Z, when that offer ends, or create this one with status "inactive"\\. Nothing was created\\.$`));
    expect(inactive.success, inactive.error).toBe(true);
    expect(noGift.error).toMatch(/^A "free" offer \(buy X, get Y\) needs rewardProductId/);
  });

  it("names the coupon that holds a code, and what a value must be", async () => {
    const first = await coupons("createCoupon", { code: "lance ment", kind: "percentage", value: 10 });
    const taken = await coupons("createCoupon", { code: "LANCEMENT", kind: "percentage", value: 10 });
    const value = await coupons("createCoupon", { code: "FREEDEL", kind: "free_shipping", value: 5 });

    expect(first.coupon.code).toBe("LANCEMENT");
    expect(taken.error).toBe(`The code "LANCEMENT" is already coupon ${first.coupon.id}'s: pick another code, or change that coupon with updateCoupon. Nothing was created.`);
    expect(value.error).toMatch(/^value is 1 to 100 for "percentage".*Nothing was created\.$/);
  });
});

describe("the store's settings", () => {
  it("lets an admin rename the store and refuses a staff member, changing nothing", async () => {
    const staff = await store("updateStoreSettings", { name: "Yacine Watches" }, "staff");
    expect(staff.error).toBe("Only an admin of the store can change its settings. Nothing was changed.");

    const admin = await store("updateStoreSettings", { name: "Yacine Watches", metaTitle: "ساعات ياسين" });
    expect(admin.success, admin.error).toBe(true);
    const row = await d1.db.select().from(schema.stores).get();
    expect(row).toMatchObject({ name: "Yacine Watches", metaTitle: "ساعات ياسين" });
    expect((await store("getStoreOverview")).store).toMatchObject({ name: "Yacine Watches", metaTitle: "ساعات ياسين", logo: null });
  });

  it("sets the share picture from an uploaded image and shows it with the logo", async () => {
    const uploaded = await media("uploadStoreImage", { imageBase64: PNG_1X1, contentType: "image/png" });
    const saved = await store("updateStoreSettings", { ogImageKey: uploaded.image.key });

    expect(uploaded.advice).toMatch(/updateStoreSettings as logoKey or ogImageKey/);
    const size = { width: uploaded.image.width, height: uploaded.image.height };
    expect(size.width).toBeGreaterThan(0);
    expect(saved.store).toMatchObject({ logo: null, ogImage: { key: uploaded.image.key, ...size } });
    expect((await store("getStoreOverview")).store).toMatchObject({ logo: null, ogImage: { key: uploaded.image.key, ...size } });
  });

  it("refuses a logo that is no Media Key and an empty change", async () => {
    expect((await store("updateStoreSettings", { logoKey: "https://cdn.example/logo.png" })).error).toMatch(/logoKey: a Media Key/);
    expect((await store("updateStoreSettings", {})).error).toMatch(/^Send at least one of/);
  });

  it("translates the store's own search title for an admin only", async () => {
    await store("updateStoreSettings", { metaTitle: "ساعات ياسين" });
    const staff = await translations("translateContent", { resource: "store", id: "store", locale: "fr", values: { metaTitle: "Montres Yacine" } }, "staff");
    const admin = await translations("translateContent", { resource: "store", id: "store", locale: "fr", values: { metaTitle: "Montres Yacine" } });

    expect(staff.error).toMatch(/Only an admin/);
    expect(admin.success, admin.error).toBe(true);
    expect((await translations("getTranslations", { resource: "store", id: STORE })).translations.translations.fr.metaTitle.value).toBe("Montres Yacine");
  });

  it("sends the store's name to updateStoreSettings, and lists the fields a resource has", async () => {
    const name = await translations("translateContent", { resource: "store", id: "store", locale: "fr", values: { name: "Montres Yacine", metaTitle: "x" } });
    const unknown = await translations("translateContent", { resource: "offer", id: "x", locale: "fr", values: { title: "x" } });
    await offers("createOffer", { name: "Pair offer", discountType: "free_shipping", triggerProductId: "atlas", triggerQuantity: 2 });
    const offer = (await d1.db.select().from(schema.offers).get())!;
    const field = await translations("translateContent", { resource: "offer", id: offer.id, locale: "fr", values: { title: "x" } });

    expect(name.error).toBe("The store's name is one name in every language: change it with updateStoreSettings (name). The store's translatable fields are metaTitle, metaDescription, currencySymbol. Nothing was saved.");
    expect(await d1.db.select().from(schema.translations).all()).toHaveLength(0);
    expect(unknown.error).toBe("Offer not found with ID: x.");
    expect(field.error).toMatch(/^title is not a translatable field of this offer\. Its fields are name.*\. Nothing was saved\.$/);
  });
});

describe("menus", () => {
  beforeEach(async () => {
    await d1.db.insert(schema.storeMenus).values({ id: "m-main", storeId: STORE, handle: "main-menu", title: "Main menu", createdAt: T, updatedAt: T });
    await d1.db.insert(schema.storeMenuItems).values({ id: "i-home", menuId: "m-main", position: 0, label: "الرئيسية", destinationType: "home", createdAt: T, updatedAt: T });
  });

  it("saves a whole menu naming a category by slug and a product by handle, keeping an item by its id", async () => {
    const saved = await menus("saveMenuItems", {
      menu: "main-menu",
      items: [
        { id: "i-home", label: "الرئيسية", destination: { type: "home" } },
        { label: "رجالية", destination: { type: "category", ref: "men-watches" }, children: [{ label: "أطلس", destination: { type: "product", ref: "atlas-chronograph" } }] },
        { label: "اتصل بنا", destination: { type: "contact" } },
      ],
    });

    expect(saved.success, saved.error).toBe(true);
    const rows = await d1.db.select().from(schema.storeMenuItems).where(eq(schema.storeMenuItems.menuId, "m-main")).all();
    expect(rows.find((row) => row.label === "الرئيسية")?.id).toBe("i-home");
    expect(rows.find((row) => row.label === "رجالية")).toMatchObject({ destinationType: "category", destinationRef: "cat-men" });
    expect(rows.find((row) => row.label === "أطلس")).toMatchObject({ destinationType: "product", destinationRef: "atlas" });
    expect((await menus("getMenu", { menu: "m-main" })).menu.items.map((item: { label: string }) => item.label)).toEqual(["الرئيسية", "رجالية", "اتصل بنا"]);
  });

  it("refuses an unknown destination and a url without one, changing nothing", async () => {
    const unknown = await menus("saveMenuItems", { menu: "main-menu", items: [{ label: "x", destination: { type: "collection", ref: "gift-ideas" } }] });
    const noUrl = await menus("saveMenuItems", { menu: "main-menu", items: [{ label: "x", destination: { type: "url" } }] });

    expect(unknown.error).toBe('item 1 ("x"): no collection "gift-ideas". findMenuDestinations with type "collection" lists them. Nothing was changed.');
    expect(noUrl.error).toMatch(/^item 1 \("x"\): a url destination needs url/);
    expect(await d1.db.select().from(schema.storeMenuItems).all()).toHaveLength(1);
  });

  it("names a text page by its title in the store's language", async () => {
    await d1.db.insert(schema.storePages).values({ id: "p-about", storeId: STORE, kind: "custom", slug: "about-us", status: "draft", showInFooter: false, position: 0, createdAt: T, updatedAt: T });
    await d1.db.insert(schema.storePageTranslations).values([
      { pageId: "p-about", locale: "fr", title: "À propos", bodyHtml: "<p>x</p>", bodyPlain: "x", source: "merchant", updatedAt: T },
      { pageId: "p-about", locale: "ar", title: "من نحن", bodyHtml: "<p>x</p>", bodyPlain: "x", source: "merchant", updatedAt: T },
    ]);

    const all = await menus("findMenuDestinations", { type: "page" });
    const byTitle = await menus("findMenuDestinations", { type: "page", query: "نحن" });

    expect(all.destinations).toEqual([{ id: "p-about", label: "من نحن", path: "/pages/about-us", visible: false }]);
    expect(byTitle.destinations.map((page: { id: string }) => page.id)).toEqual(["p-about"]);
  });

  it("creates a menu once per handle and lists it", async () => {
    const created = await menus("createMenu", { handle: "footer-help", title: "Help" });
    const again = await menus("createMenu", { handle: "footer-help", title: "Help" });

    expect(created.menu).toMatchObject({ handle: "footer-help", items: [] });
    expect(again.error).toMatch(/^Another menu already has the handle "footer-help"/);
    expect((await menus("listMenus")).menus.map((menu: { handle: string }) => menu.handle)).toEqual(["main-menu", "footer-help"]);
  });
});

describe("a product photo's alt text", () => {
  it("changes and clears it without a new upload, and refuses another product's image", async () => {
    const uploaded = await products("uploadProductImage", { productId: "atlas", imageBase64: PNG_1X1, contentType: "image/png", altText: "ساعة" });
    const imageId = uploaded.image.id;

    const changed = await products("updateProductImage", { productId: "atlas", imageId, altText: "ساعة أطلس بسوار جلدي بني" });
    expect(changed.gallery[0].altText).toBe("ساعة أطلس بسوار جلدي بني");
    const cleared = await products("updateProductImage", { productId: "atlas", imageId, altText: " " });
    expect(cleared.gallery[0].altText).toBeNull();
    const foreign = await products("updateProductImage", { productId: "classic", imageId, altText: "x" });
    expect(foreign.error).toMatch(/is not in product classic's gallery/);
  });
});
