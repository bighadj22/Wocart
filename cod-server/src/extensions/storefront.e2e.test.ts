/**
 * An extension's storefront blocks over HTTP, on real D1: what it describes
 * reaches the theme only after the store checked it, a shopper's call only
 * reads the store, an order is proved before the action runs, and whatever
 * an extension does wrong costs the shopper that block and nothing else.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import * as schema from "@/db/schema";
import { extensionBlocksRouter } from "@/endpoints/store/extension-blocks";
import { extensionsRouter } from "@/endpoints/extensions/routes";
import { errorHandler } from "@/middleware/error";
import { storeAuthMiddleware } from "@/middleware/storeAuth";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { turnOn } from "@/test-utils/extensions";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { decideExtension } from "../../../cod-shared/extensions/state";
import type { ExtensionContext } from "../../../wocart-extension/src/context";
import type { ActionRequest, BlockNode, BlockRequest } from "../../../wocart-extension/src/storefront";
import { builtExtension } from "./gate";
import { checkServerExtensions, type ServerExtension } from "./slots";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const T = "2026-12-08T08:00:00.000Z";
const SECRET = "tok_live_9f8e7d6c5b4a";

let d1: TestD1;
let limiter: { limit: (input: { key: string }) => Promise<{ success: boolean }> } | undefined;
let render: (request: BlockRequest, ctx: ExtensionContext) => unknown;
let act: (request: ActionRequest, ctx: ExtensionContext) => unknown;

const LOYALTY: ServerExtension = {
  passport: defineExtension({
    key: "loyalty", name: "Loyalty", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Points"),
    permissions: { edit: words("Edit") }, scopes: ["orders:update", "customers:read", "landing_pages:manage"], secrets: { TOKEN: words("Token") },
    storage: { points: { indexes: ["customer"] } }, media: { upload: "edit" }, storeDb: true,
  }),
  storefront: {
    points: {
      label: words("Points"),
      about: words("What a customer has"),
      render: (request, ctx) => render(request, ctx) as BlockNode[],
      actions: {
        check: { proof: "order", fields: { note: { type: "text", maxLength: 10 } }, run: (request, ctx) => act(request, ctx) as BlockNode[] },
        join: { fields: { mail: { type: "email", required: true }, phone: { type: "phone" }, size: { type: "number" } }, run: (request, ctx) => act(request, ctx) as BlockNode[] },
      },
    },
    sizes: { label: words("Size guide"), needs: "product", render: (request, ctx) => render(request, ctx) as BlockNode[] },
  },
};
const QUIET: ServerExtension = { passport: defineExtension({ key: "quiet", name: "Quiet", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Nothing"), permissions: {} }) };
const TRUSTED = new Map([["loyalty", { name: "loyalty", version: "1.0.0", source: "folder", trusted: true } as never]]);
const built = new Map([LOYALTY, QUIET].map((extension) => [extension.passport.key, builtExtension(extension, TRUSTED.get(extension.passport.key))]));

const env = () => ({ DB: d1.raw, STORE_API_KEY: "unused", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.shop.dz", REVIEW_RATE_LIMITER: limiter, EXT_LOYALTY__TOKEN: SECRET }) as never;

function app(signedIn = true) {
  const router = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  if (signedIn) router.use("*", async (c, next) => (c.set("storeId", "s1"), await next()));
  else router.use("/store/*", storeAuthMiddleware);
  router.onError(errorHandler);
  router.route("/store/extension-blocks", extensionBlocksRouter(built));
  return router;
}
const read = async (path: string) => {
  const response = await app().request(`/store/extension-blocks/${path}`, {}, env());
  return { status: response.status, language: response.headers.get("Content-Language"), body: (await response.json()) as { data: { nodes: BlockNode[] } } };
};
const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
  const response = await app().request(`/store/extension-blocks/${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, env());
  return { status: response.status, body: (await response.json()) as { data?: { nodes: BlockNode[] }; code?: string; context?: Record<string, unknown>; error?: string } };
};
const PROOF = { orderNumber: "ORD-20261208-0001", phone: "+213 551 23 45 67" };
const errors: string[] = [];

beforeAll(async () => {
  d1 = await createTestD1();
  const { db, raw } = d1;
  await raw.prepare("INSERT INTO stores (id, name, lang, created_at, updated_at) VALUES ('s1', 'Maison', 'ar', ?1, ?1)").bind(T).run();
  await raw.prepare("INSERT INTO store_locales (store_id, locale, published, created_at) VALUES ('s1', 'fr', 1, ?1)").bind(T).run();
  await db.insert(schema.customers).values([{ id: "c1", name: "Karim", phone: "0551234567", wilaya: "Alger", createdAt: T }]);
  const product = { price: 2500, sku: "", hasVariants: false, inventory: 5, trackInventory: true, visibility: true, showInStore: true, status: "ACTIVE" as const, createdAt: T, updatedAt: T };
  await db.insert(schema.products).values([
    { ...product, id: "robe", name: "Robe", handle: "robe", sku: "A", tags: JSON.stringify(["été", 5]) },
    { ...product, id: "draft", name: "Draft", handle: "draft", sku: "B", status: "DRAFT" },
    { ...product, id: "hidden", name: "Hidden", handle: "hidden", sku: "C", visibility: false },
    { ...product, id: "messy", name: "Messy", handle: "messy", sku: "D", tags: "not json" },
  ]);
  await db.insert(schema.orders).values({ id: "o1", orderNumber: "ORD-20261208-0001", customerId: "c1", customerName: "Karim", phone: "0551234567", address: "-", price: 1, deliveryFee: 0, codAmount: 1, status: "new", createdAt: T, updatedAt: T } as never);
  await turnOn(d1.raw, LOYALTY, QUIET);
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

beforeEach(() => {
  limiter = undefined;
  render = () => [{ type: "text", text: "Hello" }];
  act = () => [{ type: "notice", text: "Done", tone: "success" }];
  errors.length = 0;
  vi.spyOn(console, "error").mockImplementation((...parts) => void errors.push(parts.join(" ")));
});
afterEach(() => vi.restoreAllMocks());

describe("a block on a page", () => {
  it("is described in the page's language, with the product the page shows", async () => {
    render = ({ locale, product }) => [{ type: "text", text: JSON.stringify({ locale, product }) }];
    const seen = async (query: string) => JSON.parse(((await read(`loyalty/points${query}`)).body.data.nodes[0] as { text: string }).text);
    expect(await seen("?locale=fr&product=robe")).toEqual({ locale: "fr", product: { id: "robe", name: "Robe", handle: "robe", categoryId: null, tags: ["été"] } });
    expect(await seen("?locale=de")).toEqual({ locale: "ar", product: null });
    expect((await seen("?product=messy")).product.tags).toEqual([]);
    for (const id of ["draft", "hidden", "missing"]) expect((await seen(`?product=${id}`)).product, id).toBeNull();
    expect((await read("loyalty/points?locale=fr")).language).toBe("fr");
  });

  it("hands the theme a form with every field it draws, the proof's first", async () => {
    render = () => [{ type: "form", action: "check", labels: { orderNumber: "Order", phone: "Phone", note: "Note" }, submit: "See" }];
    expect((await read("loyalty/points")).body.data.nodes).toEqual([
      {
        type: "form", action: "check", submit: "See",
        fields: [
          { name: "orderNumber", label: "Order", type: "text", required: true, maxLength: 64 },
          { name: "phone", label: "Phone", type: "phone", required: true, maxLength: 40 },
          { name: "note", label: "Note", type: "text", required: false, maxLength: 10 },
        ],
      },
    ]);
  });

  it("shows nothing when it needs a product and the page has none", async () => {
    expect((await read("loyalty/sizes")).body.data.nodes).toEqual([]);
    expect((await read("loyalty/sizes?product=draft")).body.data.nodes).toEqual([]);
    expect((await read("loyalty/sizes?product=robe")).body.data.nodes).toHaveLength(1);
  });

  it("shows nothing, and the page is served, when it is unknown, throws, is slow, or describes what a theme must not draw", async () => {
    for (const path of ["nobody/points", "loyalty/nothing", "quiet/points", "loyalty/constructor"]) expect(await read(path), path).toMatchObject({ status: 200, body: { data: { nodes: [] } } });
    for (const bad of [
      () => { throw new Error(`refused with ${SECRET}`); },
      () => "<script>alert(1)</script>",
      () => [{ type: "html", html: "<img src=x onerror=alert(1)>" }],
      () => [{ type: "link", label: "x", href: "javascript:alert(1)" }],
      () => [{ type: "image", alt: "", image: { key: "x", url: "https://evil.dz/pixel", width: 1, height: 1 } }],
      () => [{ type: "text", text: "fine" }, { type: "text", text: "x", onclick: "alert(1)" }],
    ]) {
      render = bad;
      expect(await read("loyalty/points")).toMatchObject({ status: 200, body: { data: { nodes: [] } } });
    }
    expect(errors).toHaveLength(6);
    expect(errors.join("\n")).not.toContain(SECRET);
    render = () => null;
    expect((await read("loyalty/points")).body.data.nodes).toEqual([]);
  });

  it("is given up on after three seconds", async () => {
    render = () => new Promise(() => undefined);
    const start = Date.now();
    expect(await read("loyalty/points")).toMatchObject({ status: 200, body: { data: { nodes: [] } } });
    expect(Date.now() - start).toBeGreaterThanOrEqual(2900);
    expect(Date.now() - start).toBeLessThan(6000);
  });

  it("is stopped when it makes too many trips to the database", async () => {
    render = async (_request, ctx) => {
      for (let i = 0; i < 100; i++) await ctx.storage!.collection("points").get(`p${i}`);
      return [{ type: "text", text: "all" }];
    };
    expect((await read("loyalty/points")).body.data.nodes).toEqual([]);
    expect(errors.join()).toContain("more than 30 trips");
  });

  it("needs the store's own key", async () => {
    const response = await app(false).request("/store/extension-blocks/loyalty/points", {}, env());
    expect(response.status).toBe(401);
  });
});

describe("what a shopper's call may do", () => {
  it("is read the store and keep the extension's own data, never change the store", async () => {
    let seen: Record<string, unknown> = {};
    act = async (_request, ctx) => {
      await ctx.storage!.collection("points").put("c1", { customer: "c1" });
      seen = { member: ctx.member, scopes: [...ctx.scopes].sort(), db: ctx.db, media: ctx.media, setStatus: ctx.data?.orders?.setStatus, get: typeof ctx.data?.orders?.get, pages: Object.keys(ctx.data?.landingPages ?? {}).sort(), secret: ctx.secret!("TOKEN") === SECRET };
      return [];
    };
    expect((await post("loyalty/points/check", { fields: PROOF })).status).toBe(200);
    expect(seen).toMatchObject({ member: null, scopes: ["customers:read", "landing_pages:read", "orders:read"], db: undefined, media: undefined, setStatus: undefined, get: "function", secret: true });
    expect(seen.pages).not.toEqual(expect.arrayContaining(["create"]));
    expect((seen.pages as string[]).filter((name) => /create|update|publish|delete|remove|set/i.test(name))).toEqual([]);
    expect(await d1.raw.prepare("SELECT COUNT(*) AS n FROM extension_data WHERE extension_key = 'loyalty'").first()).toEqual({ n: 1 });
  });
});

describe("a form a shopper posts", () => {
  it("runs with the shopper's own order once its number and phone match", async () => {
    let seen: ActionRequest | null = null;
    act = (request) => ((seen = request), [{ type: "text", text: "120 points" }]);
    const answer = await post("loyalty/points/check?locale=fr", { product: "robe", fields: { orderNumber: " ord-20261208-0001 ", phone: PROOF.phone, note: "" } });
    expect(answer).toMatchObject({ status: 200, body: { data: { nodes: [{ type: "text", text: "120 points" }] } } });
    expect(seen).toMatchObject({ locale: "fr", product: { id: "robe" }, order: { id: "o1", number: "ORD-20261208-0001", customerId: "c1" }, fields: { phone: "0551234567", note: "" } });
  });

  it("never runs, and never says which was wrong, when they do not", async () => {
    const ran = vi.fn(() => []);
    act = ran;
    const phone = await post("loyalty/points/check", { fields: { ...PROOF, phone: "0551234568" } });
    const number = await post("loyalty/points/check", { fields: { ...PROOF, orderNumber: "ORD-20261208-0002" } });
    expect(phone.status).toBe(404);
    expect(phone.body.code).toBe("ORDER_NOT_FOUND");
    expect({ ...number.body, context: null }).toEqual({ ...phone.body, context: null });
    expect(ran).not.toHaveBeenCalled();
  });

  it("is refused field by field before anything runs", async () => {
    const ran = vi.fn(() => []);
    act = ran;
    const problems = async (path: string, fields: Record<string, string>) => {
      const answer = await post(path, { fields });
      expect(answer.status).toBe(400);
      return Object.fromEntries((answer.body.context!.fields as { path: string; code: string; message: string }[]).map(({ path, code, message }) => [path, (expect(message).toBeTruthy(), code)]));
    };
    expect(await problems("loyalty/points/check", {})).toEqual({ orderNumber: "missing", phone: "missing" });
    expect(await problems("loyalty/points/check", { ...PROOF, note: "x".repeat(11), extra: "1" })).toEqual({ note: "too_long", extra: "unknown" });
    expect(await problems("loyalty/points/join", { mail: "not a mail", phone: "12", size: "1e9" })).toEqual({ mail: "invalid", phone: "invalid", size: "invalid" });
    expect((await post("loyalty/points/join", { fields: { mail: 5 } })).status).toBe(400);
    expect((await post("loyalty/points/join", { fields: { mail: "a@b.dz" }, price: 1 })).status).toBe(400);
    expect((await post("loyalty/points/join", { fields: { mail: `${"a".repeat(1001)}@b.dz` } })).status).toBe(400);
    expect(ran).not.toHaveBeenCalled();
    expect((await post("loyalty/points/join", { fields: { mail: "a@b.dz", size: "-3.5" } })).status).toBe(200);
  });

  it("is limited per shopper, and tries at an order are counted with every other look-up of it", async () => {
    const keys: string[] = [];
    limiter = { limit: async ({ key }) => (keys.push(key), { success: true }) };
    await post("loyalty/points/check", { fields: PROOF }, { "x-forwarded-for": "41.1.1.1, 10.0.0.1" });
    expect(keys).toEqual(["ext:loyalty:41.1.1.1", "order-status:ORD-20261208-0001", "order-status-ip:41.1.1.1"]);
    const ran = vi.fn(() => []);
    act = ran;
    limiter = { limit: async ({ key }) => ({ success: !key.startsWith("ext:") }) };
    expect(await post("loyalty/points/join", { fields: { mail: "a@b.dz" } }, { "x-forwarded-for": "41.1.1.1" })).toMatchObject({ status: 422, body: { code: "EXTENSION_RATE_LIMITED", context: { windowSeconds: 60 } } });
    limiter = { limit: async ({ key }) => ({ success: !key.startsWith("order-status:") }) };
    expect(await post("loyalty/points/check", { fields: PROOF })).toMatchObject({ status: 422, body: { code: "ORDER_LOOKUP_RATE_LIMITED" } });
    expect(ran).not.toHaveBeenCalled();
    limiter = { limit: async () => Promise.reject(new Error("down")) };
    expect((await post("loyalty/points/check", { fields: PROOF })).status).toBe(200);
  });

  it("answers that there is no such block for any name that is not one of its actions", async () => {
    for (const path of ["loyalty/points/steal", "loyalty/sizes/check", "nobody/points/check", "loyalty/points/constructor"]) expect(await post(path, { fields: {} }), path).toMatchObject({ status: 404, body: { code: "EXTENSION_BLOCK_NOT_FOUND" } });
  });

  it("tells the shopper only that it failed", async () => {
    act = () => { throw new Error(`refused with ${SECRET}`); };
    const answer = await post("loyalty/points/check", { fields: PROOF });
    expect(answer).toMatchObject({ status: 500, body: { error: "The extension failed", code: "EXTENSION_FAILED" } });
    expect(JSON.stringify(answer.body) + errors.join()).not.toContain(SECRET);
    act = () => [{ type: "html", html: "x" }];
    expect(await post("loyalty/points/check", { fields: PROOF })).toMatchObject({ status: 500, body: { error: "The extension failed" } });
  });
});

describe("an extension that is off", () => {
  it("shows no block, takes no form, and is not offered to the theme's editor", async () => {
    const list = async () => {
      const router = new OpenAPIHono<AppContext>();
      router.use("*", async (c, next) => (c.set("user", { id: "u", role: "admin", scopes: [] } as never), await next()));
      router.route("/api/extensions", extensionsRouter([LOYALTY, QUIET], TRUSTED));
      return ((await (await router.request("/api/extensions/blocks", { headers: { "x-api-key": "k" } }, env())).json()) as { data: unknown }).data;
    };
    expect(await list()).toEqual([
      { block: "loyalty/points", extension: "Loyalty", label: words("Points"), about: words("What a customer has"), needsProduct: false },
      { block: "loyalty/sizes", extension: "Loyalty", label: words("Size guide"), about: null, needsProduct: true },
    ]);
    await decideExtension(d1.raw, { key: "loyalty", enabled: false, agreed: [], changedBy: "u-owner", at: new Date() });
    const ran = vi.fn(() => []);
    render = act = ran;
    expect((await read("loyalty/points")).body.data.nodes).toEqual([]);
    expect(await post("loyalty/points/check", { fields: PROOF })).toMatchObject({ status: 409, body: { code: "EXTENSION_OFF" } });
    expect(await list()).toEqual([]);
    expect(ran).not.toHaveBeenCalled();
  });
});

describe("what the owner agrees to", () => {
  it("includes that it answers shoppers, only when it has a block", () => {
    expect(built.get("loyalty")!.grants).toContain("storefront");
    expect(built.get("quiet")!.grants).toEqual([]);
    expect(builtExtension({ ...QUIET, storefront: {} }).grants).toEqual([]);
  });

  it("never starts with a block the contract refuses", () => {
    expect(checkServerExtensions([{ ...QUIET, storefront: { Bad: { label: words("x"), render: () => null } } }]).join()).toContain('Extension "quiet": its storefront block "Bad" must be named');
  });
});
