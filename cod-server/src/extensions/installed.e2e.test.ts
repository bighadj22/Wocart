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

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = {
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports") },
};

vi.mock("#extensions", async () => {
  const { z } = await import("zod");
  return {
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
            output: { orders: z.number() },
            execute: async ({ month }: { month: string }, { db }: { db: { $count: unknown } }) => ({ orders: month === "2026-12" && db ? 3 : 0 }),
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
    const res = await extensionsRoutes.request("/");
    expect(((await res.json()) as any).data.map((extension: { key: string; version: string }) => `${extension.key}@${extension.version}`)).toEqual(["sales-reports@1.2.0"]);
  });
});

describe("an extension's MCP tool", () => {
  const props = (scopes: string[], role: "admin" | "staff" = "staff") => ({ userId: "u-lina", role, scopes, name: "Lina", email: "lina@shop.dz" }) as never;
  const env = () => ({ DB: d1.raw }) as never;

  it("reaches an agent only for a member holding its permission, and for an admin", () => {
    expect(Object.keys(buildToolsForUser(env(), props(["sales-reports:view"])))).toEqual(["sales-reports_getSummary"]);
    expect(Object.keys(buildToolsForUser(env(), props(["orders:read"])))).not.toContain("sales-reports_getSummary");
    expect(Object.keys(buildToolsForUser(env(), props([], "admin")))).toContain("sales-reports_getSummary");
  });

  it("is advertised with its title, input, output and the hints its risk gives", () => {
    expect(TOOL_TITLES["sales-reports_getSummary"]).toBe("Get the sales summary");
    expect(Object.keys(TOOL_SCHEMAS["sales-reports_getSummary"]!)).toEqual(["month"]);
    expect(TOOL_OUTPUT_SCHEMAS["sales-reports_getSummary"]!.safeParse({ success: true, orders: 3 }).success).toBe(true);
    expect(TOOL_ANNOTATIONS["sales-reports_getSummary"]).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });

  it("runs on the store's database through the shared wrapper, which writes the audit trail", async () => {
    const tool = buildToolsForUser(env(), props(["sales-reports:view"]))["sales-reports_getSummary"]!;
    const result = await executeMcpTool({ db: getDb(d1.raw), actor: { id: "u-lina", name: "Lina", role: "staff" }, name: "sales-reports_getSummary", tool, args: { month: "2026-12" } });
    expect(result.structuredContent).toEqual({ success: true, orders: 3 });
    const audit = await d1.db.select({ entityId: schema.activityLogs.entityId }).from(schema.activityLogs).where(eq(schema.activityLogs.action, "mcp.tool_called"));
    expect(audit).toEqual([{ entityId: "sales-reports_getSummary" }]);
  });
});

describe("a store built with an extension its passport check refuses", () => {
  it("does not start", async () => {
    vi.resetModules();
    vi.doMock("#extensions", () => ({ default: [{ passport: { ...passport, platform: ">=11.0.0" } }] }));
    await expect(import("./index")).rejects.toThrow(/Extension "sales-reports": it works with platform >=11.0.0/);
  });
});
