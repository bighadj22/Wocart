/**
 * The merchant's order in the Media Library on real D1: an image is in one
 * folder and found by its name or its product's; moving, renaming and
 * deleting folders never touch a key; and every place the store can show an
 * image from is named to the merchant who asks where it is used.
 */
import { getTableName } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { getDb } from "../db/client";
import { mediaCatalog, type MediaCatalog } from "./catalog";
import { mediaDelivery } from "./delivery";
import type { MediaUse } from "./model";
import { MEDIA_FOLDERS_MAX } from "./names";
import { MEDIA_REFERENCES, shownKeys } from "./references";

const T = "2026-12-01T10:00:00.000Z";

let d1: TestD1;
let catalog: MediaCatalog;
let minute = 0;

const run = (sql: string, ...binds: unknown[]) => d1.raw.prepare(sql).bind(...binds).run();

async function image(key: string, { name = null, folderId = null, status = "ready", host = "r2", kind = "image" }: Record<string, string | null> = {}): Promise<string> {
  minute += 1;
  const createdAt = new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString();
  await run(`INSERT INTO media (id, "key", host, kind, content_type, status, created_at, name, folder_id) VALUES (?1, ?1, ?2, ?3, 'image/webp', ?4, ?5, ?6, ?7)`, key, host, kind, status, createdAt, name, folderId);
  return key;
}
const keysOf = async (options: Parameters<MediaCatalog["browse"]>[0]) => (await catalog.browse(options)).items.map((item) => item.key);

beforeAll(async () => {
  d1 = await createTestD1();
  catalog = mediaCatalog({ db: getDb(d1.raw), host: "r2", delivery: mediaDelivery("direct", "http://localhost:8787/media") });
  await run("INSERT INTO stores (id, name, created_at, updated_at) VALUES ('s1', 'Boutique', ?1, ?1)", T);
  for (const [id, name] of [["p1", "Robe Été"], ["p2", "Sac"]]) await run("INSERT INTO products (id, name, handle, price, created_at, updated_at) VALUES (?1, ?2, ?1, 1000, ?3, ?3)", id, name, T);
}, 120_000);
afterAll(async () => {
  await d1?.dispose();
});
beforeEach(async () => {
  for (const table of ["product_images", "media", "media_folders"]) await run(`DELETE FROM ${table}`);
});

describe("browsing", () => {
  it("finds an image in one folder only: the merchant's, or else the one it was uploaded into", async () => {
    const summer = await catalog.createFolder("Summer");
    const loose = await image("products/loose.webp");
    const landing = await image("landing/a.webp");
    const moved = await image("landing/moved.webp", { folderId: summer.id });

    expect(await keysOf({})).toEqual([moved, landing, loose]);
    expect(await keysOf({ folder: "products" })).toEqual([loose]);
    expect(await keysOf({ folder: "landing" })).toEqual([landing]);
    expect(await keysOf({ folder: summer.id })).toEqual([moved]);
    expect(await keysOf({ folder: "no-such-folder" })).toEqual([]);
  });

  it("answers a page at a time, the same images whatever is searched for, and only ready images of this host", async () => {
    const folder = await catalog.createFolder("Shoot");
    const keys: string[] = [];
    for (let i = 0; i < 5; i++) keys.unshift(await image(`products/${i}.webp`, { name: `shoot ${i}`, folderId: folder.id }));
    await image("products/pending.webp", { name: "shoot", status: "pending", folderId: folder.id });
    await image("products/elsewhere.webp", { name: "shoot", host: "imagekit", folderId: folder.id });
    await image("reviews/r1/photo.webp", { name: "shoot" });
    await image("products/sound.webp", { name: "shoot", kind: "audio" });

    for (const options of [{}, { folder: folder.id }, { search: "shoot" }, { folder: folder.id, search: "shoot" }]) {
      const seen: string[] = [];
      let after: string | null = null;
      do {
        const page = await catalog.browse({ ...options, limit: 2, after });
        expect(page.items.length).toBeLessThanOrEqual(2);
        seen.push(...page.items.map((item) => item.key));
        after = page.next;
      } while (after);
      expect(seen, JSON.stringify(options)).toEqual(keys);
    }
  });

  it("answers what the merchant keeps with each image", async () => {
    const folder = await catalog.createFolder("Shoot");
    await image("products/a.webp", { name: "robe", folderId: folder.id });
    expect((await catalog.browse({})).items).toEqual([
      { key: "products/a.webp", url: "http://localhost:8787/media/products/a.webp", width: null, height: null, name: "robe", folderId: folder.id, createdAt: expect.stringMatching(/^2026-12-01T/) },
    ]);
  });
});

