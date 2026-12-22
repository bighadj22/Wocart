/**
 * Migration 0100 on real D1: folders and names for the images of the Media
 * Library. Every image kept before stays as it was, in no folder and with no
 * name; the server and the Cloud built before it keep writing; a folder is
 * read through its own images, and deleting it keeps them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_DELIVERY } from "@/test-utils/media";
import { getDb } from "../../../cod-shared/db/client";
import { r2Host } from "../../../cod-shared/media/hosts/r2";
import { stream, webp } from "../../../cod-shared/media/hosts/testing/files";
import { mediaLibrary } from "../../../cod-shared/media/library";

let d1: TestD1;
const T = "2026-12-01T10:00:00.000Z";
const all = async <R = Record<string, unknown>>(sql: string) => (await d1.raw.prepare(sql).all<R>()).results;
const plan = async (sql: string) => (await all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)).map((row) => row.detail).join(" | ");
const run = (sql: string) => d1.raw.prepare(sql).run();
const OLD_INSERT = `INSERT INTO media (id, "key", host, host_ref, kind, content_type, bytes, width, height, status, created_at, ready_at, duration_ms)`;

let library: ReturnType<typeof mediaLibrary>;
let before: Array<Record<string, unknown>>;
let kept: string;

beforeAll(async () => {
  d1 = await createTestD1({ before: "0100_media_folders_and_names.sql" });
  library = mediaLibrary({ db: getDb(d1.raw), host: r2Host({ binding: d1.bucket }), delivery: TEST_DELIVERY, relayUrl: (id) => `/uploads/${id}` });
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("a store not yet migrated", () => {
  it("is served by the library built after it, as the Cloud does", async () => {
    const file = webp(256);
    const ticket = await library.requestUpload({ folder: "products", contentType: "image/webp", bytes: 256 });
    await library.receive(ticket.mediaId, stream(file));
    const image = await library.completeUpload(ticket.mediaId, { width: 10, height: 20 });
    kept = (await library.store({ folder: "landing", contentType: "image/webp", body: file })).key;
    expect((await library.list({ folder: "products" })).items.map((item) => item.key)).toEqual([image.key]);
    const row = await library.ready(image.key);
    expect(row).toMatchObject({ status: "ready", width: 10, height: 20 });
    expect(row, "SQLite answers an unknown quoted column with its own name").not.toHaveProperty("name");
    expect(await library.release([image.key])).toMatchObject({ released: [image.key] });
  });
});

describe("migration 0100", () => {
  beforeAll(async () => {
    before = await all("SELECT * FROM media");
    expect(before.map((row) => row.key)).toEqual([kept]);
    await d1.applyRemaining({ until: "0101_push_devices.sql" });
  });

  it("keeps every image as it was, in no folder and with no name", async () => {
    expect(await all("SELECT * FROM media")).toEqual(before.map((row) => ({ ...row, name: null, folder_id: null })));
  });

  it("keeps taking what the server before it writes", async () => {
    await run(`${OLD_INSERT} VALUES ('old', 'products/old.webp', 'r2', NULL, 'image', 'image/webp', 1, NULL, NULL, 'ready', '${T}', '${T}', NULL)`);
    expect(await all("SELECT name, folder_id FROM media WHERE id = 'old'")).toEqual([{ name: null, folder_id: null }]);
  });

  it("takes a folder's name once whatever its case, an image only into a folder that exists, and keeps a deleted folder's images", async () => {
    await run(`INSERT INTO media_folders (id, name, created_at) VALUES ('f1', 'Summer', '${T}')`);
    await expect(run(`INSERT INTO media_folders (id, name, created_at) VALUES ('f2', 'SUMMER', '${T}')`)).rejects.toThrow(/UNIQUE constraint failed: media_folders\.name/);
    await expect(run("UPDATE media SET folder_id = 'none' WHERE id = 'old'")).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await run("UPDATE media SET folder_id = 'f1' WHERE id = 'old'");
    await run("DELETE FROM media_folders WHERE id = 'f1'");
    expect(await all("SELECT folder_id FROM media WHERE id = 'old'")).toEqual([{ folder_id: null }]);
  });

  it("reads a folder through its images, and the products that show an image through that image", async () => {
    expect(await plan("SELECT id FROM media WHERE folder_id = 'f1' AND status = 'ready' ORDER BY created_at DESC, id DESC LIMIT 41")).toContain("SEARCH media USING INDEX media_in_folder (folder_id=? AND status=?)");
    expect(await plan("SELECT product_id FROM product_images WHERE media_key = 'products/old.webp'")).toContain("SEARCH product_images USING INDEX product_images_media_key (media_key=?)");
  });
});
