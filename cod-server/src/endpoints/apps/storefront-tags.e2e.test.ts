/**
 * The Clarity and PostHog Apps, real D1 through the real routers: what the
 * merchant saves is what lands in the column, and exactly what the
 * storefront's `/store/config.tags` then serves. A tag that looks saved but
 * never reaches the pages is the failure nobody sees, so every claim here
 * reads the column or the storefront's own answer.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { TEST_MEDIA_VARS } from "@/test-utils/media";
import { signIn } from "@/test-utils/sign-in";
import * as schema from "@/db/schema";
import appsRouter from "./routes";
import storeRouter from "../store/routes";

let harness: TestD1;
const STORE_ID = "store-tags";
const NOW = () => new Date().toISOString();
const CLARITY_ID = "3t0wlogvdz";
const KEY = "phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF";
const EU_SNIPPET = `<script>!function(t,e){}(document,window.posthog||[]);posthog.init('${KEY}', { api_host: 'https://eu.i.posthog.com', defaults: '2026-08-30' })</script>`;
const CLARITY_CODE = `<script type="text/javascript">(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window, document, "clarity", "script", "${CLARITY_ID}");</script>`;

/** A staff member with these scopes: an admin would skip the scope check altogether. */
function mount(scopes: string[]) {
  const app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
  app.use("*", async (c, next) => {
    c.env = { DB: harness.raw, ...TEST_MEDIA_VARS } as never;
    c.set("storeId", STORE_ID);
    signIn(c, { id: "staff_tags", email: "staff@example.com", name: "Staff", role: "staff", status: "active", apiKey: "cod_staff", scopes } as never);
    await next();
  });
  app.onError(errorHandler);
  app.route("/api/apps", appsRouter);
  app.route("/store", storeRouter);
  return app;
}

let manager: OpenAPIHono<AppContext>;
let reader: OpenAPIHono<AppContext>;
let outsider: OpenAPIHono<AppContext>;

beforeAll(async () => {
  harness = await createTestD1();
  manager = mount(["clarity:read", "clarity:manage", "posthog:read", "posthog:manage"]);
  reader = mount(["clarity:read", "posthog:read"]);
  outsider = mount(["whatsapp-button:read", "whatsapp-button:manage"]);
}, 120_000);

afterAll(async () => harness?.dispose());

beforeEach(async () => {
  await harness.db.delete(schema.stores);
  await harness.db.insert(schema.stores).values({ id: STORE_ID, name: "Store", lang: "ar", createdAt: NOW(), updatedAt: NOW() });
});

