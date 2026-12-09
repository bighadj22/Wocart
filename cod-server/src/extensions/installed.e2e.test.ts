/**
 * A store built with an extension, as a build makes one: `#extensions` points
 * at another list. Its permissions can be given on the Team endpoint and are
 * offered to AI agents; the store lists it as built in; and a store whose
 * extension fails its passport check does not start.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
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

vi.mock("#extensions", async () => {
  const { z } = await import("zod");
  return {
    packages: [],
    default: [
      {
        passport,
        tools: [
          {
            name: "sales-reports_getSummary",
            title: "Get the sales summary",
            description: "The store's sales for a month.",
            requires: ["sales-reports:view"],
            risk: "read",
            input: { month: z.string() },
            output: { orders: z.number(), member: z.string() },
            execute: async ({ month }: { month: string }, ctx: ExtensionContext) =>
              ctx.data?.orders
                ? { orders: (await ctx.data.orders.list()).items.filter((order) => order.placedAt.startsWith(month)).length, member: ctx.member!.id }
                : { success: false, error: "This member may not read orders" },
          },
          {
            name: "sales-reports_callPartner",
            title: "Call the partner",
            description: "Fails in each way a tool can.",
            requires: ["sales-reports:view"],
            risk: "read",
            input: { how: z.enum(["throw", "say", "refuse"]) },
            execute: async ({ how }: { how: string }, ctx: ExtensionContext) => {
              const { ExtensionError } = await import("./routes");
              if (how === "throw") throw new Error(`partner refused ${ctx.secret!("TOKEN")}`);
              if (how === "refuse") throw new ExtensionError(409, "PARTNER_BUSY", `busy for ${ctx.secret!("TOKEN")}`);
              return { success: false, error: `partner said no to ${ctx.secret!("TOKEN")}` };
            },
          },
          {
            name: "sales-reports_confirmOrder",
            title: "Confirm an order",
            description: "Confirms a new order.",
            requires: ["sales-reports:view"],
            risk: "write",
            input: { id: z.string() },
            execute: async ({ id }: { id: string }, ctx: ExtensionContext) => {
              const order = await ctx.data!.orders!.get(id);
              if (!ctx.data!.orders!.setStatus) return { success: false, error: "This member may not change orders" };
              return { change: (await ctx.data!.orders!.setStatus(order!, "confirmed")).ok };
            },
          },
        ],
      },
    ],
  };
});

const { PERMISSIONS } = await import("./index");
const { default: usersRouter } = await import("@/endpoints/users/routes");
const { default: extensionsRoutes } = await import("@/endpoints/extensions/routes");
const { mcpResourceMetadata } = await import("@/mcp/resource-metadata");
const { buildToolsForUser } = await import("@/mcp/registry");
const { TOOL_ANNOTATIONS } = await import("@/mcp/annotations");
const { TOOL_SCHEMAS, TOOL_OUTPUT_SCHEMAS } = await import("@/mcp/schemas");
const { TOOL_TITLES } = await import("@/mcp/tool-titles");
const { executeMcpTool } = await import("@/mcp/execute-tool");
const { getDb } = await import("@/db");

const T = "2026-12-07T08:00:00.000Z";
const OWNER = { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", scopes: ["*"] } as AuthUser;
let d1: TestD1;

beforeAll(async () => {
  d1 = await createTestD1();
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
  const props = (scopes: string[], role: "admin" | "staff" = "staff") => ({ userId: "u-lina", role, scopes, name: "Lina", email: "lina@shop.dz" }) as never;
  const env = () => ({ DB: d1.raw, BETTER_AUTH_URL: "https://admin.amel.shop", WORKER_SELF_URL: "https://api.amel.shop", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.amel.shop", EXT_SALES_REPORTS__TOKEN: TOKEN }) as never;
  const run = async (name: string, scopes: string[], args: Record<string, unknown>, role: "admin" | "staff" = "staff") => {
    const tool = buildToolsForUser(env(), props(scopes, role))[name]!;
    return (await executeMcpTool({ db: getDb(d1.raw), actor: { id: "u-lina", name: "Lina", role }, name, tool, args })).structuredContent;
  };

  it("reaches an agent only for a member holding its permission, and for an admin", () => {
    expect(Object.keys(buildToolsForUser(env(), props(["sales-reports:view"])))).toEqual(["sales-reports_getSummary", "sales-reports_callPartner", "sales-reports_confirmOrder"]);
    expect(Object.keys(buildToolsForUser(env(), props(["orders:read"])))).not.toContain("sales-reports_getSummary");
    expect(Object.keys(buildToolsForUser(env(), props([], "admin")))).toContain("sales-reports_getSummary");
  });

  it("is advertised with its title, input, output and the hints its risk gives", () => {
    expect(TOOL_TITLES["sales-reports_getSummary"]).toBe("Get the sales summary");
    expect(Object.keys(TOOL_SCHEMAS["sales-reports_getSummary"]!)).toEqual(["month"]);
    expect(TOOL_OUTPUT_SCHEMAS["sales-reports_getSummary"]!.safeParse({ success: true, orders: 3, member: "u-lina" }).success).toBe(true);
    expect(TOOL_ANNOTATIONS["sales-reports_getSummary"]).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });

  it("runs with the extension's ctx for the member, through the shared wrapper, which writes the audit trail", async () => {
    expect(await run("sales-reports_getSummary", ["sales-reports:view", "orders:read"], { month: "2026-12" })).toEqual({ success: true, orders: 1, member: "u-lina" });
    expect(await run("sales-reports_getSummary", ["sales-reports:view"], { month: "2026-12" })).toEqual({ success: false, error: "This member may not read orders" });
    expect(await run("sales-reports_getSummary", [], { month: "2026-12" }, "admin")).toEqual({ success: true, orders: 1, member: "u-lina" });
    const audit = await d1.db.select({ entityId: schema.activityLogs.entityId }).from(schema.activityLogs).where(eq(schema.activityLogs.action, "mcp.tool_called"));
    expect(audit.map((row) => row.entityId)).toEqual(["sales-reports_getSummary", "sales-reports_getSummary", "sales-reports_getSummary"]);
  });

  it("never tells the agent or the audit trail a secret, and tells a failure it did not mean as no more than that", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await run("sales-reports_callPartner", ["sales-reports:view"], { how: "throw" })).toEqual({ success: false, error: "The extension failed" });
    const lines = logged.mock.calls.map((args) => args.join(" ")).join("\n");
    logged.mockRestore();
    expect(lines).toContain("[extension sales-reports] tool sales-reports_callPartner failed: Error: partner refused [secret]");
    expect(await run("sales-reports_callPartner", ["sales-reports:view"], { how: "refuse" })).toEqual({ success: false, error: "busy for [secret]" });
    expect(await run("sales-reports_callPartner", ["sales-reports:view"], { how: "say" })).toEqual({ success: false, error: "partner said no to [secret]" });
    const audit = await d1.raw.prepare("SELECT metadata FROM activity_logs WHERE entity_id = 'sales-reports_callPartner'").all();
    expect(audit.results).toHaveLength(3);
    expect(JSON.stringify(audit.results) + lines).not.toContain(TOKEN);
  });

  it("changes the store only with what both the extension and the member may do, recorded as the member's agent through the extension", async () => {
    expect(await run("sales-reports_confirmOrder", ["sales-reports:view", "orders:read"], { id: "o1" })).toEqual({ success: false, error: "This member may not change orders" });
    expect(await run("sales-reports_confirmOrder", ["sales-reports:view", "orders:read", "orders:update"], { id: "o1" })).toEqual({ success: true, change: true });
    const event = await d1.raw.prepare("SELECT type, actor_kind, actor_id, origin, extension_key FROM business_events WHERE order_id = 'o1' ORDER BY seq DESC LIMIT 1").first();
    expect(event).toEqual({ type: "order.confirmed", actor_kind: "agent", actor_id: "u-lina", origin: "agent", extension_key: "sales-reports" });
  });
});

describe("a store built with an extension its passport check refuses", () => {
  it("does not start", async () => {
    vi.resetModules();
    vi.doMock("#extensions", () => ({ default: [{ passport: { ...passport, platform: ">=11.0.0" } }] }));
    await expect(import("./index")).rejects.toThrow(/Extension "sales-reports": it works with platform >=11.0.0/);
  });
});
