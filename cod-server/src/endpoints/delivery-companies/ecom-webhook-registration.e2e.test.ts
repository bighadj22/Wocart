/**
 * Turning E-com Delivery's webhook on and off, through the real routes on
 * real D1, with E-com's API answered at the network edge. The account has one
 * webhook: one going elsewhere is replaced only when the merchant says so,
 * and turning ours off never removes someone else's.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { signIn } from "@/test-utils/sign-in";
import * as schema from "@/db/schema";
import deliveryCompaniesRouter from "./routes";

const dbModule = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/db", () => dbModule);

let d1: TestD1;
let app: OpenAPIHono<AppContext>;
const realFetch = globalThis.fetch;
const T0 = "2026-10-25T08:00:00.000Z";
const OURS = "https://api.store.test/webhooks/ecom_delivery";
let ecom: {
  subscription: { actif: boolean; url: string | null; events: string[]; secret?: string };
  test: Response | null;
  calls: Array<{ method: string; path: string; body: unknown }>;
};

beforeAll(async () => {
  d1 = await createTestD1();
  app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    signIn(c, { id: "staff_1", email: "s@example.com", name: "Staff", role: "admin", status: "active", apiKey: "k", scopes: ["*"] } as never);
    await next();
  });
  app.onError(errorHandler);
  app.route("/api/delivery-companies", deliveryCompaniesRouter);
}, 120_000);

afterAll(async () => d1?.dispose());

beforeEach(async () => {
  dbModule.getDb.mockReturnValue(d1.db);
  await d1.db.delete(schema.activityLogs);
  await d1.db.delete(schema.deliveryCompanies);
  await d1.db.insert(schema.deliveryCompanies).values({
    id: "ecom", name: "E-com Delivery", nameAr: "-", code: "ecom_delivery", provider: "ecom_delivery", apiToken: "token", apiUserGuid: "key",
    active: true, createdAt: T0, updatedAt: T0,
  });
  ecom = { subscription: { actif: false, url: null, events: [] }, test: null, calls: [] };
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(url));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const path = pathname.replace("/api_v2", "");
    ecom.calls.push({ method, path, body });
    const headers = new Headers(init?.headers);
    if (headers.get("X-API-Key") !== "key" || headers.get("X-API-Token") !== "token") return Response.json({ error: { code: "api_non_autorise" } }, { status: 401 });
    const visible = () => ({ actif: ecom.subscription.actif, url: ecom.subscription.url, events: ecom.subscription.events });
    if (path === "/webhook" && method === "GET") return Response.json(visible());
    if (path === "/webhook" && method === "PUT") {
      if (typeof body.secret === "string" && body.secret.length > 50) {
        return Response.json({ error: { code: "validation", message: "Données invalides", details: [{ champ: "secret", raison: "String should have at most 50 characters" }] } }, { status: 422 });
      }
      ecom.subscription = { actif: body.active, url: body.url, events: body.events, secret: body.secret };
      return Response.json(visible());
    }
    if (path === "/webhook" && method === "DELETE") {
      ecom.subscription = { actif: false, url: null, events: [] };
      return Response.json(visible());
    }
    if (path === "/webhook/test" && method === "POST") return ecom.test ?? Response.json({ ok: true, detail: "HTTP 200", event: body.event });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = (vars: Record<string, string> = { WORKER_SELF_URL: "https://api.store.test/" }) => ({ DB: d1.raw, ...vars }) as never;
const call = (method: "POST" | "DELETE", body?: unknown, vars?: Record<string, string>) =>
  app.request(
    "/api/delivery-companies/ecom/webhook/register",
    { method, ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}) },
    env(vars),
    { waitUntil() {}, passThroughOnException() {} } as never,
  );
const company = async () => (await d1.db.select().from(schema.deliveryCompanies).where(eq(schema.deliveryCompanies.id, "ecom")).get())!;

describe("turning E-com's webhook on", () => {
  it("subscribes the account to every situation, at this server, with a new secret kept here, then sends a test event", async () => {
    const res = await call("POST");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ success: true, webhookUrl: OURS, endpointId: OURS, test: { ok: true, detail: "HTTP 200" } });
    expect(ecom.subscription).toMatchObject({ actif: true, url: OURS, events: ["*"] });
    const row = await company();
    expect(row.webhookSecret).toMatch(/^[0-9a-f]{48}$/);
    expect(ecom.subscription.secret).toBe(row.webhookSecret);
    expect(row.webhookEndpointId).toBe(OURS);
    expect(JSON.parse(row.providerConfig!)).toEqual({ webhook: true });
    expect(ecom.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /webhook", "PUT /webhook", "POST /webhook/test"]);
  });

  it("a tunnel's origin wins over the server's own, for a local server", async () => {
    const res = await call("POST", undefined, { WORKER_SELF_URL: "https://localhost:8787/", CARRIER_WEBHOOKS_ORIGIN: "https://name.trycloudflare.com" });
    expect(res.status).toBe(200);
    expect(ecom.subscription.url).toBe("https://name.trycloudflare.com/webhooks/ecom_delivery");
  });

  it("an address E-com cannot reach is refused before anything is sent", async () => {
    const unreachable: Array<Record<string, string>> = [{ WORKER_SELF_URL: "http://api.store.test/" }, { WORKER_SELF_URL: "https://localhost:8787/" }, { WORKER_SELF_URL: "https://127.0.0.1:8787/" }, {}];
    for (const vars of unreachable) {
      const res = await call("POST", undefined, vars);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe("CARRIER_WEBHOOK_NEEDS_PUBLIC_URL");
    }
    expect(ecom.calls).toEqual([]);
    expect((await company()).webhookSecret).toBeNull();
  });

  it("an account whose webhook goes elsewhere is left as it is, and the address is in the refusal", async () => {
    ecom.subscription = { actif: true, url: "https://merchant-tool.example/hook", events: ["Livrée"] };
    const res = await call("POST");
    expect(res.status).toBe(409);
    const json = (await res.json()) as { code: string; context: { url: string } };
    expect(json.code).toBe("CARRIER_WEBHOOK_TAKEN");
    expect(json.context.url).toBe("https://merchant-tool.example/hook");
    expect(ecom.subscription.url).toBe("https://merchant-tool.example/hook");
    expect(ecom.calls.map((c) => c.method)).toEqual(["GET"]);
    expect((await company()).webhookSecret).toBeNull();
  });

  it("replaces it when the merchant says so", async () => {
    ecom.subscription = { actif: false, url: "https://merchant-tool.example/hook", events: [] };
    const res = await call("POST", { replace: true });
    expect(res.status).toBe(200);
    expect(ecom.subscription).toMatchObject({ actif: true, url: OURS });
  });

  it("turning it on again changes the secret, and E-com holds the new one", async () => {
    await call("POST");
    const first = (await company()).webhookSecret;
    expect((await call("POST")).status).toBe(200);
    expect((await company()).webhookSecret).not.toBe(first);
    expect(ecom.subscription.secret).toBe((await company()).webhookSecret);
  });

  it("a test event that does not arrive leaves the webhook on, and says why", async () => {
    ecom.test = Response.json({ ok: false, detail: "HTTP 502", event: "EnCours" });
    const res = await call("POST");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { test: unknown }).test).toEqual({ ok: false, detail: "HTTP 502" });
    expect(JSON.parse((await company()).providerConfig!)).toEqual({ webhook: true });
  });

  it("keys E-com refuses are said as such, and nothing is kept", async () => {
    await d1.db.update(schema.deliveryCompanies).set({ apiToken: "wrong" }).where(eq(schema.deliveryCompanies.id, "ecom"));
    const res = await call("POST");
    expect(((await res.json()) as { code: string }).code).toBe("CARRIER_AUTH_FAILED");
    expect((await company()).webhookSecret).toBeNull();
  });
});

const logged = async () => (await d1.db.select().from(schema.activityLogs).all()).map((row) => [row.action, row.entityType, row.entityLabel, JSON.parse(row.metadata!)]);

describe("turning it off", () => {
  it("removes the account's subscription and goes back to being pulled only", async () => {
    await call("POST");
    const res = await call("DELETE");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, removedAtCarrier: true });
    expect(ecom.subscription).toMatchObject({ actif: false, url: null });
    const row = await company();
    expect(row).toMatchObject({ webhookSecret: null, webhookEndpointId: null });
    expect(JSON.parse(row.providerConfig!)).toEqual({});
    expect(await logged()).toEqual([true, false].map((webhook) => ["delivery_company.updated", "delivery_company", "E-com Delivery", { webhook }]));
  });

  it("leaves a subscription the merchant has since pointed elsewhere", async () => {
    await call("POST");
    ecom.subscription = { actif: true, url: "https://merchant-tool.example/hook", events: ["*"] };
    const res = await call("DELETE");
    expect(await res.json()).toEqual({ success: true, removedAtCarrier: false });
    expect(ecom.subscription.url).toBe("https://merchant-tool.example/hook");
    expect(ecom.calls.at(-1)!.method).toBe("GET");
    expect((await company()).webhookSecret).toBeNull();
  });
});
