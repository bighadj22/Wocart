/**
 * Members' photos on real D1 and a real bucket: any member sets their own,
 * only an admin another's; what is kept is a prepared square, apart from the
 * merchant's images; the photo it replaces is deleted, an image of the
 * library never is; and a value that is not one of the store's files is
 * never shown.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import type { AppContext, AuthUser } from "@/types";
import { activityLogs, media, userScopes, users } from "@/db/schema";
import { mediaRouter } from "@/endpoints/media/routes";
import teamRoutes from "@/endpoints/team/routes";
import usersRoutes from "@/endpoints/users/routes";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { ADMIN, apiAs, staff } from "@/test-utils/api";
import { countingD1 } from "@/test-utils/counting-d1";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { fakeImages, type FakeImages } from "@/test-utils/images";
import { TEST_MEDIA_VARS, testMedia } from "@/test-utils/media";
import { signIn } from "@/test-utils/sign-in";
import { MEDIA_MAX_BYTES } from "../../../../cod-shared/media/keys";
import profileRoutes from "./routes";

const ORIGIN = TEST_MEDIA_VARS.MEDIA_ORIGIN;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...new Array(60).fill(1)]);
const text = (value: string) => new Uint8Array(new TextEncoder().encode(value));
const WEBP = text("RIFF1234WEBPVP8 a library image");
const AGENT = { ...staff([]), id: "agent" } as AuthUser;
const ROUTERS = { "/api/profile": profileRoutes, "/api/users": usersRoutes, "/api/team": teamRoutes, "/api/media": mediaRouter };

let d1: TestD1;
let images: FakeImages;

beforeAll(async () => {
  d1 = await createTestD1();
}, 120_000);
afterAll(async () => {
  await d1?.dispose();
});
beforeEach(async () => {
  images = fakeImages();
  await d1.db.delete(activityLogs);
  await d1.db.delete(users);
  await d1.db.delete(media);
  for (const { key } of (await d1.bucket.list()).objects) await d1.bucket.delete(key);
  const now = new Date("2026-12-22T09:00:00.000Z");
  await d1.db.insert(users).values([
    { id: ADMIN.id, name: "Admin", email: "admin@example.com", role: "admin", createdAt: now, updatedAt: now },
    { id: "agent", name: "Amine", email: "amine@example.com", role: "staff", createdAt: now, updatedAt: now },
  ]);
});

const env = (extra: Record<string, unknown> = {}) => ({ MEDIA_BUCKET: d1.bucket, IMAGE_TRANSFORM: images.binding, ...extra });
const as = (user: AuthUser, extra?: Record<string, unknown>) => apiAs(d1, user, ROUTERS, env(extra));

async function send(user: AuthUser, path: string, file: Uint8Array<ArrayBuffer>, extra?: Record<string, unknown>) {
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...TEST_MEDIA_VARS, ...env(extra) } as never;
    signIn(c, user);
    await next();
  });
  app.onError(errorHandler);
  for (const [at, router] of Object.entries(ROUTERS)) app.route(at, router);
  const res = await app.request(path, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file });
  return { status: res.status, body: (await res.json()) as any };
}

const imageOf = async (id: string) => (await d1.db.select({ image: users.image }).from(users).where(eq(users.id, id)).get())!.image;
const files = async () => (await d1.bucket.list()).objects.map(({ key }) => key).sort();
const rows = async () => (await d1.db.select({ key: media.key }).from(media)).map(({ key }) => key).sort();
const libraryImage = async () => (await testMedia(d1).store({ folder: "products", contentType: "image/webp", body: WEBP })).key;

describe("a member's own photo", () => {
  it("is set by a member with no permission at all, kept as a still square, apart from the library", async () => {
    const answer = await send(AGENT, "/api/profile/photo", JPEG);
    const key = await imageOf("agent");
    expect(answer).toEqual({ status: 200, body: { success: true, data: { image: `${ORIGIN}/${key}` } } });
    expect(key).toMatch(/^team\/[0-9a-f]{32}\.webp$/);
    expect(images.calls).toEqual([{ width: 512, height: 512, fit: "cover" }]);
    expect(images.outputs).toEqual([{ format: "image/webp", quality: 82, anim: false }]);
    expect(await files()).toEqual([key]);
    expect((await as(ADMIN).get("/api/media")).body.data).toEqual([]);
    const [log] = await d1.db.select().from(activityLogs);
    expect(log).toMatchObject({ action: "user.updated", entityId: "agent", entityLabel: "Amine" });
  });

  it("replaces the one before, whose file is deleted", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    const before = await imageOf("agent");
    await send(AGENT, "/api/profile/photo", JPEG);
    const after = await imageOf("agent");
    expect(after).not.toBe(before);
    expect(await files()).toEqual([after]);
    expect(await rows()).toEqual([after]);
  });

  it("is removed with its file, and removing none is no change", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    expect((await as(AGENT).delete("/api/profile/photo")).body.data).toEqual({ image: null });
    expect(await imageOf("agent")).toBeNull();
    expect(await files()).toEqual([]);
    const logged = (await d1.db.select().from(activityLogs)).length;
    expect((await as(AGENT).delete("/api/profile/photo")).status).toBe(200);
    expect(await d1.db.select().from(activityLogs)).toHaveLength(logged);
  });

  it("leaves one file when two photos arrive at once", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    await Promise.all([1, 2, 3].map(() => send(AGENT, "/api/profile/photo", JPEG)));
    expect(await files()).toEqual([await imageOf("agent")]);
    expect(await rows()).toEqual([await imageOf("agent")]);
  });

  it("refuses what is not a photo, and keeps the photo there was", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    const before = await imageOf("agent");
    const sound = text("OggS and more of it");
    for (const file of [text("<svg onload=alert(1)>"), sound, new Uint8Array(0)]) {
      expect(await send(AGENT, "/api/profile/photo", file)).toMatchObject({ status: 400, body: { code: "INVALID_FILE_TYPE" } });
    }
    const large = new Uint8Array(MEDIA_MAX_BYTES + 1);
    large.set(JPEG);
    expect(await send(AGENT, "/api/profile/photo", large)).toMatchObject({ status: 400, body: { code: "FILE_TOO_LARGE" } });
    images.failures.push("bad");
    expect(await send(AGENT, "/api/profile/photo", JPEG)).toMatchObject({ status: 400, body: { code: "INVALID_FILE_TYPE" } });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    images.failures.push("transient");
    expect((await send(AGENT, "/api/profile/photo", JPEG)).status).toBe(500);
    quiet.mockRestore();
    expect(await imageOf("agent")).toBe(before);
    expect(await files()).toEqual([before]);
  });

  it("is refused, not kept unprepared, by a store that cannot prepare photos", async () => {
    expect(await send(AGENT, "/api/profile/photo", JPEG, { IMAGE_TRANSFORM: undefined })).toMatchObject({ status: 503, body: { code: "MEDIA_NOT_CONFIGURED" } });
    expect(await files()).toEqual([]);
  });
});

describe("another member's photo", () => {
  it("is an admin's to set and to remove, never another member's", async () => {
    const all = { ...staff(["products:read", "products:manage", "team:manage"]), id: "agent" } as AuthUser;
    expect((await send(all, `/api/users/${ADMIN.id}/photo`, JPEG)).status).toBe(403);
    expect((await as(all).put(`/api/users/${ADMIN.id}/photo/library`, { key: await libraryImage() })).status).toBe(403);
    expect((await as(all).delete(`/api/users/${ADMIN.id}/photo`)).status).toBe(403);

    const answer = await send(ADMIN, "/api/users/agent/photo", JPEG);
    expect(answer).toMatchObject({ status: 200, body: { data: { id: "agent", image: `${ORIGIN}/${await imageOf("agent")}` } } });
    expect(answer.body.data).not.toHaveProperty("apiKey");
    expect((await as(ADMIN).delete("/api/users/agent/photo")).body.data.image).toBeNull();
  });

  it("is refused for nobody, and no file is kept", async () => {
    expect((await send(ADMIN, "/api/users/ghost/photo", JPEG)).status).toBe(404);
    expect(await files()).toEqual([]);
  });

  it("keeps no file for a member who was deleted while still signed in", async () => {
    await d1.db.delete(users).where(eq(users.id, "agent"));
    expect((await send(AGENT, "/api/profile/photo", JPEG)).status).toBe(404);
    expect(await files()).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("can be an image of the library, which stays there and cannot be deleted meanwhile", async () => {
    const key = await libraryImage();
    expect((await as(ADMIN).put("/api/users/agent/photo/library", { key })).body.data.image).toBe(`${ORIGIN}/${key}`);
    expect((await as(ADMIN).get(`/api/media/uses?key=${key}`)).body.data.uses).toEqual([{ place: "member", id: "agent", title: "Amine" }]);
    expect((await as(ADMIN).post("/api/media/release", { keys: [key] })).body.data).toMatchObject({ released: [], shown: [key] });
    await send(AGENT, "/api/profile/photo", JPEG);
    expect(await files()).toEqual([key, await imageOf("agent")].sort());
    expect((await as(ADMIN).post("/api/media/release", { keys: [key] })).body.data).toMatchObject({ released: [key] });
  });

  it("is never another member's file, a review's, or one not uploaded", async () => {
    await send(ADMIN, "/api/profile/photo", JPEG);
    const theirs = await imageOf(ADMIN.id);
    for (const key of [theirs, "reviews/r1/p.webp", "products/none.webp"]) {
      expect(await as(ADMIN).put("/api/users/agent/photo/library", { key })).toMatchObject({ status: 409, body: { code: "MEDIA_NOT_READY" } });
    }
    expect((await as(ADMIN).put("/api/users/agent/photo/library", { key: "https://elsewhere.example/a.png" })).status).toBe(400);
    expect(await imageOf("agent")).toBeNull();
  });
});

describe("showing photos", () => {
  it("lists them by member for anyone signed in, and never an address outside the store", async () => {
    await send(ADMIN, "/api/profile/photo", JPEG);
    await d1.db.update(users).set({ image: "https://elsewhere.example/tracker.gif" }).where(eq(users.id, "agent"));
    expect((await as(AGENT).get("/api/team/photos")).body.data).toEqual([{ userId: ADMIN.id, image: `${ORIGIN}/${await imageOf(ADMIN.id)}` }]);
    expect((await as(ADMIN).get("/api/users/agent")).body.data.image).toBeNull();
  });

  it("asks an image host for a small one", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    const imagekit = { MEDIA_HOST: "imagekit", MEDIA_DELIVERY: "imagekit", MEDIA_ORIGIN: "https://ik.imagekit.io/wocart/stores/maysa" };
    expect((await as(AGENT, imagekit).get("/api/team/photos")).body.data[0].image).toBe(`${imagekit.MEDIA_ORIGIN}/${await imageOf("agent")}?tr=w-192,c-at_max,f-auto`);
  });

  it("shows none, and still lists the members, while the store's media is not set up", async () => {
    await send(AGENT, "/api/profile/photo", JPEG);
    const off = as(ADMIN, { MEDIA_DELIVERY: undefined });
    expect((await off.get("/api/team/photos")).body.data).toEqual([]);
    expect((await off.get("/api/users")).body.data.map(({ image }: { image: string | null }) => image)).toEqual([null, null]);
  });
});

describe("the list of members", () => {
  it("reads each one once over the pages, with their permissions, in one query a page", async () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    const more = Array.from({ length: 12 }, (_, i) => `m${String(i).padStart(2, "0")}`);
    for (const id of [...more].reverse()) await d1.db.insert(users).values({ id, name: id, email: `${id}@example.com`, role: "staff", createdAt: now, updatedAt: now });
    await d1.db.insert(userScopes).values([
      { id: "s1", userId: "m03", scope: "products:read", grantedAt: "2026-12-22" },
      { id: "s2", userId: "m03", scope: "orders:read", grantedAt: "2026-12-22" },
    ]);
    const counted = countingD1(d1.raw);
    const seen: Array<{ id: string; scopes: string[] }> = [];
    for (let offset = 0; offset < 14; offset += 5) seen.push(...(await as(ADMIN, { DB: counted.raw }).get(`/api/users?limit=5&offset=${offset}`)).body.data);
    expect(seen.map(({ id }) => id)).toEqual([ADMIN.id, "agent", ...more]);
    expect(seen.find(({ id }) => id === "m03")!.scopes).toEqual(["orders:read", "products:read"]);
    expect(seen.find(({ id }) => id === "m04")!.scopes).toEqual([]);
    expect(seen[0]!.scopes).toEqual(["*"]);
    expect(counted.trips()).toBe(3);
  });
});