describe("searching", () => {
  it("wants every word, in any order and case, and takes a pattern's wildcards for spaces", async () => {
    const red = await image("products/red.webp", { name: "Robe_rouge face" });
    const blue = await image("products/blue.webp", { name: "robe bleue" });
    const plain = await image("products/plain.webp");
    expect(await keysOf({ search: "robe" })).toEqual([blue, red]);
    expect(await keysOf({ search: "ROUGE robe" })).toEqual([red]);
    expect(await keysOf({ search: "robe_rouge" })).toEqual([red]);
    expect(await keysOf({ search: "robe noire" })).toEqual([]);
    for (const nothing of ["", "  ", "%", "_"]) expect(await keysOf({ search: nothing }), nothing).toEqual([plain, blue, red]);
  });

  it("finds an image by a product that shows it, and a name typed as two characters or one", async () => {
    const shown = await image("products/shown.webp");
    const named = await image("products/named.webp", { name: "Collection \u00e9t\u00e9" });
    await run("INSERT INTO product_images (id, product_id, media_key, created_at, updated_at) VALUES ('pi1', 'p1', ?1, ?2, ?2)", shown, T);
    expect(await keysOf({ search: "robe" })).toEqual([shown]);
    expect(await keysOf({ search: "collection e\u0301te\u0301" })).toEqual([named]);
    expect(await keysOf({ search: "sac" })).toEqual([]);
  });

  it("takes words longer than a pattern of D1's, and more words than it reads", async () => {
    const long = await image("products/long.webp", { name: "ف".repeat(60) });
    expect(await keysOf({ search: "ف".repeat(60) })).toEqual([long]);
    expect(await keysOf({ search: Array.from({ length: 50 }, (_, i) => `w${i}`).join(" ") })).toEqual([]);
  });
});

describe("naming and moving images", () => {
  it("changes the name alone, and nothing the library does not list", async () => {
    await image("products/a.webp", { name: "IMG_1" });
    await image("reviews/r1/photo.webp");
    expect(await catalog.rename("products/a.webp", "  Robe   rouge ")).toMatchObject({ key: "products/a.webp", name: "Robe rouge" });
    expect(await catalog.rename("products/none.webp", "x")).toBeNull();
    expect(await catalog.rename("reviews/r1/photo.webp", "x")).toBeNull();
    await expect(catalog.rename("products/a.webp", " \n ")).rejects.toMatchObject({ reason: "name_refused" });
  });

  it("moves many at once, in and out of a folder, and refuses a folder that is gone", async () => {
    const folder = await catalog.createFolder("Shoot");
    const keys: string[] = [];
    for (let i = 0; i < 100; i++) keys.unshift(await image(`products/${i}.webp`));
    expect(await catalog.move([...keys, keys[0]!, "products/none.webp"], folder.id)).toBe(100);
    expect(await keysOf({ folder: folder.id, limit: 100 })).toEqual(keys);
    expect(await catalog.move(keys.slice(0, 1), null)).toBe(1);
    expect(await keysOf({ folder: "products" })).toEqual([keys[0]]);
    await expect(catalog.move(keys, "gone")).rejects.toMatchObject({ reason: "folder_unknown" });
    expect(await keysOf({ folder: "products" })).toEqual([keys[0]]);
  });
});

