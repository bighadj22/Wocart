/**
 * An extension's MCP tools on the real MCP server and real D1: which agent
 * sees which tool (the owner's switch, the member as they stand now, the
 * grant's permissions), what a call may send (the schema, the route's body
 * limit, nothing of the agent's request), what it answers (capped, JSON only,
 * secrets hidden) and that every call is audited. The admin's switch is the
 * one way to turn tools on, for exactly the tools shown.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { ServerContext } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import type { Env } from "@/types/env";
import type { McpProps } from "@/mcp/props";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { turnOn } from "@/test-utils/extensions";
import { authMiddleware } from "@/middleware/auth";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import * as schema from "@/db/schema";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { readToolSettings, writeToolSetting } from "../../../cod-shared/extensions/tool-settings";
import { ExtensionError, type ExtensionRoute } from "./routes";
import { TOOL_ANSWER_LIMIT, defineTool, prepareExtensionTools, type ExtensionTool } from "./tools";
import type { ServerExtension } from "./slots";
import { extensionsRouter } from "@/endpoints/extensions/routes";

const auth = vi.hoisted(() => ({ props: undefined as McpProps | undefined }));
vi.mock("agents/mcp/server", () => ({
  getMcpAuthContext: () => (auth.props ? { props: auth.props } : undefined),
  createMcpHandler: vi.fn(),
}));

const { createCodMcpServer } = await import("@/mcp/server-factory");

const words = (text: string) => ({ ar: text, en: text, fr: text });
const T = "2026-12-09T08:00:00.000Z";
const TOKEN = "tok_live_5e4d3c2b1a";
const KEY = "sales-reports";

const passport = defineExtension({
  key: KEY,
  name: "Sales reports",
  version: "1.0.0",
  publisher: "Test",
  platform: ">=10.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports"), export: words("Export the reports") },
  secrets: { TOKEN: words("The partner's token") },
});

const seen: { headers: string[]; body: unknown }[] = [];
const post = (path: string, handle: ExtensionRoute["handle"], change: Partial<ExtensionRoute> = {}): ExtensionRoute => ({ method: "POST", path, permission: `${KEY}:view`, body: "json", handle, ...change });

const ROUTES: ExtensionRoute[] = [
  post("/summary", (request, ctx) => {
    seen.push({ headers: [...request.headers.keys()], body: request.body });
    return { body: { month: (request.body as { month: string }).month, member: ctx.member?.id ?? null } };
  }),
  post("/export", () => ({ body: { exported: true } }), { permission: `${KEY}:export` }),
  post("/note", (request) => ({ body: request.body }), { maxBytes: 64 }),
  post("/crash", (_, ctx) => Promise.reject(new Error(`partner refused ${ctx.secret!("TOKEN")}`))),
  post("/taken", (_, ctx) => Promise.reject(new ExtensionError(409, "TAKEN", `taken with ${ctx.secret!("TOKEN")}`))),
  post("/big", () => ({ body: { text: "a".repeat(TOOL_ANSWER_LIMIT) } })),
  post("/text", () => new Response("plain", { headers: { "content-type": "text/plain" } })),
];

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const;
const TOOLS: ExtensionTool[] = [
  defineTool({
    name: "summary",
    title: "Sales summary",
    description: "The store's sales for a month.",
    route: "POST /summary",
    risk: "read",
    input: { type: "object", properties: { month: { type: "string", pattern: "^\\d{4}-\\d{2}$", maxLength: 7 } }, required: ["month"], additionalProperties: false },
    output: { type: "object", properties: { month: { type: "string" }, member: { type: "string" } }, required: ["month", "member"], additionalProperties: false },
  }),
  defineTool({ name: "export", title: "Export", description: "Exports the reports.", route: "POST /export", risk: "write", input: EMPTY }),
  defineTool({ name: "note", title: "Note", description: "Keeps a note.", route: "POST /note", risk: "write", input: { type: "object", properties: { text: { type: "string", maxLength: 1000 } }, required: ["text"], additionalProperties: false } }),
  defineTool({ name: "crash", title: "Crash", description: "Fails.", route: "POST /crash", risk: "read", input: EMPTY }),
  defineTool({ name: "taken", title: "Taken", description: "Refuses.", route: "POST /taken", risk: "read", input: EMPTY }),
  defineTool({ name: "big", title: "Big", description: "Answers too much.", route: "POST /big", risk: "read", input: EMPTY }),
  defineTool({ name: "text", title: "Text", description: "Answers text.", route: "POST /text", risk: "read", input: EMPTY }),
];

const sales: ServerExtension = { passport, routes: ROUTES, tools: TOOLS };

const ALL = TOOLS.map((tool) => `${KEY}_${tool.name}`).sort();
const READS = ALL.filter((name) => name !== `${KEY}_export`);

const FROM_FOLDER: ReadonlyMap<string, ExtensionPackage> = new Map([[KEY, { name: "@wocart/sales-reports", version: "1.0.0", source: "folder" }]]);
const VERIFIED: ReadonlyMap<string, ExtensionPackage> = new Map([[KEY, { name: "@wocart/sales-reports", version: "1.0.0", source: "registry" }]]);

const PREPARED = prepareExtensionTools([sales], FROM_FOLDER);
const PREPARED_VERIFIED = prepareExtensionTools([sales], VERIFIED);

let d1: TestD1;
let env: Env;

const grant = (userId: string, role: "admin" | "staff", scopes: string[]): McpProps => ({ userId, role, scopes, name: "", email: `${userId}@shop.dz` });
const OWNER = grant("u-owner", "admin", [...ALL_SCOPES, `${KEY}:view`, `${KEY}:export`]);
const LINA = grant("u-lina", "staff", [`${KEY}:view`]);

type Registered = Record<string, { handler: (args: unknown, ctx: unknown) => Promise<{ isError?: boolean; content: { text: string }[]; structuredContent?: unknown }> }>;

async function serverFor(props: McpProps | undefined, packages: ReadonlyMap<string, ExtensionPackage> = FROM_FOLDER) {
  auth.props = props;
  const server = await createCodMcpServer(env, { prepared: packages === VERIFIED ? PREPARED_VERIFIED : PREPARED });
  return (server as unknown as { _registeredTools: Registered })._registeredTools;
}
const extensionTools = (tools: Registered) => Object.keys(tools).filter((name) => name.startsWith(`${KEY}_`)).sort();
const ctx = { mcpReq: { method: "tools/call", inputResponses: {}, requestState: () => undefined } } as unknown as ServerContext;

async function callTool(props: McpProps, name: string, args: unknown) {
  const tools = await serverFor(props);
  const result = await tools[name]!.handler(args, ctx);
  return { isError: result.isError === true, answer: JSON.parse(result.content[0]!.text) as Record<string, unknown>, structured: result.structuredContent };
}

const fingerprint = () => PREPARED[0]!.fingerprint();
const consent = async (enabled = true, consented?: string) => writeToolSetting(env.DB, { key: KEY, enabled, consent: consented ?? (await fingerprint()), changedBy: "u-owner" });
const clearSwitch = () => d1.db.delete(schema.extensionSettings);

beforeAll(async () => {
  d1 = await createTestD1();
  await turnOn(d1.raw, sales);
  env = { DB: d1.raw, BETTER_AUTH_URL: "https://admin.amel.shop", WORKER_SELF_URL: "https://api.amel.shop", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.amel.shop", EXT_SALES_REPORTS__TOKEN: TOKEN } as unknown as Env;
  await d1.db.insert(schema.stores).values({ id: "store-1", name: "Boutique Amel", domain: "amel.shop", lang: "ar", createdAt: T, updatedAt: T });
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "u-owner@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "u-lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
    { id: "u-nour", name: "Nour", email: "u-nour@shop.dz", role: "staff", status: "active", apiKey: "cod_nour" },
    { id: "u-gone", name: "Gone", email: "u-gone@shop.dz", role: "staff", status: "inactive", apiKey: "cod_gone" },
    { id: "u-was-admin", name: "Was admin", email: "u-was-admin@shop.dz", role: "staff", status: "active", apiKey: "cod_was_admin" },
  ]);
  await d1.db.insert(schema.userScopes).values([
    { id: "s1", userId: "u-lina", scope: `${KEY}:view`, grantedBy: "u-owner", grantedAt: T },
    { id: "s2", userId: "u-nour", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
    { id: "s3", userId: "u-gone", scope: `${KEY}:view`, grantedBy: "u-owner", grantedAt: T },
  ]);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("which agent sees an extension's tools", () => {
  beforeEach(clearSwitch);

  it("none until an admin turns them on, for an extension that is not verified", async () => {
    expect(extensionTools(await serverFor(OWNER))).toEqual([]);
    await consent();
    expect(extensionTools(await serverFor(OWNER))).toEqual(ALL);
  });

  it("none once the tools change after the admin consented: the consent was for other tools", async () => {
    await consent(true, `sha256:${"0".repeat(64)}`);
    expect(extensionTools(await serverFor(OWNER))).toEqual([]);
  });

  it("a verified extension's until an admin turns them off", async () => {
    expect(extensionTools(await serverFor(OWNER, VERIFIED))).toEqual(ALL);
    await writeToolSetting(env.DB, { key: KEY, enabled: false, consent: null, changedBy: "u-owner" });
    expect(extensionTools(await serverFor(OWNER, VERIFIED))).toEqual([]);
  });

  it("only the tools whose route permission the grant holds", async () => {
    await consent();
    expect(extensionTools(await serverFor(LINA))).toEqual(READS);
    expect(extensionTools(await serverFor(grant("u-nour", "staff", ["orders:read"])))).toEqual([]);
    expect(extensionTools(await serverFor(grant("u-owner", "admin", [`${KEY}:view`])))).toEqual(READS);
    expect(extensionTools(await serverFor(grant("u-owner", "admin", ["orders:read"])))).toEqual([]);
  });

  it("not a permission taken from the member since the grant", async () => {
    await consent();
    expect(extensionTools(await serverFor(grant("u-lina", "staff", [`${KEY}:view`, `${KEY}:export`])))).toEqual(READS);
    expect(extensionTools(await serverFor(grant("u-nour", "staff", [`${KEY}:view`])))).toEqual([]);
  });

  it("nothing for a grant that names nothing, an admin's included: a grant never means every permission", async () => {
    await consent();
    expect(Object.keys(await serverFor(grant("u-owner", "admin", [])))).toEqual([]);
  });

  it("not an admin's every permission once the member is no longer an admin", async () => {
    await consent();
    expect(extensionTools(await serverFor(grant("u-was-admin", "admin", OWNER.scopes)))).toEqual([]);
  });

  it("no tool at all, the platform's included, for a member turned off or removed", async () => {
    await consent();
    expect(Object.keys(await serverFor(grant("u-gone", "staff", [`${KEY}:view`])))).toEqual([]);
    expect(Object.keys(await serverFor(grant("u-nobody", "admin", [])))).toEqual([]);
    expect(Object.keys(await serverFor(undefined))).toEqual([]);
    expect(Object.keys(await serverFor(OWNER)).length).toBeGreaterThan(ALL.length);
  });

  it("tells a client each tool's title, risk and schemas", async () => {
    await consent();
    const tools = (await serverFor(OWNER)) as unknown as Record<string, { title: string; annotations: Record<string, boolean>; inputSchema: unknown; outputSchema: unknown }>;
    expect(tools[`${KEY}_summary`]).toMatchObject({ title: "Sales summary", annotations: { readOnlyHint: true, destructiveHint: false } });
    expect(tools[`${KEY}_export`]!.annotations).toMatchObject({ readOnlyHint: false });
    expect(tools[`${KEY}_summary`]!.inputSchema).toBeDefined();
    expect(tools[`${KEY}_summary`]!.outputSchema).toBeDefined();
  });
});

describe("a call", () => {
  beforeAll(async () => {
    await clearSwitch();
    await consent();
  });
  beforeEach(() => {
    seen.length = 0;
  });

  it("runs the route for the member, with the input as its body and nothing of the agent's request", async () => {
    const { isError, answer, structured } = await callTool(LINA, `${KEY}_summary`, { month: "2026-11" });
    expect(isError).toBe(false);
    expect(answer).toEqual({ success: true, result: { month: "2026-11", member: "u-lina" } });
    expect(structured).toEqual(answer);
    expect(seen).toEqual([{ headers: ["content-type"], body: { month: "2026-11" } }]);
  });

  it.each([
    ["a key the schema does not name", { month: "2026-11", admin: true }],
    ["__proto__", JSON.parse('{"month":"2026-11","__proto__":{"admin":true}}')],
    ["a value the pattern refuses", { month: "November" }],
    ["a value longer than allowed", { month: "2026-11-01" }],
    ["no required value", {}],
    ["not an object", "2026-11"],
  ])("refuses %s before the route runs", async (_, args) => {
    const { isError, answer } = await callTool(LINA, `${KEY}_summary`, args);
    expect(isError).toBe(true);
    expect(answer.error).toMatch(/^Invalid input: /);
    expect(seen).toEqual([]);
  });

  it("refuses an input larger than the route takes", async () => {
    const { answer } = await callTool(LINA, `${KEY}_note`, { text: "x".repeat(100) });
    expect(answer).toEqual({ success: false, error: "The input is larger than 64 bytes" });
    expect((await callTool(LINA, `${KEY}_note`, { text: "short" })).answer).toEqual({ success: true, result: { text: "short" } });
  });

  it("is refused when the grant no longer holds the permission, even for a tool already listed", async () => {
    const summary = PREPARED[0]!.tools.find((tool) => tool.name === `${KEY}_summary`)!;
    expect(await summary.call({ month: "2026-11" }, env, grant("u-lina", "staff", []))).toEqual({ success: false, error: "This connection may not use this tool" });
    expect(seen).toEqual([]);
  });

  it("tells the agent an extension's own error, and nothing else of a failure: never its secrets", async () => {
    const taken = await callTool(LINA, `${KEY}_taken`, {});
    expect(taken.answer).toEqual({ success: false, error: "taken with [secret]", code: "TAKEN" });
    const crash = await callTool(LINA, `${KEY}_crash`, {});
    expect(crash).toMatchObject({ isError: true, answer: { success: false, error: "The extension failed" } });
    const rows = await d1.db.select().from(schema.activityLogs);
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
  });

  it("refuses an answer past the limit, or one that is not JSON", async () => {
    expect((await callTool(LINA, `${KEY}_big`, {})).answer).toEqual({ success: false, error: `The extension answered more than ${TOOL_ANSWER_LIMIT} bytes` });
    expect((await callTool(LINA, `${KEY}_text`, {})).answer).toEqual({ success: false, error: "The extension did not answer JSON" });
  });

  it("is audited, success or not, with the extension it belongs to", async () => {
    await d1.db.delete(schema.activityLogs);
    await callTool(LINA, `${KEY}_summary`, { month: "2026-11" });
    await callTool(LINA, `${KEY}_summary`, { month: "nope" });
    const rows = await d1.db.select().from(schema.activityLogs).where(eq(schema.activityLogs.entityId, `${KEY}_summary`));
    expect(rows.map((row) => ({ action: row.action, actor: row.actorId, ...JSON.parse(row.metadata!) }))).toEqual([
      expect.objectContaining({ action: "mcp.tool_called", actor: "u-lina", extension: KEY, via: "mcp", ok: true, args: { month: "2026-11" } }),
      expect.objectContaining({ action: "mcp.tool_called", actor: "u-lina", extension: KEY, ok: false, error: expect.stringMatching(/^Invalid input/) }),
    ]);
  });
});

describe("the admin's switch", () => {
  function store() {
    const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
    app.use("*", async (c, next) => {
      c.env = env;
      await next();
    });
    app.use("/api/*", authMiddleware);
    app.onError(errorHandler);
    app.route("/api/extensions", extensionsRouter([sales], FROM_FOLDER, PREPARED));
    return app;
  }
  const request = async (key: string, init: RequestInit = {}, path = `/api/extensions/${KEY}/mcp`) => {
    const res = await store().request(path, { ...init, headers: { "X-API-Key": key, "content-type": "application/json" } });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  const put = (key: string, body: unknown, path?: string) => request(key, { method: "PUT", body: JSON.stringify(body) }, path);

  beforeEach(clearSwitch);

  it("lists each tool with its route, permission and risk, and the switch with the fingerprint to consent to", async () => {
    const { body } = await request("cod_lina", {}, "/api/extensions");
    expect(body.data[0].tools[0]).toEqual({ name: `${KEY}_summary`, title: "Sales summary", route: `POST /api/ext/${KEY}/summary`, permission: `${KEY}:view`, risk: "read" });
    expect(body.data[0].mcp).toEqual({ state: "not-turned-on", fingerprint: await fingerprint() });
  });

  it("turns them on only for the tools the admin was shown", async () => {
    expect((await put("cod_owner", { enabled: true })).status).toBe(400);
    const stale = await put("cod_owner", { enabled: true, fingerprint: `sha256:${"0".repeat(64)}` });
    expect(stale).toMatchObject({ status: 409, body: { code: "EXTENSION_TOOLS_CHANGED" } });
    expect((await readToolSettings(env.DB)).size).toBe(0);
    const on = await put("cod_owner", { enabled: true, fingerprint: await fingerprint() });
    expect(on).toMatchObject({ status: 200, body: { data: { key: KEY, state: "on", fingerprint: await fingerprint() } } });
    expect((await readToolSettings(env.DB)).get(KEY)).toEqual({ enabled: true, consent: await fingerprint() });
  });

  it("turns them off keeping the consent, and records who did each", async () => {
    await d1.db.delete(schema.activityLogs);
    await put("cod_owner", { enabled: true, fingerprint: await fingerprint() });
    const off = await put("cod_owner", { enabled: false });
    expect(off.body.data.state).toBe("off");
    expect((await readToolSettings(env.DB)).get(KEY)).toEqual({ enabled: false, consent: await fingerprint() });
    const rows = await d1.db.select().from(schema.activityLogs).where(eq(schema.activityLogs.entityId, KEY));
    expect(rows.map((row) => [row.action, row.actorId])).toEqual([
      ["extension.tools_enabled", "u-owner"],
      ["extension.tools_disabled", "u-owner"],
    ]);
  });

  it("is an admin's alone, and only for an extension with tools", async () => {
    expect((await put("cod_lina", { enabled: true, fingerprint: await fingerprint() })).status).toBe(403);
    expect((await readToolSettings(env.DB)).size).toBe(0);
    expect((await put("cod_owner", { enabled: false }, "/api/extensions/other/mcp")).status).toBe(404);
    expect((await put("cod_owner", { enabled: false, extra: 1 })).status).toBe(400);
  });
});
