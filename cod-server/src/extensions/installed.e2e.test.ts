/**
 * A store built with an extension, as a build makes one: `#extensions` points
 * at another list. Its permissions can be given on the Team endpoint and are
 * offered to AI agents; its tools reach agents through the store's own MCP
 * server once the owner turns them on; the store lists it as built in; and a
 * store whose extension fails its passport check does not start.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { turnOn } from "@/test-utils/extensions";
import { apiAs } from "@/test-utils/api";
import * as schema from "@/db/schema";
import type { AuthUser } from "@/types";
import type { ExtensionContext } from "./context";
import { createOrder } from "../../../cod-shared/queries/orders";
import { staff } from "@/test-utils/events";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = {
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports") },
  scopes: ["orders:update"],
  secrets: { TOKEN: words("The partner's token") },
};
const TOKEN = "tok_live_5c4b3a2918";

const auth = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }));
vi.mock("agents/mcp/server", () => ({
  getMcpAuthContext: () => (auth.props ? { props: auth.props } : undefined),
  createMcpHandler: vi.fn(),
}));

vi.mock("#extensions", async () => {
  const { ExtensionError } = await import("./routes");
  return {
    packages: [],
    default: [
      {
        passport,
        routes: [
          {
            method: "POST",
            path: "/summary",
            permission: "sales-reports:view",
            body: "json",
            handle: async (request: { body: { month: string } }, ctx: ExtensionContext) => {
              if (!ctx.data?.orders) throw new ExtensionError(403, "NO_ORDERS", "This member may not read orders");
              return { body: { orders: (await ctx.data.orders.list()).items.filter((order) => order.placedAt.startsWith(request.body.month)).length, member: ctx.member!.id } };
            },
          },
          {
            method: "POST",
            path: "/partner",
            permission: "sales-reports:view",
            body: "json",
            handle: async (request: { body: { how: string } }, ctx: ExtensionContext) => {
              if (request.body.how === "throw") throw new Error(`partner refused ${ctx.secret!("TOKEN")}`);
              throw new ExtensionError(409, "PARTNER_BUSY", `busy for ${ctx.secret!("TOKEN")}`);
            },
          },
          {
            method: "POST",
            path: "/confirm",
            permission: "sales-reports:view",
            body: "json",
            handle: async (request: { body: { id: string } }, ctx: ExtensionContext) => {
              const order = await ctx.data!.orders!.get(request.body.id);
              if (!ctx.data!.orders!.setStatus) throw new ExtensionError(403, "NO_CHANGE", "This member may not change orders");
              return { body: { change: (await ctx.data!.orders!.setStatus(order!, "confirmed")).ok } };
            },
          },
        ],
        tools: [
          {
            name: "summary",
            title: "Get the sales summary",
            description: "The store's sales for a month.",
            route: "POST /summary",
            risk: "read",
            input: { type: "object", properties: { month: { type: "string", pattern: "^\\d{4}-\\d{2}$" } }, required: ["month"], additionalProperties: false },
            output: { type: "object", properties: { orders: { type: "integer" }, member: { type: "string" } }, required: ["orders", "member"], additionalProperties: false },
          },
          {
            name: "partner",
            title: "Call the partner",
            description: "Fails in each way a route can.",
            route: "POST /partner",
            risk: "read",
            input: { type: "object", properties: { how: { type: "string", enum: ["throw", "refuse"] } }, required: ["how"], additionalProperties: false },
          },
          { name: "confirm", title: "Confirm an order", description: "Confirms a new order.", route: "POST /confirm", risk: "write", input: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
        ],
      },
    ],
  };
});

const { PERMISSIONS } = await import("./index");
const { default: usersRouter } = await import("@/endpoints/users/routes");
const { default: extensionsRoutes } = await import("@/endpoints/extensions/routes");
const { mcpResourceMetadata } = await import("@/mcp/resource-metadata");
const { EXTENSION_AGENT_TOOLS } = await import("./index");
const { createCodMcpServer } = await import("@/mcp/server-factory");
const { writeToolSetting } = await import("../../../cod-shared/extensions/tool-settings");

const T = "2026-12-07T08:00:00.000Z";
const OWNER = { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", scopes: ["*"] } as AuthUser;
let d1: TestD1;

beforeAll(async () => {
  d1 = await createTestD1();
  await turnOn(d1.raw, { passport: passport as never });
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
  ]);
  await d1.db.insert(schema.customers).values({ id: "c1", name: "Karim", phone: "0551234567", wilaya: "Alger", createdAt: T });
  await d1.db.insert(schema.products).values({
    id: "robe", name: "Robe", handle: "robe", sku: "ROBE", price: 2500, hasVariants: false, inventory: 50, lowStockThreshold: 1,
    trackInventory: true, status: "ACTIVE", visibility: true, showInStore: true, createdAt: T, updatedAt: T,
  });
  await createOrder(
    d1.db,
    { id: "o1", orderNumber: "ORD-1", customerId: "c1", customerName: "Karim", phone: "0551234567", wilayaId: 16, communeId: "c-16-001", address: "12 rue Didouche", price: 2500, deliveryFee: 400, codAmount: 2900, createdAt: T, updatedAt: T },
    [{ id: "o1-l1", orderId: "o1", productId: "robe", productName: "Robe", quantity: 1, pricePerUnit: 2500, lineTotal: 2500, createdAt: T }],
    staff("u-owner", "Bilal"),
  );
}, 120_000);
afterAll(async () => d1?.dispose());

const owner = () => apiAs(d1, OWNER, { "/api/users": usersRouter });
const scopesOf = async (id: string) => (await d1.db.select({ scope: schema.userScopes.scope }).from(schema.userScopes).where(eq(schema.userScopes.userId, id))).map((row) => row.scope).sort();

describe("a store built with an extension", () => {
  it("lets the owner give its permission on the Team endpoint, and still refuses one nobody declares", async () => {
    expect((await owner().put("/api/users/u-lina/scopes", { scopes: ["orders:read", "sales-reports:view"] })).status).toBe(200);
    expect(await scopesOf("u-lina")).toEqual(["orders:read", "sales-reports:view"]);
    const refused = await owner().put("/api/users/u-lina/scopes", { scopes: ["sales-reports:delete"] });
    expect(refused.status).toBe(400);
    expect(await scopesOf("u-lina")).toEqual(["orders:read", "sales-reports:view"]);
  });

  it("offers its permission to AI agents", () => {
    expect(PERMISSIONS).toContain("sales-reports:view");
    expect(mcpResourceMetadata("https://api.amel.shop").scopes_supported).toContain("sales-reports:view");
  });

  it("lists it as built into the store", async () => {
    const res = await extensionsRoutes.request("/", {}, { DB: d1.raw });
    expect(((await res.json()) as any).data.map((extension: { key: string; version: string }) => `${extension.key}@${extension.version}`)).toEqual(["sales-reports@1.2.0"]);
  });
});

describe("an extension's MCP tool", () => {
  type Registered = Record<string, { title: string; annotations: unknown; handler: (args: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; structuredContent?: unknown }> }>;
  const env = () => ({ DB: d1.raw, BETTER_AUTH_URL: "https://admin.amel.shop", WORKER_SELF_URL: "https://api.amel.shop", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.amel.shop", EXT_SALES_REPORTS__TOKEN: TOKEN }) as never;
  const toolsFor = async (scopes: string[], userId = "u-lina", role: "admin" | "staff" = "staff") => {
    auth.props = { userId, role, scopes, name: "", email: `${userId}@shop.dz` };
    return ((await createCodMcpServer(env())) as unknown as { _registeredTools: Registered })._registeredTools;
  };
  const extensionTools = async (...args: Parameters<typeof toolsFor>) => Object.keys(await toolsFor(...args)).filter((name) => name.startsWith("sales-reports_"));
  const run = async (name: string, scopes: string[], args: Record<string, unknown>, userId?: string, role?: "admin" | "staff") => {
    const result = await (await toolsFor(scopes, userId, role))[name]!.handler(args, { mcpReq: { method: "tools/call", inputResponses: {}, requestState: () => undefined } });
    return result.structuredContent ?? JSON.parse(result.content[0]!.text);
  };
  const lina = (scopes: string[]) => owner().put("/api/users/u-lina/scopes", { scopes });
  const ALL = ["sales-reports_summary", "sales-reports_partner", "sales-reports_confirm"];
  const ADMIN = [...PERMISSIONS];

  beforeAll(async () => {
    await lina(["orders:read", "sales-reports:view"]);
  });

  it("reaches no agent until the owner turns its tools on, as the store built them", async () => {
    expect(EXTENSION_AGENT_TOOLS.map((extension) => extension.passport.key)).toEqual(["sales-reports"]);
    expect(await extensionTools(["sales-reports:view"])).toEqual([]);
    await writeToolSetting(d1.raw, { key: "sales-reports", enabled: true, consent: await EXTENSION_AGENT_TOOLS[0]!.fingerprint(), changedBy: "u-owner" });
    expect(await extensionTools(["sales-reports:view"])).toEqual(ALL);
  });

  it("reaches an agent only for a grant holding its route's permission, an admin's as any other", async () => {
    expect(await extensionTools(["orders:read"])).toEqual([]);
    expect(await extensionTools(ADMIN, "u-owner", "admin")).toEqual(ALL);
    expect(await extensionTools(["orders:read"], "u-owner", "admin")).toEqual([]);
  });

  it("is advertised with its title and the hints its risk gives", async () => {
    const tools = await toolsFor(["sales-reports:view"]);
    expect(tools["sales-reports_summary"]).toMatchObject({ title: "Get the sales summary", annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } });
    expect(tools["sales-reports_confirm"]!.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
  });

  it("runs its route with the extension's ctx for the member, and writes the audit trail", async () => {
    expect(await run("sales-reports_summary", ["sales-reports:view", "orders:read"], { month: "2026-12" })).toEqual({ success: true, result: { orders: 1, member: "u-lina" } });
    expect(await run("sales-reports_summary", ["sales-reports:view"], { month: "2026-12" })).toEqual({ success: false, error: "This member may not read orders", code: "NO_ORDERS" });
    expect(await run("sales-reports_summary", ADMIN, { month: "2026-12" }, "u-owner", "admin")).toEqual({ success: true, result: { orders: 1, member: "u-owner" } });
    const audit = await d1.db.select({ entityId: schema.activityLogs.entityId }).from(schema.activityLogs).where(eq(schema.activityLogs.action, "mcp.tool_called"));
    expect(audit.map((row) => row.entityId)).toEqual(["sales-reports_summary", "sales-reports_summary", "sales-reports_summary"]);
  });

  it("never tells the agent or the audit trail a secret, and tells a failure it did not mean as no more than that", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await run("sales-reports_partner", ["sales-reports:view"], { how: "throw" })).toEqual({ success: false, error: "The extension failed", code: "EXTENSION_FAILED" });
    const lines = logged.mock.calls.map((args) => args.join(" ")).join("\n");
    logged.mockRestore();
    expect(lines).toContain("[extension sales-reports] POST /partner failed: Error: partner refused [secret]");
    expect(await run("sales-reports_partner", ["sales-reports:view"], { how: "refuse" })).toEqual({ success: false, error: "busy for [secret]", code: "PARTNER_BUSY" });
    const audit = await d1.raw.prepare("SELECT metadata FROM activity_logs WHERE entity_id = 'sales-reports_partner'").all();
    expect(audit.results).toHaveLength(2);
    expect(JSON.stringify(audit.results) + lines).not.toContain(TOKEN);
  });

  it("changes the store only with what both the extension and the member hold now, recorded as the member's agent through the extension", async () => {
    expect(await run("sales-reports_confirm", ["sales-reports:view", "orders:read", "orders:update"], { id: "o1" })).toEqual({ success: false, error: "This member may not change orders", code: "NO_CHANGE" });
    await lina(["orders:read", "orders:update", "sales-reports:view"]);
    expect(await run("sales-reports_confirm", ["sales-reports:view", "orders:read", "orders:update"], { id: "o1" })).toEqual({ success: true, result: { change: true } });
    const event = await d1.raw.prepare("SELECT type, actor_kind, actor_id, origin, extension_key FROM business_events WHERE order_id = 'o1' ORDER BY seq DESC LIMIT 1").first();
    expect(event).toEqual({ type: "order.confirmed", actor_kind: "agent", actor_id: "u-lina", origin: "agent", extension_key: "sales-reports" });
  });
});

describe("a store built with an extension its passport check refuses", () => {
  it("does not start", async () => {
    vi.resetModules();
    vi.doMock("#extensions", () => ({ packages: [], default: [{ passport: { ...passport, platform: ">=11.0.0" } }] }));
    await expect(import("./index")).rejects.toThrow(/Extension "sales-reports": it works with platform >=11.0.0/);
  });
});