describe("folders", () => {
  it("tell which images the merchant filed, among any number", async () => {
    const folder = await catalog.createFolder("Shoot");
    const filed = await image("products/filed.webp", { folderId: folder.id });
    const loose = await image("products/loose.webp");
    const many = Array.from({ length: 150 }, (_, i) => `products/x${i}.webp`);
    expect(await catalog.unfiled([filed, loose, ...many])).toEqual([loose, ...many]);
  });

  it("are listed by name, and each name is taken once, whatever its case", async () => {
    const summer = await catalog.createFolder(" Summer ");
    const autumn = await catalog.createFolder("autumn");
    expect(await catalog.folders()).toEqual([autumn, summer]);
    expect(summer.name).toBe("Summer");
    await expect(catalog.createFolder("SUMMER")).rejects.toMatchObject({ reason: "folder_name_taken" });
    await expect(catalog.renameFolder(autumn.id, "summer")).rejects.toMatchObject({ reason: "folder_name_taken" });
    expect(await catalog.renameFolder(summer.id, "SUMMER")).toEqual({ id: summer.id, name: "SUMMER" });
    await expect(catalog.renameFolder("gone", "Winter")).rejects.toMatchObject({ reason: "folder_unknown" });
    await expect(catalog.createFolder("  ")).rejects.toMatchObject({ reason: "name_refused" });
  });

  it("deleted, keep their images", async () => {
    const folder = await catalog.createFolder("Shoot");
    const key = await image("landing/a.webp", { folderId: folder.id, name: "robe" });
    expect(await catalog.deleteFolder(folder.id)).toEqual(folder);
    expect((await catalog.browse({ folder: "landing" })).items).toMatchObject([{ key, name: "robe", folderId: null }]);
    await expect(catalog.deleteFolder(folder.id)).rejects.toMatchObject({ reason: "folder_unknown" });
  });

  it("stop at the most a store keeps", async () => {
    await run(`INSERT INTO media_folders (id, name, created_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MEDIA_FOLDERS_MAX - 1}) SELECT 'f' || i, 'Folder ' || i, '${T}' FROM n`);
    await catalog.createFolder("The last");
    await expect(catalog.createFolder("One more")).rejects.toMatchObject({ reason: "folder_limit" });
    await expect(catalog.createFolder("the LAST")).rejects.toMatchObject({ reason: "folder_name_taken" });
    expect(await catalog.folders()).toHaveLength(MEDIA_FOLDERS_MAX);
  });
});

