/**
 * Ads reporting's connections and ad accounts on real D1, through the API,
 * with Meta played by the fake Graph (recorded real answers): a token is
 * checked, kept and never returned; refusals say what to do; following an
 * account starts its sync; "sync now" cannot be pressed twice in a row;
 * removing a token keeps the history; and who may see and who may change.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "drizzle-orm";
import type { AppContext, AuthUser } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { apiAs, staff } from "@/test-utils/api";
import { graphOrigin, runMetaSync } from "@/marketing/meta-runner";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";
import { fakeGraph, FAKE_ACCOUNTS } from "../../../../cod-shared/marketing/meta/fake-graph";
import { META_GRAPH_ORIGIN } from "../../../../cod-shared/marketing/meta/graph";
import marketingRouter from "./routes";

const TOKEN = "EAAfakeTokenForTheTests0123456789";
let d1: TestD1;
const ROUTERS: Record<string, OpenAPIHono<AppContext>> = { "/api/marketing": marketingRouter };
const OWNER: AuthUser = { ...staff([SCOPES.META_READ, SCOPES.META_MANAGE]), id: "u-owner", name: "Owner" };
const owner = () => apiAs(d1, OWNER, ROUTERS);
const reader = () => apiAs(d1, { ...staff([SCOPES.META_READ]), id: "u-reader", name: "Reader" } as AuthUser, ROUTERS);
const nobody = () => apiAs(d1, { ...staff([SCOPES.ORDERS_READ]), id: "u-none", name: "None" } as AuthUser, ROUTERS);
const NOW = new Date("2026-10-24T10:00:00.000Z");
let fake = fakeGraph({ token: TOKEN });

beforeAll(async () => {
  d1 = await createTestD1();
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  await d1?.dispose();
});
beforeEach(async () => {
  vi.setSystemTime(NOW);
  fake = fakeGraph({ token: TOKEN });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => fake.fetch(input, init));
  for (const table of ["activity_logs", "marketing_daily", "marketing_daily_regions", "marketing_objects", "marketing_sync_runs", "marketing_accounts", "marketing_connections"]) await d1.db.run(sql.raw(`DELETE FROM ${table}`));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const connect = async (token = TOKEN, label = "Main BM") => owner().post("/api/marketing/meta/connections", { label, token });

describe("connecting a token", () => {
  it("checks it with Meta, keeps it with every ad account it opens, and never sends it back", async () => {
    const answer = await connect();
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    expect(answer.body.data.connection).toMatchObject({ label: "Main BM", status: "ok", tokenType: "SYSTEM_USER", expiresAt: null, scopes: ["ads_read", "public_profile"] });
    expect(answer.body.data.accounts.length).toBe(23);
    expect(answer.body.data.accounts.every((a: { followed: boolean }) => !a.followed)).toBe(true);
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
    expect(JSON.stringify((await owner().get("/api/marketing/meta/connections")).body)).not.toContain(TOKEN);
    expect(JSON.stringify((await owner().get("/api/marketing/meta/accounts")).body)).not.toContain(TOKEN);
    expect(await d1.raw.prepare("SELECT action, entity_label FROM activity_logs").all()).toMatchObject({ results: [{ action: "ads.connected", entity_label: "Main BM" }] });
  });

  it("says what is wrong: a token Meta refuses, one that cannot read ads, Meta not answering, not a token at all", async () => {
    const refused = await connect("EAAanotherTokenMetaDoesNotKnow1234");
    expect(refused).toMatchObject({ status: 422, body: { code: "ADS_TOKEN_REFUSED" } });
    fake = fakeGraph({ token: TOKEN, scopes: ["public_profile", "pages_show_list"] });
    expect(await connect()).toMatchObject({ status: 422, body: { code: "ADS_TOKEN_CANNOT_READ" } });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await connect()).toMatchObject({ status: 503, body: { code: "ADS_PLATFORM_UNAVAILABLE" } });
    expect((await connect("short")).status).toBe(400);
    expect((await connect("EAA token with spaces in it 1234567")).status).toBe(400);
    expect((await d1.raw.prepare("SELECT count(*) AS n FROM marketing_connections").first())!.n).toBe(0);
  });

  it("takes a new token after checking it, and a new name", async () => {
    const { body } = await connect();
    const id = body.data.connection.id;
    expect((await owner().patch(`/api/marketing/meta/connections/${id}`, { token: "EAAunknownTokenNotAccepted123456" })).body).toMatchObject({ code: "ADS_TOKEN_REFUSED" });
    const NEW = "EAAtheNewTokenThatWorks9876543210";
    fake = fakeGraph({ token: NEW });
    const renamed = await owner().patch(`/api/marketing/meta/connections/${id}`, { token: NEW, label: "Second BM" });
    expect(renamed).toMatchObject({ status: 200, body: { data: { label: "Second BM", status: "ok" } } });
    expect((await d1.raw.prepare("SELECT access_token FROM marketing_connections WHERE id = ?").bind(id).first())!.access_token).toBe(NEW);
    expect((await owner().patch(`/api/marketing/meta/connections/${id}`, {})).status).toBe(400);
    expect((await owner().patch("/api/marketing/meta/connections/nope", { label: "x" })).status).toBe(404);
  });

  it("marks a connection broken when Meta refuses its token on a check", async () => {
    const id = (await connect()).body.data.connection.id;
    fake = fakeGraph({ token: "rotated-elsewhere-token-000000000" });
    const checked = await owner().post(`/api/marketing/meta/connections/${id}/check`);
    expect(checked.status).toBe(200);
    expect(checked.body.data.connection).toMatchObject({ status: "broken", errorKind: "token" });
  });
});

describe("following an ad account", () => {
  it("starts its sync at once, within one request's budget, and the account says how far it got", async () => {
    await connect();
    const followed = await owner().patch(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}`, { followed: true, backfillDays: 60 });
    expect(followed.status, JSON.stringify(followed.body)).toBe(200);
    expect(followed.body.data).toMatchObject({ followed: true, backfillFrom: "2026-08-25", lastRun: { cause: "follow" } });
    expect(followed.body.data.lastRun.calls).toBeLessThanOrEqual(15);
    const days = await d1.raw.prepare("SELECT count(*) AS n FROM marketing_daily").first();
    expect(Number(days!.n)).toBeGreaterThan(0);
    expect(await d1.raw.prepare("SELECT action FROM activity_logs ORDER BY rowid").all()).toMatchObject({ results: [{ action: "ads.connected" }, { action: "ads.account_followed" }] });
  });

  it("refuses a second sync within two minutes, then takes it", async () => {
    await connect();
    await owner().patch(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}`, { followed: true });
    const again = await owner().post(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}/sync`);
    expect(again).toMatchObject({ status: 429, body: { code: "ADS_SYNC_TOO_SOON" } });
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 60_000 + 1_000));
    expect((await owner().post(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}/sync`)).status).toBe(202);
    expect((await owner().post(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.dzdLeads}/sync`)).body).toMatchObject({ code: "ADS_ACCOUNT_NOT_CONNECTED" });
    expect((await owner().post("/api/marketing/meta/accounts/123/sync")).status).toBe(404);
  });

  it("keeps the history when the token is removed, and will not follow the account again without one", async () => {
    const id = (await connect()).body.data.connection.id;
    await owner().patch(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}`, { followed: true });
    const before = await d1.raw.prepare("SELECT count(*) AS n, sum(spend_micros) AS s FROM marketing_daily").first();
    expect((await owner().delete(`/api/marketing/meta/connections/${id}`)).status).toBe(200);
    expect(await d1.raw.prepare("SELECT count(*) AS n, sum(spend_micros) AS s FROM marketing_daily").first()).toEqual(before);
    const account = (await owner().get("/api/marketing/meta/accounts")).body.data.find((a: { accountId: string }) => a.accountId === FAKE_ACCOUNTS.usdSales);
    expect(account).toMatchObject({ followed: false, connectionId: null });
    expect((await owner().patch(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}`, { followed: true })).body).toMatchObject({ code: "ADS_ACCOUNT_NOT_CONNECTED" });
    expect((await owner().delete(`/api/marketing/meta/connections/${id}`)).status).toBe(404);
  });
});

describe("the scheduled sync", () => {
  it("starts no account it has no budget left for", async () => {
    await connect();
    for (const id of [FAKE_ACCOUNTS.usdSales, FAKE_ACCOUNTS.dzdLeads]) await d1.raw.prepare("UPDATE marketing_accounts SET followed = 1 WHERE account_id = ?").bind(id).run();
    const outcomes = await runMetaSync({ DB: d1.raw }, { cause: "schedule", now: NOW, budget: { external: 3, services: 300 }, fetch: fake.fetch });
    expect(outcomes).toHaveLength(1);
    expect((await d1.raw.prepare("SELECT count(*) AS n FROM marketing_sync_runs").first())!.n).toBe(1);
  });
});

describe("who may", () => {
  it("see with meta:read, change only with meta:manage", async () => {
    await connect();
    expect((await reader().get("/api/marketing/meta/connections")).status).toBe(200);
    expect((await reader().get("/api/marketing/meta/accounts")).status).toBe(200);
    expect((await reader().post("/api/marketing/meta/connections", { label: "x", token: TOKEN })).status).toBe(403);
    expect((await reader().patch(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}`, { followed: true })).status).toBe(403);
    expect((await reader().post(`/api/marketing/meta/accounts/${FAKE_ACCOUNTS.usdSales}/sync`)).status).toBe(403);
    expect((await nobody().get("/api/marketing/meta/accounts")).status).toBe(403);
  });
});

describe("graphOrigin", () => {
  it("takes a local fake only on a loopback address", () => {
    expect(graphOrigin({})).toBe(META_GRAPH_ORIGIN);
    expect(graphOrigin({ META_GRAPH_URL: "http://127.0.0.1:8799/" })).toBe("http://127.0.0.1:8799");
    expect(graphOrigin({ META_GRAPH_URL: "http://localhost:8799" })).toBe("http://localhost:8799");
    expect(graphOrigin({ META_GRAPH_URL: "https://evil.example" })).toBe(META_GRAPH_ORIGIN);
    expect(graphOrigin({ META_GRAPH_URL: "http://127.0.0.1.evil.example" })).toBe(META_GRAPH_ORIGIN);
    expect(graphOrigin({ META_GRAPH_URL: "not a url" })).toBe(META_GRAPH_ORIGIN);
  });
});
