/**
 * A browser's upload through the real /api/media routes on real D1, and the
 * store's own files served at /media/:key — on the R2 host (the store's
 * bucket, uploads relayed through the server) and on ImageKit (the browser
 * posts the form ticket to ImageKit; a fake ImageKit that verifies the
 * ticket's JWT, as the real one does, answers).
 *
 * Proved: the three steps end with a ready image at the store's URL; a
 * relayed file is held to its ticket's type and size; an unknown upload is
 * 404, one never sent is 409; the media configuration missing is
 * MEDIA_NOT_CONFIGURED; uploads need products:manage; /media/:key serves only
 * ready files of a store whose server serves its own, cached as immutable; names
 * and folders are kept, searched and changed, and an image says where it is
 * used; the library is listed page by page with small previews, and deletes only what
 * the store no longer shows.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { signIn } from "@/test-utils/sign-in";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_DELIVERY, TEST_MEDIA_VARS } from "@/test-utils/media";
import * as schema from "@/db/schema";
import { fakeImageKit } from "../../../../cod-shared/media/hosts/testing/fake-imagekit";
import { jpeg, pdf, png, webp } from "../../../../cod-shared/media/hosts/testing/files";
import { mediaRouter, serveRouter } from "./routes";

const dbModule = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/db", () => dbModule);

const IMAGEKIT = { publicKey: "public_test", privateKey: "private_test" };
const IMAGEKIT_VARS = {
  MEDIA_HOST: "imagekit",
  MEDIA_DELIVERY: "imagekit",
  MEDIA_ORIGIN: "https://ik.imagekit.io/wocart/stores/maysa",
  IMAGEKIT_PUBLIC_KEY: IMAGEKIT.publicKey,
  IMAGEKIT_PRIVATE_KEY: IMAGEKIT.privateKey,
  IMAGEKIT_FOLDER: "/stores/maysa",
};

let d1: TestD1;
let vars: Record<string, string>;
let scopes: string[];

const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
app.use("*", async (c, next) => {
  c.env = { DB: d1.raw, MEDIA_BUCKET: d1.bucket, ...vars } as never;
  signIn(c, { id: "u1", email: "s@example.com", name: "Samia", role: "staff", status: "active", apiKey: "k", scopes } as never);
  await next();
});
app.onError(errorHandler);
app.route("/api/media", mediaRouter);
app.route("/media", serveRouter);

const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const answer = async <T = any>(res: Response) => ({ status: res.status, body: (await res.json()) as T });
const ticket = (contentType: string, bytes: number, folder = "products") => app.request("/api/media/uploads", json("POST", { folder, contentType, bytes }));
/** The bytes sent as a relay ticket says: its method, its headers, to its URL. */
const relay = (send: { url: string; method: string; headers: Record<string, string> }, body: Uint8Array) => app.request(send.url, { method: send.method, headers: send.headers, body: body as BodyInit });
const complete = (id: string, report: Record<string, unknown> = {}) => app.request(`/api/media/uploads/${id}/complete`, json("POST", report));

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(async () => {
  dbModule.getDb.mockReturnValue(d1.db);
  vars = { ...TEST_MEDIA_VARS };
  scopes = ["products:read", "products:manage"];
  await d1.db.delete(schema.media);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("an upload kept in the store's bucket", () => {
  it("is ticketed, relayed and completed into a ready image at the store's URL, then served", async () => {
    const file = webp(4096);
    const issued = await answer(await ticket("image/webp", file.byteLength));
    expect(issued.status).toBe(201);
    const { mediaId, key, send } = issued.body.data;
    expect(key).toMatch(/^products\/[a-f0-9]{32}\.webp$/);
    expect(send).toEqual({ kind: "relay", method: "PUT", url: `/api/media/uploads/${mediaId}/content`, headers: { "Content-Type": "image/webp" } });

    expect((await relay(send, file)).status).toBe(204);
    const done = await answer(await complete(mediaId, { width: 800, height: 600 }));
    expect(done).toEqual({ status: 200, body: { success: true, data: { key, url: `${TEST_DELIVERY.origin}/${key}`, width: 800, height: 600 } } });

    const served = await app.request(`/media/${key}`);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(served.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(file);
  });

  it("is held to its ticket: other bytes than the type, or more than the size, are refused", async () => {
    const asWebp = (await answer(await ticket("image/webp", 4096))).body.data;
    expect(await answer(await relay(asWebp.send, png(4096)))).toMatchObject({ status: 400, body: { code: "INVALID_FILE_TYPE" } });

    const small = (await answer(await ticket("image/jpeg", 1000))).body.data;
    expect(await answer(await relay(small.send, jpeg(5000)))).toMatchObject({ status: 400, body: { code: "FILE_TOO_LARGE" } });
    expect(await d1.bucket.head(small.key)).toBeNull();
  });

  it("refuses a file that is no image, and a folder a browser may not upload into", async () => {
    expect((await ticket("application/pdf", 100)).status).toBe(400);
    expect((await ticket("image/webp", 100, "reviews")).status).toBe(400);
    expect((await relay({ url: `/api/media/uploads/${"0".repeat(32)}/content`, method: "PUT", headers: { "Content-Type": "application/pdf" } }, pdf())).status).toBe(404);
  });

  it("knows no upload it never ticketed, and completes none never sent", async () => {
    expect(await answer(await complete("0".repeat(32)))).toMatchObject({ status: 404, body: { code: "MEDIA_UPLOAD_UNKNOWN" } });
    const issued = (await answer(await ticket("image/webp", 4096))).body.data;
    expect(await answer(await complete(issued.mediaId))).toMatchObject({ status: 409, body: { code: "MEDIA_UPLOAD_MISSING" } });
  });

  it("serves only ready files: a pending one and an unknown key are 404", async () => {
    const issued = (await answer(await ticket("image/webp", 4096))).body.data;
    await relay(issued.send, webp(4096));
    expect(await answer(await app.request(`/media/${issued.key}`))).toMatchObject({ status: 404, body: { code: "MEDIA_NOT_FOUND" } });
    expect((await app.request("/media/products/nothing-here.webp")).status).toBe(404);
  });

  it("needs products:manage", async () => {
    scopes = ["products:read"];
    expect((await ticket("image/webp", 4096)).status).toBe(403);
  });
});

describe("the store's images", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
  async function kept(count: number, folder = "products") {
    const keys = Array.from({ length: count }, (_, i) => `${folder}/${folder}-${i}.webp`);
    for (const [i, key] of keys.entries()) {
      await d1.db.insert(schema.media).values({ id: `${folder}-${i}`, key, host: "r2", kind: "image", contentType: "image/webp", bytes: 10, width: 800, height: 600, status: "ready", createdAt: at(i), readyAt: at(i) });
      await d1.bucket.put(key, webp());
    }
    return keys;
  }
  const list = async (query = "") => answer(await app.request(`/api/media${query}`));
  const release = async (keys: unknown) => answer(await app.request("/api/media/release", json("POST", { keys })));

  it("are paged newest first, each with its URL, size, preview and date", async () => {
    const keys = await kept(5);
    const first = await list("?limit=2");
    expect(first).toMatchObject({ status: 200, body: { success: true, count: 2 } });
    expect(first.body.data[0]).toEqual({ key: keys[4], url: `${TEST_DELIVERY.origin}/${keys[4]}`, thumbUrl: `${TEST_DELIVERY.origin}/${keys[4]}`, width: 800, height: 600, name: null, folderId: null, createdAt: at(4) });

    const seen = first.body.data.map((image: { key: string }) => image.key);
    let after: string | null = first.body.nextCursor;
    while (after) {
      const page = await list(`?limit=2&after=${encodeURIComponent(after)}`);
      seen.push(...page.body.data.map((image: { key: string }) => image.key));
      after = page.body.nextCursor;
    }
    expect(seen).toEqual([...keys].reverse());
  });

  it("are narrowed to one folder, and never include a review's photos", async () => {
    const products = await kept(1);
    const landing = await kept(1, "landing");
    await kept(1, "reviews");
    expect((await list()).body.data.map((image: { key: string }) => image.key).sort()).toEqual([...landing, ...products].sort());
    expect((await list("?folder=landing")).body.data.map((image: { key: string }) => image.key)).toEqual(landing);
    expect((await list("?folder=reviews")).body.data).toEqual([]);
    expect((await list("?limit=101")).status).toBe(400);
  });

  it("are previewed small by a delivery that resizes", async () => {
    vars = IMAGEKIT_VARS;
    await d1.db.insert(schema.media).values({ id: "ik", key: "products/ik.webp", host: "imagekit", kind: "image", contentType: "image/webp", bytes: 10, width: 800, height: 600, status: "ready", createdAt: at(1), readyAt: at(1) });
    expect((await list()).body.data[0].thumbUrl).toBe(`${IMAGEKIT_VARS.MEDIA_ORIGIN}/products/ik.webp?tr=w-400,c-at_max,f-auto`);
  });

  it("are deleted with their files, except the ones the store shows, and the deletion is logged", async () => {
    const [logo, unused] = (await kept(2)) as [string, string];
    await d1.db.insert(schema.stores).values({ id: "s1", name: "Boutique", logoKey: logo, createdAt: at(0), updatedAt: at(0) });
    try {
      expect(await release([logo, unused, "products/never-kept.webp"])).toEqual({ status: 200, body: { success: true, data: { released: [unused], shown: [logo] } } });
      expect(await d1.bucket.head(unused)).toBeNull();
      expect(await d1.bucket.head(logo)).not.toBeNull();
      expect((await list()).body.data.map((image: { key: string }) => image.key)).toEqual([logo]);
      const logged = await d1.db.select().from(schema.activityLogs);
      expect(logged).toMatchObject([{ action: "media.deleted", actorId: "u1", metadata: JSON.stringify({ count: 1 }) }]);
    } finally {
      await d1.db.delete(schema.stores);
      await d1.db.delete(schema.activityLogs);
    }
  });

  it("are released 1 to 100 at a time, by key", async () => {
    expect((await release([])).status).toBe(400);
    expect((await release(["https://elsewhere.dz/a.webp"])).status).toBe(400);
    const keys = await kept(101);
    expect((await release(keys)).status).toBe(400);
    expect((await release(keys.slice(1))).body.data.released).toHaveLength(100);
    expect((await list()).body.data).toHaveLength(1);
  });

  it("are read with products:read, and deleted with products:manage", async () => {
    const [key] = await kept(1);
    scopes = ["products:read"];
    expect((await list()).status).toBe(200);
    expect((await release([key])).status).toBe(403);
    scopes = ["orders:read"];
    expect((await list()).status).toBe(403);
  });
});

describe("the merchant's order in the library", () => {
  const call = async (method: string, path: string, data?: unknown) => answer(await app.request(`/api/media${path}`, data === undefined ? { method } : json(method, data)));
  const folder = async (name: string) => (await call("POST", "/folders", { name })).body.data as { id: string; name: string };

  beforeEach(async () => {
    await d1.db.delete(schema.mediaFolders);
    await d1.db.delete(schema.activityLogs);
  });

  async function uploaded(more: Record<string, unknown> = {}) {
    const file = webp(512);
    const issued = await answer(await app.request("/api/media/uploads", json("POST", { folder: "products", contentType: "image/webp", bytes: 512, ...more })));
    expect(issued.status).toBe(201);
    await relay(issued.body.data.send, file);
    expect((await complete(issued.body.data.mediaId)).status).toBe(200);
    return issued.body.data.key as string;
  }

  it("keeps an upload's file name and folder, finds it by them, and renames and moves it", async () => {
    const summer = await folder("Summer");
    const key = await uploaded({ name: "Robe_rouge.webp", folderId: summer.id });
    await uploaded();

    const found = await call("GET", `?folder=${summer.id}&search=${encodeURIComponent("rouge robe")}`);
    expect(found.body.data).toMatchObject([{ key, name: "Robe_rouge", folderId: summer.id }]);

    expect(await call("POST", "/rename", { key, name: "Robe d'été" })).toMatchObject({ status: 200, body: { data: { key, name: "Robe d'été", thumbUrl: expect.stringContaining(key) } } });
    expect((await call("GET", `?search=${encodeURIComponent("été")}`)).body.data).toHaveLength(1);
    expect(await call("POST", "/move", { keys: [key], folderId: null })).toEqual({ status: 200, body: { success: true, data: { moved: 1 } } });
    expect((await call("GET", `?folder=${summer.id}`)).body.data).toEqual([]);
    expect((await call("GET", "?folder=products")).body.data).toHaveLength(2);
  });

  it("answers what a merchant can act on", async () => {
    const summer = await folder("Summer");
    const key = await uploaded();
    expect(await call("POST", "/folders", { name: "summer" })).toMatchObject({ status: 409, body: { code: "MEDIA_FOLDER_NAME_TAKEN" } });
    expect(await call("POST", "/folders", { name: "  " })).toMatchObject({ status: 400 });
    expect(await call("PATCH", "/folders/gone", { name: "Winter" })).toMatchObject({ status: 404, body: { code: "MEDIA_FOLDER_NOT_FOUND" } });
    expect(await call("DELETE", "/folders/gone")).toMatchObject({ status: 404, body: { code: "MEDIA_FOLDER_NOT_FOUND" } });
    expect(await call("POST", "/move", { keys: [key], folderId: "gone" })).toMatchObject({ status: 404, body: { code: "MEDIA_FOLDER_NOT_FOUND" } });
    expect(await call("POST", "/uploads", { folder: "products", contentType: "image/webp", bytes: 10, folderId: "gone" })).toMatchObject({ status: 404, body: { code: "MEDIA_FOLDER_NOT_FOUND" } });
    expect(await call("POST", "/rename", { key: "products/none.webp", name: "x" })).toMatchObject({ status: 404, body: { code: "MEDIA_NOT_FOUND" } });
    expect(await call("PATCH", `/folders/${summer.id}`, { name: "Winter" })).toMatchObject({ status: 200, body: { data: { id: summer.id, name: "Winter" } } });
    expect((await call("GET", "/folders")).body).toEqual({ success: true, data: [{ id: summer.id, name: "Winter" }], count: 1 });
  });

  it("deletes a folder, keeps its images, and logs who did", async () => {
    const summer = await folder("Summer");
    const key = await uploaded({ folderId: summer.id });
    expect((await call("DELETE", `/folders/${summer.id}`)).status).toBe(200);
    expect((await call("GET", "")).body.data).toMatchObject([{ key, folderId: null }]);
    expect(await d1.db.select().from(schema.activityLogs)).toMatchObject([{ action: "media.folder_deleted", actorId: "u1", metadata: JSON.stringify({ name: "Summer" }) }]);
  });

  it("says where an image is used", async () => {
    const key = await uploaded();
    const uses = () => call("GET", `/uses?key=${encodeURIComponent(key)}`);
    expect((await uses()).body.data).toEqual({ uses: [], more: false });
    await d1.db.insert(schema.stores).values({ id: "s1", name: "Boutique", logoKey: key, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    try {
      expect((await uses()).body.data).toEqual({ uses: [{ place: "logo", id: null, title: null }], more: false });
    } finally {
      await d1.db.delete(schema.stores);
    }
    expect((await call("GET", "/uses?key=../etc")).status).toBe(400);
  });

  it("is read with products:read, and changed with products:manage", async () => {
    scopes = ["products:read"];
    expect((await call("GET", "/folders")).status).toBe(200);
    expect((await call("GET", "/uses?key=products/a.webp")).status).toBe(200);
    for (const [method, path, data] of [
      ["POST", "/folders", { name: "x" }],
      ["PATCH", "/folders/f", { name: "x" }],
      ["DELETE", "/folders/f", undefined],
      ["POST", "/rename", { key: "products/a.webp", name: "x" }],
      ["POST", "/move", { keys: ["products/a.webp"], folderId: null }],
    ] as const) {
      expect((await call(method, path, data)).status, `${method} ${path}`).toBe(403);
    }
    scopes = ["orders:read"];
    expect((await call("GET", "/folders")).status).toBe(403);
    expect((await call("GET", "/uses?key=products/a.webp")).status).toBe(403);
  });
});

describe("an upload kept on ImageKit", () => {
  it("is ticketed as a signed form the browser posts to ImageKit, then completed", async () => {
    vars = IMAGEKIT_VARS;
    const imagekit = fakeImageKit(IMAGEKIT);
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const origin = url.host === "upload.imagekit.io" ? imagekit.uploadOrigin : imagekit.apiOrigin;
      return imagekit.fetch(new Request(`${origin}${url.pathname}${url.search}`, request));
    });

    const file = png(2048);
    const { mediaId, key, send } = (await answer(await ticket("image/png", file.byteLength))).body.data;
    expect(send).toMatchObject({ kind: "form", url: "https://upload.imagekit.io/api/v2/files/upload", fileField: "file" });
    expect(send.fields).toMatchObject({ folder: `/stores/maysa/products`, useUniqueFileName: "false", overwriteFile: "false" });

    const form = new FormData();
    for (const [name, value] of Object.entries(send.fields as Record<string, string>)) form.set(name, value);
    form.set(send.fileField, new Blob([file as Uint8Array<ArrayBuffer>], { type: "image/png" }), send.fields.fileName);
    const posted = await fetch(send.url, { method: "POST", body: form });
    expect(posted.status).toBe(200);
    const { fileId } = (await posted.json()) as { fileId: string };

    const done = await answer(await complete(mediaId, { hostRef: fileId }));
    expect(done).toMatchObject({ status: 200, body: { data: { key, url: `https://ik.imagekit.io/wocart/stores/maysa/${key}` } } });
    expect(imagekit.files.has(`/stores/maysa/${key}`)).toBe(true);
    expect((await app.request(`/media/${key}`)).status).toBe(404);
  });
});

describe("a store whose media is not configured", () => {
  it("answers MEDIA_NOT_CONFIGURED, never a quiet default", async () => {
    for (const missing of ["MEDIA_HOST", "MEDIA_DELIVERY", "MEDIA_ORIGIN"]) {
      vars = { ...TEST_MEDIA_VARS };
      delete vars[missing];
      expect(await answer(await ticket("image/webp", 100))).toMatchObject({ status: 503, body: { code: "MEDIA_NOT_CONFIGURED" } });
    }
  });
});