describe("where an image is used", () => {
  const KEY = "products/used.webp";
  const HTML = `<p>x</p><img src="media:${KEY}">`;
  const JSON_OF_KEY = JSON.stringify({ image: { key: KEY } });
  const product: MediaUse = { place: "product", id: "p1", title: "Robe Été" };
  const category: MediaUse = { place: "category", id: "c1", title: "Robes" };
  const landing: MediaUse = { place: "landingPage", id: "l1", title: "Offre" };
  const theme: MediaUse = { place: "theme", id: null, title: null };
  const review: MediaUse = { place: "review", id: null, title: null };

  /** One row for each reference, and what a merchant is told of it. */
  const PLACES: Array<[string, string, string, MediaUse]> = [
    ["product_images.media_key", "INSERT INTO product_images (id, product_id, media_key, created_at, updated_at) VALUES ('u', 'p1', ?1, ?2, ?2)", KEY, product],
    ["landing_page_images.media_key", "INSERT INTO landing_page_images (id, landing_page_id, media_key, created_at) VALUES ('u', 'l1', ?1, ?2)", KEY, landing],
    ["product_categories.image_key", "UPDATE product_categories SET image_key = ?1, updated_at = ?2 WHERE id = 'c1'", KEY, category],
    ["stores.logo_key", "UPDATE stores SET logo_key = ?1, updated_at = ?2", KEY, { place: "logo", id: null, title: null }],
    ["stores.og_image_key", "UPDATE stores SET og_image_key = ?1, updated_at = ?2", KEY, { place: "shareImage", id: null, title: null }],
    ["stores.whatsapp_widget_json", "UPDATE stores SET whatsapp_widget_json = ?1, updated_at = ?2", JSON_OF_KEY, { place: "whatsapp", id: null, title: null }],
    ["users.image", "INSERT INTO users (id, name, email, image, created_at, updated_at) VALUES ('u1', 'Amine', 'amine@shop.dz', ?1, unixepoch(?2), unixepoch(?2))", KEY, { place: "member", id: "u1", title: "Amine" }],
    ["review_media.media_key", "INSERT INTO review_media (id, review_id, kind, media_key, content_type, bytes, created_at) VALUES ('u', 'r1', 'image', ?1, 'image/webp', 1, ?2)", KEY, review],
    ["review_media.thumb_key", "INSERT INTO review_media (id, review_id, kind, media_key, thumb_key, content_type, bytes, created_at) VALUES ('u', 'r1', 'image', 'reviews/r1/x.webp', ?1, 'image/webp', 1, ?2)", KEY, review],
    ["products.description", "UPDATE products SET description = ?1, updated_at = ?2 WHERE id = 'p1'", HTML, product],
    ["translations.value", "INSERT INTO translations (resource_type, resource_id, locale, key, value, source_digest, updated_at) VALUES ('product', 'p1', 'fr', 'description', ?1, 'd', ?2)", HTML, product],
    ["store_page_translations.body_html", "INSERT INTO store_page_translations (page_id, locale, title, body_html, body_plain, updated_at) VALUES ('pg1', 'ar', 'من نحن', ?1, '', ?2)", HTML, { place: "page", id: "pg1", title: "من نحن" }],
    ["page_documents.document", "INSERT INTO page_documents (id, store_id, theme_key, surface, document, created_at, updated_at) VALUES ('u', 's1', 't', 'home', ?1, ?2, ?2)", JSON_OF_KEY, theme],
    ["store_content_overrides.value", "INSERT INTO store_content_overrides (store_id, theme_key, locale, key, value, updated_at) VALUES ('s1', 't', 'ar', 'k', ?1, ?2)", JSON_OF_KEY, theme],
    ["store_theme_settings.values", `INSERT INTO store_theme_settings (store_id, theme_key, "values", updated_at) VALUES ('s1', 't', ?1, ?2)`, JSON_OF_KEY, theme],
    ["theme_draft_parts.value", "INSERT INTO theme_draft_parts (draft_id, kind, key, value, updated_at) VALUES ('d1', 'document', 'home', ?1, ?2)", JSON_OF_KEY, { place: "themeDraft", id: "d1", title: "Ramadan" }],
    ["theme_publications.state", "INSERT INTO theme_publications (id, store_id, theme_key, theme_version, state, published_at) VALUES ('u', 's1', 't', '1.0.0', ?1, ?2)", `[${JSON_OF_KEY}]`, { place: "themeVersion", id: null, title: null }],
    ["extension_data.data", "INSERT INTO extension_data (extension_key, collection, id, data, revision, created_at, updated_at) VALUES ('notes', 'n', 'u', ?1, 'r', ?2, ?2)", JSON_OF_KEY, { place: "extension", id: "notes", title: null }],
  ];

  beforeAll(async () => {
    await run("INSERT INTO store_locales (store_id, locale, published, created_at) VALUES ('s1', 'ar', 1, ?1)", T);
    await run("INSERT INTO product_categories (id, name, slug, created_at, updated_at) VALUES ('c1', 'Robes', 'robes', ?1, ?1)", T);
    await run("INSERT INTO landing_pages (id, slug, name, product_id, created_at, updated_at) VALUES ('l1', 'offre', 'Offre', 'p1', ?1, ?1)", T);
    await run("INSERT INTO reviews (id, store_id, product_id, customer_name, rating, body, status, created_at, updated_at) VALUES ('r1', 's1', 'p1', 'Samia', 5, 'x', 'approved', ?1, ?1)", T);
    await run("INSERT INTO store_pages (id, store_id, kind, slug, created_at, updated_at) VALUES ('pg1', 's1', 'custom', 'about', ?1, ?1)", T);
    await run("INSERT INTO theme_drafts (id, store_id, theme_key, theme_version, name, revision, created_at, updated_at) VALUES ('d1', 's1', 't', '1.0.0', 'Ramadan', 'r', ?1, ?1)", T);
  });
  beforeEach(async () => {
    for (const table of ["landing_page_images", "review_media", "translations", "store_page_translations", "page_documents", "store_content_overrides", "store_theme_settings", "theme_draft_parts", "theme_publications", "extension_data", "users"]) await run(`DELETE FROM ${table}`);
    await run("UPDATE stores SET logo_key = NULL, og_image_key = NULL, whatsapp_widget_json = NULL");
    await run("UPDATE products SET description = NULL");
    await run("UPDATE product_categories SET image_key = NULL");
  });

  it("is known for every place a release looks in", () => {
    expect(PLACES.map(([reference]) => reference).sort()).toEqual(MEDIA_REFERENCES.map(({ table, column }) => `${getTableName(table)}.${column.name}`).sort());
  });

  it.each(PLACES)("names what shows it through %s, and no other image", async (_reference, sql, value, use) => {
    await run(sql, value, T);
    expect(await catalog.uses(KEY)).toEqual({ uses: [use], more: false });
    expect(await catalog.uses("products/other.webp")).toEqual({ uses: [], more: false });
    expect(await shownKeys(getDb(d1.raw), [KEY, "products/other.webp"])).toEqual(new Set([KEY]));
  });

  it("names a landing page by its own document, a category by its translation, and any other text as elsewhere", async () => {
    await run("INSERT INTO page_documents (id, store_id, theme_key, surface, document, created_at, updated_at) VALUES ('u', 's1', 't', 'lp:l1', ?1, ?2, ?2)", JSON_OF_KEY, T);
    for (const [type, id] of [["category", "c1"], ["collection", "x"]]) {
      await run("INSERT INTO translations (resource_type, resource_id, locale, key, value, source_digest, updated_at) VALUES (?3, ?4, 'fr', 'description', ?1, 'd', ?2)", HTML, T, type, id);
    }
    const { uses } = await catalog.uses(KEY);
    expect(uses).toHaveLength(3);
    expect(uses).toEqual(expect.arrayContaining([landing, category, { place: "other", id: null, title: null }]));
  });

  it("names each place once, and says when there are more than it lists", async () => {
    await run("UPDATE products SET description = ?1 WHERE id = 'p1'", HTML);
    for (let i = 0; i < 2; i++) await run("INSERT INTO product_images (id, product_id, media_key, created_at, updated_at) VALUES (?1, 'p1', ?2, ?3, ?3)", `d${i}`, KEY, T);
    expect(await catalog.uses(KEY)).toEqual({ uses: [product], more: false });

    await run(`INSERT INTO products (id, name, handle, price, created_at, updated_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 25) SELECT 'many' || i, 'Many ' || i, 'many' || i, 1, '${T}', '${T}' FROM n`);
    await run("INSERT INTO product_images (id, product_id, media_key, created_at, updated_at) SELECT id, id, ?1, ?2, ?2 FROM products WHERE id LIKE 'many%'", KEY, T);
    const many = await catalog.uses(KEY);
    expect(many.more).toBe(true);
    expect(many.uses.length).toBeGreaterThanOrEqual(20);
    await run("DELETE FROM products WHERE id LIKE 'many%'");
  });
});
