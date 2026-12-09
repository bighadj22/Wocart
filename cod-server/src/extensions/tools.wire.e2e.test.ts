/**
 * An extension's tool over the wire, as a client meets it: the real MCP
 * handler over JSON-RPC, a store built with the extension, real D1. The tool
 * is listed with its JSON Schema, a call answers structured content, and
 * input the schema refuses never reaches the route.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import * as schema from "@/db/schema";
import type { Env } from "@/types/env";

const words = (text: string) => ({ ar: text, en: text, fr: text });
const reached = vi.hoisted(() => ({ bodies: [] as unknown[] }));

vi.mock("#extensions", () => ({
  packages: [{ name: "@wocart/sales-reports", version: "1.0.0", source: "registry" }],
  default: [
    {
      passport: {
        key: "sales-reports",
        name: "Sales reports",
        version: "1.0.0",
        publisher: "Wocart",
        platform: ">=10.0.0",
        about: words("Reports on sales"),
        permissions: { view: words("See the reports") },
      },
      routes: [
        {
          method: "POST",
          path: "/summary",
          permission: "sales-reports:view",
          body: "json",
          handle: (request: { body: { month: string } }) => {
            reached.bodies.push(request.body);
            return { body: { month: request.body.month, orders: 3 } };
          },
        },
      ],
      tools: [
        {
          name: "summary",
          title: "Sales summary",
          description: "The store's sales for a month.",
          route: "POST /summary",
          risk: "read",
          input: { type: "object", properties: { month: { type: "string", pattern: "^\\d{4}-\\d{2}$", description: "The month, as 2026-11" } }, required: ["month"], additionalProperties: false },
          output: { type: "object", properties: { month: { type: "string" }, orders: { type: "integer" } }, required: ["month", "orders"], additionalProperties: false },
        },
      ],
    },
  ],
}));

const { createCodMcpHandler } = await import("@/mcp/server-factory");

const T = "2026-12-09T08:00:00.000Z";
let d1: TestD1;
let env: Env;
const ctx = (scopes: string[]) => ({ waitUntil: () => {}, passThroughOnException: () => {}, props: { userId: "u-lina", role: "staff", scopes, name: "Lina", email: "lina@shop.dz" } }) as unknown as ExecutionContext;

async function rpc(method: string, params: unknown, scopes = ["sales-reports:view"]) {
  const request = new Request("https://api.amel.shop/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", authorization: "Bearer agent-token" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const response = await createCodMcpHandler(env)(request, env, ctx(scopes));
  const text = await response.text();
  const data = text.trim().startsWith("{") ? text : text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("");
  return JSON.parse(data) as { result?: Record<string, any>; error?: { message: string } };
}

beforeAll(async () => {
  d1 = await createTestD1();
  env = { DB: d1.raw, WORKER_SELF_URL: "https://api.amel.shop", BETTER_AUTH_URL: "https://admin.amel.shop", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.amel.shop" } as unknown as Env;
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values({ id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" });
  await d1.db.insert(schema.userScopes).values([
    { id: "s1", userId: "u-lina", scope: "sales-reports:view", grantedBy: "u-owner", grantedAt: T },
    { id: "s2", userId: "u-lina", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
  ]);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("a verified extension's tool, over MCP", () => {
  it("is listed with its title, hints and JSON Schema", async () => {
    const { result } = await rpc("tools/list", {});
    const tool = (result!.tools as Record<string, any>[]).find((entry) => entry.name === "sales-reports_summary");
    expect(tool).toMatchObject({
      title: "Sales summary",
      description: "The store's sales for a month.",
      annotations: { readOnlyHint: true, destructiveHint: false },
      inputSchema: { type: "object", properties: { month: { type: "string", pattern: "^\\d{4}-\\d{2}$" } }, required: ["month"], additionalProperties: false },
    });
    expect(tool!.outputSchema).toBeDefined();
  });

  it("is not listed for a connection without the route's permission", async () => {
    const { result } = await rpc("tools/list", {}, ["orders:read"]);
    const names = (result!.tools as { name: string }[]).map((entry) => entry.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain("sales-reports_summary");
  });

  it("answers a call with structured content, the route having received the input alone", async () => {
    reached.bodies.length = 0;
    const { result } = await rpc("tools/call", { name: "sales-reports_summary", arguments: { month: "2026-11" } });
    expect(result!.isError).toBeFalsy();
    expect(result!.structuredContent).toEqual({ success: true, result: { month: "2026-11", orders: 3 } });
    expect(reached.bodies).toEqual([{ month: "2026-11" }]);
  });

  it("never runs the route for input the schema refuses", async () => {
    reached.bodies.length = 0;
    for (const args of [{ month: "November" }, { month: "2026-11", extra: true }, {}]) {
      const answer = await rpc("tools/call", { name: "sales-reports_summary", arguments: args });
      expect(answer.error ?? answer.result?.isError).toBeTruthy();
    }
    expect(reached.bodies).toEqual([]);
  });

  it("cannot be called by a connection that may not see it", async () => {
    reached.bodies.length = 0;
    const answer = await rpc("tools/call", { name: "sales-reports_summary", arguments: { month: "2026-11" } }, ["orders:read"]);
    expect(answer.error ?? answer.result?.isError).toBeTruthy();
    expect(reached.bodies).toEqual([]);
  });
});
