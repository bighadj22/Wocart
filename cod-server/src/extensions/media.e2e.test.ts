/**
 * The Media Library and landing pages through `ctx`, on a real D1 and bucket
 * behind the store's own sign-in: an extension declaring `media` uploads
 * through a relay the platform mounts for it, behind its own permission; it
 * changes a landing page only with `landing_pages:manage`, and only for a
 * member who may too; each change is logged with its key.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { turnOn } from "@/test-utils/extensions";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import { authMiddleware } from "@/middleware/auth";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import * as schema from "@/db/schema";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { ExtensionError, isExtensionError, type ExtensionRoute } from "../../../wocart-extension/src/routes";
import type { UploadFolder } from "../../../wocart-extension/src/media";
import { assertServerExtensions, checkServerExtensions, mountExtensionRoutes, type ServerExtension } from "./slots";
import { extensionsRouter } from "@/endpoints/extensions/routes";

const T = "2026-12-08T08:00:00.000Z";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const words = (text: string) => ({ ar: text, en: text, fr: text });
let d1: TestD1;

const LOOKBOOK = defineExtension({
  key: "lookbook",
  name: "Lookbook",
  version: "1.0.0",
  publisher: "Test",
  platform: ">=10.0.0",
  about: words("Images"),
  permissions: { view: words("See"), edit: words("Edit") },
  scopes: [SCOPES.LANDING_PAGES_MANAGE],
  media: { upload: "edit" },
});

const pages = (ctx: Parameters<ExtensionRoute["handle"]>[1]) => {
  const landingPages = ctx.data?.landingPages;
  if (!landingPages) throw new ExtensionError(403, "NO_LANDING_PAGES", "This member may not read landing pages");
  return landingPages;
};
const changing = <K extends "setImageGap" | "addImage" | "reorderImages" | "removeImage">(ctx: Parameters<ExtensionRoute["handle"]>[1], name: K) => {
  const change = pages(ctx)[name];
  if (!change) throw new ExtensionError(403, "MAY_NOT_CHANGE", "This member may not change landing pages");
  return change;
};

const ROUTES: ExtensionRoute[] = [
  {
    method: "POST",
    path: "/probe",
    permission: "lookbook:edit",
    handle: async (_request, ctx) => {
      try {
        await ctx.media!.requestUpload({ folder: "landing", contentType: "application/pdf", bytes: 10 });
        return { body: null };
      } catch (error) {
        return { body: { extensionError: isExtensionError(error), status: (error as ExtensionError).status, code: (error as ExtensionError).code } };
      }
    },
  },
  { method: "GET", path: "/reach", permission: "lookbook:view", handle: (_request, ctx) => ({ body: { media: "media" in ctx, pages: !!ctx.data?.landingPages, change: typeof ctx.data?.landingPages?.setImageGap } }) },
  { method: "GET", path: "/images", permission: "lookbook:view", handle: async (request, ctx) => ({ body: await ctx.media!.list({ folder: (request.query.folder ?? "products") as UploadFolder }) }) },
  { method: "POST", path: "/uploads", permission: "lookbook:edit", body: "json", handle: async (request, ctx) => ({ status: 201, body: await ctx.media!.requestUpload(request.body as never) }) },
  { method: "POST", path: "/uploads/:id/complete", permission: "lookbook:edit", body: "json", handle: async (request, ctx) => ({ body: await ctx.media!.completeUpload(request.params.id!, request.body as never) }) },
  {
    method: "GET",
    path: "/pages/:id",
    permission: "lookbook:view",
    handle: async (request, ctx) => {
      const page = await pages(ctx).get(request.params.id!);
      if (!page) throw new ExtensionError(404, "LANDING_PAGE_NOT_FOUND", "Landing page not found");
      return { body: page };
    },
  },
  { method: "PATCH", path: "/pages/:id", permission: "lookbook:edit", body: "json", handle: async (request, ctx) => ({ body: await changing(ctx, "setImageGap")(request.params.id!, (request.body as { gap: number }).gap) }) },
  { method: "POST", path: "/pages/:id/images", permission: "lookbook:edit", body: "json", handle: async (request, ctx) => ({ status: 201, body: await changing(ctx, "addImage")(request.params.id!, request.body as never) }) },
  { method: "PUT", path: "/pages/:id/order", permission: "lookbook:edit", body: "json", handle: async (request, ctx) => ({ body: await changing(ctx, "reorderImages")(request.params.id!, (request.body as { ids: string[] }).ids) }) },
  { method: "DELETE", path: "/pages/:id/images/:imageId", permission: "lookbook:edit", handle: async (request, ctx) => ({ body: await changing(ctx, "removeImage")(request.params.id!, request.params.imageId!) }) },
];

const members = {
  viewer: ["lookbook:view"],
  editor: ["lookbook:view", "lookbook:edit"],
  designer: ["lookbook:view", "lookbook:edit", "landing_pages:read", "landing_pages:manage"],
  reader: ["lookbook:view", "lookbook:edit", "landing_pages:read"],
} as const;
type Member = keyof typeof members;

function store(extension: ServerExtension = { passport: LOOKBOOK, routes: ROUTES }, env: Record<string, unknown> = {}) {
  assertServerExtensions([extension]);
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, MEDIA_BUCKET: d1.bucket, BETTER_AUTH_URL: "https://admin.amel.shop", WORKER_SELF_URL: "https://api.amel.shop", ...TEST_MEDIA_VARS, ...env } as never;
    await next();
  });
  app.use("/api/*", authMiddleware);
  app.onError(errorHandler);
  mountExtensionRoutes(app, [extension]);
  return async (as: Member, method: string, path: string, body?: unknown) => {
    const isBytes = body instanceof Uint8Array;
    const res = await app.request(path.startsWith("/api/") ? path : `/api/ext/lookbook${path}`, {
      method,
      headers: { "X-API-Key": `key_${as}`, "Content-Type": isBytes ? "image/png" : "application/json" },
      ...(body === undefined ? {} : { body: isBytes ? body : JSON.stringify(body) }),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed };
  };
}

async function upload(call: ReturnType<typeof store>, folder: UploadFolder = "landing") {
  const ticket = await call("editor", "POST", "/uploads", { contentType: "image/png", bytes: PNG.byteLength, folder });
  expect(ticket.status).toBe(201);
  const { mediaId, key, send } = ticket.body;
  expect(send).toMatchObject({ kind: "relay", method: "PUT", url: `/api/ext/lookbook/media/uploads/${mediaId}/content` });
  expect((await call("editor", "PUT", send.url, PNG)).status).toBe(200);
  const done = await call("editor", "POST", `/uploads/${mediaId}/complete`, { width: 1200, height: 800 });
  expect(done.status).toBe(200);
  return { mediaId: mediaId as string, key: key as string, image: done.body };
}

beforeAll(async () => {
  d1 = await createTestD1();
  await turnOn(d1.raw, { passport: LOOKBOOK });
  await d1.db.insert(schema.stores).values({ id: "s1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values(
    Object.keys(members).map((name) => ({ id: `u-${name}`, name, email: `${name}@amel.shop`, role: "staff" as const, status: "active" as const, apiKey: `key_${name}` })),
  );
  await d1.db.insert(schema.userScopes).values(
    Object.entries(members).flatMap(([name, scopes]) => scopes.map((scope) => ({ id: `u-${name}-${scope}`, userId: `u-${name}`, scope, grantedBy: "u-owner", grantedAt: T }))),
  );
  await d1.db.insert(schema.products).values({
    id: "p1", name: "Robe kabyle", handle: "robe-kabyle", price: 5000, hasVariants: false, inventory: 10, trackInventory: true, lowStockThreshold: 2,
    status: "ACTIVE", visibility: true, showInStore: true, createdAt: T, updatedAt: T,
  });
}, 120_000);
afterAll(async () => d1?.dispose());

beforeEach(async () => {
  await d1.raw.prepare("DELETE FROM landing_page_images").run();
  await d1.raw.prepare("DELETE FROM landing_pages").run();
  await d1.raw.prepare("DELETE FROM activity_logs").run();
  await d1.raw
    .prepare(`INSERT INTO landing_pages (id, slug, name, product_id, status, created_at, updated_at) VALUES ('lp1', 'robe-ete', 'Robe été', 'p1', 'draft', '${T}', '${T}'), ('lp-old', 'robe-hiver', 'Robe hiver', 'p1', 'archived', '${T}', '${T}')`)
    .run();
});

describe("the Media Library through ctx", () => {
  it("uploads through the relay the platform mounts for the extension, into the store's bucket, and lists newest first by folder", async () => {
    const call = store();
    const first = await upload(call);
    const second = await upload(call);
    expect(new Uint8Array(await (await d1.bucket.get(second.key))!.arrayBuffer())).toEqual(PNG);
    expect(second.image).toMatchObject({ key: second.key, width: 1200, height: 800 });
    const listed = await call("viewer", "GET", "/images?folder=landing");
    expect(listed.body.items.map((item: { key: string }) => item.key)).toEqual([second.key, first.key]);
    expect((await call("viewer", "GET", "/images?folder=products")).body.items).toEqual([]);
  });

  it("relays only for a member holding the extension's upload permission", async () => {
    const call = store();
    const ticket = await call("editor", "POST", "/uploads", { contentType: "image/png", bytes: PNG.byteLength, folder: "landing" });
    expect((await call("viewer", "PUT", ticket.body.send.url, PNG)).status).toBe(403);
    expect((await call("designer", "PUT", ticket.body.send.url, PNG)).status).toBe(200);
  });

  it("refuses as the dashboard does, as an ExtensionError the extension can act on: a type, a size, a folder, an unknown upload", async () => {
    const call = store();
    expect(await call("editor", "POST", "/uploads", { contentType: "application/pdf", bytes: 10, folder: "landing" })).toMatchObject({ status: 400, body: { code: "INVALID_FILE_TYPE", category: "VALIDATION" } });
    expect(await call("editor", "POST", "/uploads", { contentType: "image/png", bytes: 11 * 1024 * 1024, folder: "landing" })).toMatchObject({ status: 400, body: { code: "FILE_TOO_LARGE" } });
    expect(await call("editor", "POST", "/uploads", { contentType: "image/png", bytes: 10, folder: "reviews" })).toMatchObject({ status: 400, body: { code: "VALIDATION_FAILED" } });
    expect(await call("editor", "POST", "/uploads/nope/complete", {})).toMatchObject({ status: 404, body: { code: "MEDIA_UPLOAD_UNKNOWN" } });
  });

  it("hands the extension's own code a refusal it can act on: an ExtensionError with the platform's code", async () => {
    const call = store();
    expect((await call("editor", "POST", "/probe")).body).toEqual({ extensionError: true, status: 400, code: "INVALID_FILE_TYPE" });
  });

  it("answers a host that is not set up as the platform does, never as the extension failing", async () => {
    const call = store(undefined, { MEDIA_BUCKET: undefined });
    expect(await call("editor", "POST", "/uploads", { contentType: "image/png", bytes: 10, folder: "landing" })).toMatchObject({ status: 503, body: { code: "MEDIA_NOT_CONFIGURED" } });
  });

  it("is listed as built in with the permission its uploads need, and as none without media", async () => {
    const accessOf = async (passport: typeof LOOKBOOK) =>
      ((await (await extensionsRouter([{ passport, routes: [] }]).request("/", {}, { DB: d1.raw })).json()) as { data: { access: { media: unknown } }[] }).data[0]!.access.media;
    expect(await accessOf(LOOKBOOK)).toEqual({ upload: "lookbook:edit" });
    const { media: _media, ...plain } = LOOKBOOK;
    expect(await accessOf(plain)).toBeNull();
  });

  it("is absent from ctx when the passport does not declare media, and no relay is mounted", async () => {
    const { media: _media, ...plain } = LOOKBOOK;
    const call = store({ passport: plain, routes: ROUTES.filter((route) => route.path === "/reach") });
    expect((await call("editor", "GET", "/reach")).body.media).toBe(false);
    expect((await call("editor", "PUT", "/media/uploads/m1/content", PNG)).status).toBe(404);
  });
});

describe("landing pages through ctx", () => {
  it("are read as a designer composes them; an archived or unknown one is not there", async () => {
    const call = store();
    expect((await call("reader", "GET", "/pages/lp1")).body).toEqual({ id: "lp1", slug: "robe-ete", name: "Robe été", status: "draft", path: "/lp/robe-ete", imageGap: 0, images: [] });
    expect(await call("reader", "GET", "/pages/lp-old")).toMatchObject({ status: 404, body: { code: "LANDING_PAGE_NOT_FOUND" } });
    expect(await call("reader", "GET", "/pages/missing")).toMatchObject({ status: 404 });
  });

  it("are changed only for a member who may manage landing pages, and read only with landing_pages:read", async () => {
    const call = store();
    expect((await call("reader", "GET", "/reach")).body).toEqual({ media: true, pages: true, change: "undefined" });
    expect((await call("designer", "GET", "/reach")).body).toEqual({ media: true, pages: true, change: "function" });
    expect((await call("editor", "GET", "/reach")).body).toEqual({ media: true, pages: false, change: "undefined" });
    expect(await call("reader", "PATCH", "/pages/lp1", { gap: 12 })).toMatchObject({ status: 403, body: { code: "MAY_NOT_CHANGE" } });
  });

  it("get their images added, reordered and removed, their spacing set, each change logged with the extension's key", async () => {
    const call = store();
    const a = await upload(call);
    const b = await upload(call);
    expect((await call("designer", "POST", "/pages/lp1/images", { mediaKey: a.key, altText: "Face" })).status).toBe(201);
    const added = await call("designer", "POST", "/pages/lp1/images", { mediaKey: b.key, position: 1 });
    expect(added.body.images.map((image: { key: string; position: number }) => [image.key, image.position])).toEqual([[b.key, 1], [a.key, 2]]);
    expect(added.body.images[1]).toMatchObject({ altText: "Face", width: 1200, height: 800, source: "upload" });
    const ids = added.body.images.map((image: { id: string }) => image.id);
    const reordered = await call("designer", "PUT", "/pages/lp1/order", { ids: [...ids].reverse() });
    expect(reordered.body.images.map((image: { key: string }) => image.key)).toEqual([a.key, b.key]);
    expect((await call("designer", "PATCH", "/pages/lp1", { gap: 24 })).body.imageGap).toBe(24);
    const removed = await call("designer", "DELETE", `/pages/lp1/images/${ids[0]}`);
    expect(removed.body.images.map((image: { key: string }) => image.key)).toEqual([a.key]);
    expect(await d1.bucket.get(b.key)).toBeNull();
    const logged = await d1.raw.prepare("SELECT actor_id, action, entity_id, metadata FROM activity_logs ORDER BY rowid").all<{ actor_id: string; action: string; entity_id: string; metadata: string }>();
    expect(logged.results.map((row) => [row.actor_id, row.action, row.entity_id, JSON.parse(row.metadata)])).toEqual([
      ["u-designer", "landing_page.updated", "lp1", { changed: "images", extension: "lookbook" }],
      ["u-designer", "landing_page.updated", "lp1", { changed: "images", extension: "lookbook" }],
      ["u-designer", "landing_page.updated", "lp1", { changed: "images", extension: "lookbook" }],
      ["u-designer", "landing_page.updated", "lp1", { changed: "image_gap", extension: "lookbook" }],
      ["u-designer", "landing_page.updated", "lp1", { changed: "images", extension: "lookbook" }],
    ]);
  });

  it("refuse an image that is not a ready file, an order that does not name each image once, a gap out of range, an unknown image", async () => {
    const call = store();
    const a = await upload(call);
    expect(await call("designer", "POST", "/pages/lp1/images", { mediaKey: "landing/never-uploaded.png" })).toMatchObject({ status: 409, body: { code: "MEDIA_NOT_READY" } });
    const added = await call("designer", "POST", "/pages/lp1/images", { mediaKey: a.key });
    const id = added.body.images[0].id;
    expect(await call("designer", "PUT", "/pages/lp1/order", { ids: [id, id] })).toMatchObject({ status: 409, body: { code: "LANDING_IMAGES_CHANGED" } });
    expect(await call("designer", "PATCH", "/pages/lp1", { gap: 201 })).toMatchObject({ status: 400, body: { code: "EXTENSION_INVALID_QUERY" } });
    expect(await call("designer", "DELETE", "/pages/lp1/images/nope")).toMatchObject({ status: 404, body: { code: "LANDING_IMAGE_NOT_FOUND" } });
    expect(await call("designer", "PATCH", "/pages/lp-old", { gap: 5 })).toMatchObject({ status: 404, body: { code: "LANDING_PAGE_NOT_FOUND" } });
    expect((await d1.raw.prepare("SELECT image_gap FROM landing_pages WHERE id = 'lp-old'").first<{ image_gap: number }>())!.image_gap).toBe(0);
  });
});

describe("a passport's media", () => {
  it("must upload behind one of its own permissions, and leaves the relay's path to the platform", () => {
    expect(checkServerExtensions([{ passport: { ...LOOKBOOK, media: { upload: "publish" } } as never }])).toEqual([
      'Extension "lookbook": its media uploads behind "publish", which is not one of its permissions',
    ]);
    expect(checkServerExtensions([{ passport: { ...LOOKBOOK, media: true } as never }])).toEqual(['Extension "lookbook": its media is { upload: "<one of its permissions>" }']);
    expect(checkServerExtensions([{ passport: LOOKBOOK, routes: [{ method: "PUT", path: "/media/uploads/:upload/content", permission: "lookbook:edit", body: "bytes", handle: () => ({ body: null }) }] }])).toEqual([
      'Extension "lookbook", PUT /media/uploads/:id/content: the platform mounts this route for an extension that declares media; choose another path',
    ]);
  });
});
