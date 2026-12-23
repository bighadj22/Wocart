/**
 * The extension slots on the server, on real D1 behind the deployed sign-in
 * check: with no extension nothing changes; an extension's routes answer only
 * under `/api/ext/<key>/`, only to a signed-in member holding the permission
 * they require; and a route that requires no permission, or one the
 * extension may not use, is refused before the server starts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { authMiddleware } from "@/middleware/auth";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import * as schema from "@/db/schema";
import type { RouteDefinition } from "@/lib/route-builder";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { EXTENSIONS, PERMISSIONS } from "./index";
import { assertServerExtensions, checkExtensionRoutes, checkServerExtensions, mountExtensionRoutes, permissionCatalog, type ServerExtension } from "./slots";
import { extensionsRouter } from "@/endpoints/extensions/routes";
import { turnOn } from "@/test-utils/extensions";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const T = "2026-12-07T08:00:00.000Z";

const passport = defineExtension({
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports"), export: words("Export the reports") },
});

const summary: RouteDefinition = {
  method: "get",
  path: "/summary",
  auth: { scope: "sales-reports:view" },
  responses: { 200: { description: "The summary", content: { "application/json": { schema: z.object({ total: z.number() }) } } } },
  handler: (c) => c.json({ total: 42 }, 200),
};

const reports: ServerExtension = { passport, internalRoutes: [summary] };
const withRoute = (route: Partial<RouteDefinition>): ServerExtension => ({ passport, internalRoutes: [{ ...summary, ...route } as RouteDefinition] });

let d1: TestD1;

function store(extensions: readonly ServerExtension[]) {
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: d1.raw } as never;
    await next();
  });
  app.use("/api/*", authMiddleware);
  app.onError(errorHandler);
  mountExtensionRoutes(app, extensions);
  return app;
}

const get = async (app: OpenAPIHono<AppContext>, path: string, key?: string) => {
  const res = await app.request(path, key ? { headers: { "X-API-Key": key } } : {});
  const text = await res.text();
  return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
};

beforeAll(async () => {
  d1 = await createTestD1();
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
    { id: "u-nour", name: "Nour", email: "nour@shop.dz", role: "staff", status: "active", apiKey: "cod_nour" },
  ]);
  await d1.db.insert(schema.userScopes).values([
    { id: "s-lina", userId: "u-lina", scope: "sales-reports:view", grantedBy: "u-owner", grantedAt: T },
    { id: "s-nour", userId: "u-nour", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
  ]);
  await turnOn(d1.raw, reports);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("with no extension", () => {
  it("is the open-source store: no extension, and exactly the platform's permissions", () => {
    expect(EXTENSIONS).toEqual([]);
    expect(PERMISSIONS).toEqual(ALL_SCOPES);
    expect(permissionCatalog([])).toEqual(ALL_SCOPES);
  });

  it("adds no route", () => {
    const app = new OpenAPIHono<AppContext>();
    app.get("/health", (c) => c.json({ ok: true }));
    const before = app.routes.map((route) => `${route.method} ${route.path}`);
    mountExtensionRoutes(app, []);
    expect(app.routes.map((route) => `${route.method} ${route.path}`)).toEqual(before);
  });

  it("lists nothing as built into the store", async () => {
    const res = await extensionsRouter([]).request("/");
    expect(await res.json()).toEqual({ success: true, data: [] });
  });
});

describe("an extension's routes", () => {
  it("answer under /api/ext/<key>/ to a member holding the permission they require, and to an admin", async () => {
    const app = store([reports]);
    expect(await get(app, "/api/ext/sales-reports/summary", "cod_lina")).toEqual({ status: 200, body: { total: 42 } });
    expect((await get(app, "/api/ext/sales-reports/summary", "cod_owner")).status).toBe(200);
  });

  it("refuse a member without that permission, and anyone not signed in", async () => {
    const app = store([reports]);
    expect((await get(app, "/api/ext/sales-reports/summary", "cod_nour")).status).toBe(403);
    expect((await get(app, "/api/ext/sales-reports/summary")).status).toBe(401);
    expect((await get(app, "/api/ext/sales-reports/summary", "cod_unknown")).status).toBe(401);
  });

  it("are not reachable outside their key's prefix", async () => {
    const app = store([reports]);
    expect((await get(app, "/api/summary", "cod_owner")).status).toBe(404);
    expect((await get(app, "/api/ext/summary", "cod_owner")).status).toBe(404);
  });

  it("add the extension's permissions to those a member can be given", () => {
    expect(permissionCatalog([reports])).toEqual([...ALL_SCOPES, "sales-reports:view", "sales-reports:export"]);
  });
});

describe("a route is refused before the server starts", () => {
  it.each([["public"], ["api-key"], ["admin"], ["store"]] as const)("when its auth is %s, not a permission", (auth) => {
    expect(checkExtensionRoutes([withRoute({ auth })])).toEqual([
      `Extension "sales-reports", GET /summary: it must require a permission ({ scope }, { anyOf } or { allOf }), not "${auth}"`,
    ]);
    expect(() => assertServerExtensions([withRoute({ auth })])).toThrow(/extensions were refused/);
  });

  it("when it requires an empty list of permissions", () => {
    expect(checkExtensionRoutes([withRoute({ auth: { anyOf: [] } })])).toEqual([expect.stringContaining("it must require a permission")]);
  });

  it("when it requires a permission that is neither the platform's nor its own", () => {
    expect(checkExtensionRoutes([withRoute({ auth: { allOf: ["sales-reports:view", "other-extension:view"] } })])).toEqual([
      'Extension "sales-reports", GET /summary: "other-extension:view" is neither the platform\'s nor one this extension declares',
    ]);
    expect(checkExtensionRoutes([withRoute({ auth: { anyOf: ["sales-reports:delete"] } })])).toEqual([expect.stringContaining('"sales-reports:delete" is neither')]);
  });

  it("accepts a platform permission", () => {
    expect(checkExtensionRoutes([withRoute({ auth: { scope: "orders:read" } })])).toEqual([]);
  });

  it("when its path does not start with /", () => {
    expect(checkExtensionRoutes([withRoute({ path: "summary" })])).toEqual(['Extension "sales-reports", GET summary: its path must start with "/"']);
  });

  it("together with its passport's and its tools' refusals, all named at once", () => {
    const refusals = checkServerExtensions([
      {
        passport: { ...passport, version: "1" },
        internalRoutes: [{ ...summary, auth: "public" }],
        tools: [{ name: "getSummary", title: "Summary", description: "The summary", route: "POST /summary", risk: "read", input: { type: "object", properties: {}, additionalProperties: false } }],
      },
    ]);
    expect(refusals).toEqual([
      expect.stringContaining('its version "1" is not semver'),
      expect.stringContaining("GET /summary: it must require a permission"),
      expect.stringContaining("tool getSummary: its name must be lowercase letters"),
      expect.stringContaining("tool getSummary: it names POST /summary, which is not one of this extension's routes"),
    ]);
  });
});

describe("what is built into the store", () => {
  it("lists each extension's name, version, publisher, platform range and permissions with their labels", async () => {
    const res = await extensionsRouter([reports]).request("/", {}, { DB: d1.raw });
    expect(await res.json()).toEqual({
      success: true,
      data: [
        {
          state: { standing: "on", grants: [], newGrants: [], problem: null, eventsStopped: false },
          key: "sales-reports",
          name: "Sales reports",
          version: "1.2.0",
          publisher: "A store's own developer",
          verifiedBy: null,
          package: null,
          platform: ">=10.0.0 <11.0.0",
          about: words("Reports on sales"),
          permissions: [
            { permission: "sales-reports:view", label: words("See the reports") },
            { permission: "sales-reports:export", label: words("Export the reports") },
          ],
          access: { scopes: [], personalData: false, hosts: [], secrets: [], storage: [], storeDb: false, media: null },
          routes: [{ method: "GET", path: "/api/ext/sales-reports/summary", permission: "sales-reports:view" }],
          tools: [],
          storefront: [], settings: [],
          events: [],
          schedules: [],
          mcp: null,
        },
      ],
    });
  });

  it("calls an extension verified only when the build installed it from the npm registry under a verified publisher's scope", async () => {
    const twin = { ...reports, passport: { ...reports.passport, key: "sales-twin", publisher: "Wocart" } };
    const packages = new Map([
      ["sales-reports", { name: "@wocart/sales-reports", version: "1.2.0", source: "registry" as const }],
      ["sales-twin", { name: "@wocart/sales-twin", version: "1.2.0", source: "folder" as const }],
    ]);
    const res = await extensionsRouter([reports, twin], packages).request("/", {}, { DB: d1.raw });
    const data = ((await res.json()) as { data: { key: string; verifiedBy: string | null; package: unknown }[] }).data;
    expect(data.map(({ key, verifiedBy, package: pkg }) => ({ key, verifiedBy, pkg }))).toEqual([
      { key: "sales-reports", verifiedBy: "Wocart", pkg: { name: "@wocart/sales-reports", version: "1.2.0", source: "registry" } },
      { key: "sales-twin", verifiedBy: null, pkg: { name: "@wocart/sales-twin", version: "1.2.0", source: "folder" } },
    ]);
  });
});