const call = async (app: OpenAPIHono<AppContext>, method: string, path: string, body?: unknown) => {
  const res = await app.request(path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
};
const columns = async () => (await harness.db.select({ clarity: schema.stores.clarityJson, posthog: schema.stores.posthogJson }).from(schema.stores).where(eq(schema.stores.id, STORE_ID)).get())!;
const storefrontTags = async () => (await call(manager, "GET", "/store/config")).json.data.tags;
const status = async (key: string) => (await call(manager, "GET", "/api/apps")).json.data.find((app: { key: string }) => app.key === key)?.status;

describe("the Clarity App", () => {
  it("starts not set up, with no tag on the storefront", async () => {
    expect((await call(manager, "GET", "/api/apps/clarity")).json.data).toEqual({ setup: null, preview: null });
    expect(await status("clarity")).toBe("not_set_up");
    expect(await storefrontTags()).toEqual({ clarity: null, posthog: null });
  });

  it("takes the id from Clarity's tracking code, and the storefront serves exactly its preview", async () => {
    const saved = await call(manager, "PUT", "/api/apps/clarity", { projectId: CLARITY_CODE });
    expect(saved.status).toBe(200);
    expect(saved.json.data).toEqual({ setup: { enabled: true, projectId: CLARITY_ID }, preview: { projectId: CLARITY_ID } });
    expect(JSON.parse((await columns()).clarity!)).toEqual({ enabled: true, projectId: CLARITY_ID });
    expect((await storefrontTags()).clarity).toEqual(saved.json.data.preview);
    expect(await status("clarity")).toBe("on");
  });

  it("turned off keeps its id and leaves the storefront; removed, it is forgotten", async () => {
    await call(manager, "PUT", "/api/apps/clarity", { projectId: CLARITY_ID });
    const off = await call(manager, "PUT", "/api/apps/clarity", { projectId: CLARITY_ID, enabled: false });
    expect(off.json.data).toEqual({ setup: { enabled: false, projectId: CLARITY_ID }, preview: null });
    expect((await storefrontTags()).clarity).toBeNull();
    expect(await status("clarity")).toBe("off");

    expect((await call(manager, "DELETE", "/api/apps/clarity")).status).toBe(200);
    expect((await columns()).clarity).toBeNull();
    expect(await status("clarity")).toBe("not_set_up");
  });

  it("refuses an id it cannot use, saying why, and keeps what was saved", async () => {
    await call(manager, "PUT", "/api/apps/clarity", { projectId: CLARITY_ID });
    const before = await columns();
    const refused = await call(manager, "PUT", "/api/apps/clarity", { projectId: "Not An Id", extra: 1 });
    expect(refused.status).toBe(400);
    expect(refused.json.context.issues.map((issue: { path: string; code: string }) => `${issue.path}:${issue.code}`)).toEqual(["extra:UNKNOWN_KEY", "projectId:INVALID_PROJECT_ID"]);
    expect(await columns()).toEqual(before);
  });

  it("needs clarity:manage to change it, clarity:read to see it", async () => {
    expect((await call(reader, "GET", "/api/apps/clarity")).status).toBe(200);
    expect((await call(reader, "PUT", "/api/apps/clarity", { projectId: CLARITY_ID })).status).toBe(403);
    expect((await call(reader, "DELETE", "/api/apps/clarity")).status).toBe(403);
    expect((await call(outsider, "GET", "/api/apps/clarity")).status).toBe(403);
    expect((await columns()).clarity).toBeNull();
  });
});

describe("the PostHog App", () => {
  const ON = { enabled: true, projectKey: KEY, region: "eu", recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true };

  it("starts not set up, and offers the server's choices", async () => {
    const { json } = await call(manager, "GET", "/api/apps/posthog");
    expect(json.data.setup).toBeNull();
    expect(json.data.preview).toBeNull();
    expect(json.data.choices).toEqual({
      regions: ["eu", "us"],
      recordShares: [1, 0.5, 0.25, 0.1],
      defaults: { enabled: true, recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true },
    });
    expect(await status("posthog")).toBe("not_set_up");
  });

  it("takes the key and the region from PostHog's snippet; the storefront serves exactly its preview", async () => {
    const saved = await call(manager, "PUT", "/api/apps/posthog", { projectKey: EU_SNIPPET });
    expect(saved.status).toBe(200);
    expect(saved.json.data.setup).toEqual(ON);
    const { enabled: _enabled, ...tag } = ON;
    expect(saved.json.data.preview).toEqual(tag);
    expect(JSON.parse((await columns()).posthog!)).toEqual(ON);
    expect((await storefrontTags()).posthog).toEqual(tag);
    expect(await status("posthog")).toBe("on");
  });

  it("carries every choice the merchant makes to the storefront", async () => {
    const chosen = { projectKey: KEY, region: "us", recordSessions: false, recordShare: 0.25, recordTypedText: false, captureClicks: false };
    expect((await call(manager, "PUT", "/api/apps/posthog", chosen)).status).toBe(200);
    expect((await storefrontTags()).posthog).toEqual(chosen);
  });

  it("never assumes the region", async () => {
    const refused = await call(manager, "PUT", "/api/apps/posthog", { projectKey: KEY });
    expect(refused.status).toBe(400);
    expect(refused.json.context.issues).toEqual([expect.objectContaining({ path: "region", code: "REGION_REQUIRED" })]);
    const contradicted = await call(manager, "PUT", "/api/apps/posthog", { projectKey: EU_SNIPPET, region: "us" });
    expect(contradicted.json.context.issues).toEqual([expect.objectContaining({ path: "region", code: "REGION_MISMATCH" })]);
    expect((await columns()).posthog).toBeNull();
  });

  it("turned off leaves the storefront and keeps its setup; removed, it is forgotten", async () => {
    await call(manager, "PUT", "/api/apps/posthog", ON);
    await call(manager, "PUT", "/api/apps/posthog", { ...ON, enabled: false, recordShare: 0.5 });
    expect((await storefrontTags()).posthog).toBeNull();
    expect(await status("posthog")).toBe("off");
    expect((await call(manager, "GET", "/api/apps/posthog")).json.data.setup).toEqual({ ...ON, enabled: false, recordShare: 0.5 });

    expect((await call(manager, "DELETE", "/api/apps/posthog")).status).toBe(200);
    expect((await columns()).posthog).toBeNull();
    expect(await status("posthog")).toBe("not_set_up");
  });

  it("needs posthog:manage to change it, posthog:read to see it", async () => {
    expect((await call(reader, "GET", "/api/apps/posthog")).status).toBe(200);
    expect((await call(reader, "PUT", "/api/apps/posthog", ON)).status).toBe(403);
    expect((await call(outsider, "GET", "/api/apps/posthog")).status).toBe(403);
    expect((await columns()).posthog).toBeNull();
  });
});

describe("the storefront's tags", () => {
  it("never carry the raw columns, and a column holding nonsense serves no tag rather than failing the store", async () => {
    await harness.db.update(schema.stores).set({ clarityJson: "{not json", posthogJson: JSON.stringify({ projectKey: KEY, region: "asia" }) }).where(eq(schema.stores.id, STORE_ID));
    const { status: code, json } = await call(manager, "GET", "/store/config");
    expect(code).toBe(200);
    expect(json.data.tags).toEqual({ clarity: null, posthog: null });
    expect(JSON.stringify(json)).not.toMatch(/clarityJson|posthogJson|clarity_json|posthog_json/);
    expect(await status("clarity")).toBe("needs_attention");
    expect(await status("posthog")).toBe("needs_attention");
  });

  it("are both served, side by side, when both Apps are on", async () => {
    await call(manager, "PUT", "/api/apps/clarity", { projectId: CLARITY_ID });
    await call(manager, "PUT", "/api/apps/posthog", { projectKey: KEY, region: "eu" });
    const tags = await storefrontTags();
    expect(tags.clarity).toEqual({ projectId: CLARITY_ID });
    expect(tags.posthog).toMatchObject({ projectKey: KEY, region: "eu" });
  });
});
