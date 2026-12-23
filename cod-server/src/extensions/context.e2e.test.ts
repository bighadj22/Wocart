/**
 * What an extension's code is handed, on real D1: only what its passport
 * opens, never more than the member it acts for holds, and no way out to a
 * host, a secret or a scope it did not declare.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import type { Env } from "@/types/env";
import { SCOPES } from "../../../cod-shared/rbac/scopes";
import { defineExtension, type ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { syncExtensionIndexes } from "../../../cod-shared/extensions/storage";
import { NO_STATE } from "../../../cod-shared/extensions/state";
import { ownerSecrets } from "./gate";
import { values } from "@/test-utils/extensions";
import { extensionContext, redactSecrets, type ContextMember, type ExtensionAccessError } from "./context";

let d1: TestD1;
const words = (text: string) => ({ ar: text, en: text, fr: text });
const BARE = defineExtension({ key: "bare", name: "Bare", version: "1.0.0", publisher: "Test", platform: ">=10.0.0", about: words("Nothing"), permissions: {} });
const FULL = defineExtension({
  key: "affiliates",
  name: "Affiliates",
  version: "2.1.0",
  publisher: "Test",
  platform: ">=10.0.0",
  about: words("Partners"),
  permissions: { view: words("See partners") },
  storage: { partners: { indexes: ["code"] } },
  scopes: [SCOPES.ORDERS_UPDATE, SCOPES.PRODUCTS_READ],
  hosts: ["api.chargily.io", "*.posthog.com"],
  secrets: { CHARGILY_KEY: words("key"), BETTER_AUTH_SECRET: words("not the platform's"), SHORT: words("short") },
  storeDb: true,
});
const ENV = (extra: Record<string, string> = {}) =>
  ({ DB: d1.raw, BETTER_AUTH_URL: "https://admin.shop.dz", WORKER_SELF_URL: "https://api.shop.dz", BETTER_AUTH_SECRET: "platform-secret-value", MEDIA_DELIVERY: "direct", MEDIA_ORIGIN: "https://media.shop.dz", ...extra }) as unknown as Env;
const agent: ContextMember = { id: "u1", name: "Amina", email: "amina@shop.dz", role: "staff" as const, scopes: [SCOPES.ORDERS_READ, SCOPES.PRODUCTS_READ, "affiliates:view"] };

type Call = { url: string; init: RequestInit };
const fakeFetch = (answers: Response[]) => {
  const calls: Call[] = [];
  const send = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return answers.shift() ?? new Response("ok");
  }) as unknown as typeof fetch;
  return { calls, send };
};
const redirect = (status: number, location: string) => new Response(null, { status, headers: { location } });
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as ExtensionAccessError).code ?? String(error);
  }
  return "resolved";
};
const contextOf = async (passport: ExtensionPassport, member: ContextMember | null = agent, extra: Record<string, string> = {}, send?: typeof fetch, holdsDatabase = true) =>
  extensionContext({ passport, env: ENV(extra), member, origin: "dashboard", holdsDatabase, values: { ...values(), secrets: await ownerSecrets(passport, ENV(extra), NO_STATE) }, ...(send ? { fetch: send } : {}) });

beforeAll(async () => {
  d1 = await createTestD1();
  await d1.raw.prepare("INSERT INTO stores (id, name, domain, created_at, updated_at) VALUES ('s1', 'Maison', 'maison.dz', ?1, ?1)").bind("2026-12-08T10:00:00.000Z").run();
  await syncExtensionIndexes(d1.raw, "affiliates", FULL.storage!);
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

describe("an extension's ctx", () => {
  it("holds only what its passport opens: no storage, secret, fetch or database it did not declare", async () => {
    const bare = await contextOf(BARE);
    expect(Object.keys(bare).sort()).toEqual(["extension", "member", "scopes", "settings", "store", "urls"]);
    for (const part of ["storage", "secret", "fetch", "db"]) expect(part in bare).toBe(false);
    expect(bare.scopes).toEqual([]);
    const full = await contextOf(FULL);
    expect(Object.keys(full).sort()).toEqual(["data", "db", "extension", "fetch", "member", "scopes", "secret", "settings", "storage", "store", "urls"]);
    expect(full.db).toBe(d1.raw);
    expect("db" in (await contextOf(FULL, agent, {}, undefined, false))).toBe(false);
  });

  it("says which store, extension and addresses it runs with", async () => {
    const ctx = await contextOf(FULL);
    expect(ctx.extension).toEqual({ key: "affiliates", version: "2.1.0" });
    expect(ctx.store).toEqual({ id: "s1", name: "Maison", domain: "maison.dz", media: { kind: "direct", origin: "https://media.shop.dz" } });
    expect(ctx.urls).toEqual({ dashboard: "https://admin.shop.dz", api: "https://api.shop.dz" });
  });

  it("gives the dashboard's and the API's origins, as a store configures them: sign-in under /api/auth, the API with a trailing slash", async () => {
    const ctx = await contextOf(FULL, agent, { BETTER_AUTH_URL: "https://admin.shop.dz/api/auth", WORKER_SELF_URL: "https://api.shop.dz/" });
    expect(ctx.urls).toEqual({ dashboard: "https://admin.shop.dz", api: "https://api.shop.dz" });
  });

  it("cannot be changed by the extension's code to reach more", async () => {
    const ctx = await contextOf(BARE);
    expect(() => Object.assign(ctx, { db: d1.raw })).toThrow(TypeError);
    expect(() => (ctx.scopes as string[]).push(SCOPES.TEAM_MANAGE)).toThrow(TypeError);
    expect(() => Object.assign(ctx.member!, { can: () => true })).toThrow(TypeError);
    expect(() => Object.assign(ctx.store, { id: "other" })).toThrow(TypeError);
  });

  it("uses only the scopes both it and the member hold", async () => {
    expect([...(await contextOf(FULL)).scopes].sort()).toEqual([SCOPES.ORDERS_READ, SCOPES.PRODUCTS_READ]);
    expect([...(await contextOf(FULL, { ...agent, scopes: ["*"] })).scopes].sort()).toEqual([SCOPES.ORDERS_READ, SCOPES.ORDERS_UPDATE, SCOPES.PRODUCTS_READ]);
    expect([...(await contextOf(FULL, { ...agent, scopes: [SCOPES.TEAM_MANAGE, SCOPES.ORDERS_UPDATE] })).scopes]).toEqual([SCOPES.ORDERS_UPDATE]);
    expect([...(await contextOf(FULL, null)).scopes].sort()).toEqual([SCOPES.ORDERS_READ, SCOPES.ORDERS_UPDATE, SCOPES.PRODUCTS_READ]);
    expect([...(await contextOf(BARE, { ...agent, scopes: ["*"] })).scopes]).toEqual([]);
  });

  it("tells the member's own permissions apart from the extension's", async () => {
    const ctx = await contextOf(FULL);
    expect(ctx.member).toMatchObject({ id: "u1", name: "Amina", email: "amina@shop.dz" });
    expect(ctx.member!.can("affiliates:view")).toBe(true);
    expect(ctx.member!.can(SCOPES.ORDERS_UPDATE)).toBe(false);
    expect((await contextOf(FULL, null)).member).toBeNull();
  });

  it("keeps its documents under its own key", async () => {
    const ctx = await contextOf(FULL);
    await ctx.storage!.collection("partners").put("p1", { code: "AMINA10" });
    expect(await d1.raw.prepare("SELECT extension_key AS k FROM extension_data WHERE id = 'p1'").first()).toEqual({ k: "affiliates" });
  });
});

describe("its secrets", () => {
  it("reads a declared secret from its own name, never the platform's", async () => {
    const ctx = await contextOf(FULL, agent, { EXT_AFFILIATES__CHARGILY_KEY: "live-key-123456" });
    expect(ctx.secret!("CHARGILY_KEY")).toBe("live-key-123456");
    expect(await code((async () => ctx.secret!("BETTER_AUTH_SECRET"))())).toBe("SECRET_MISSING");
    expect(await code((async () => ctx.secret!("CHARGILY_KEY_2"))())).toBe("SECRET_UNDECLARED");
    expect(await code((async () => ctx.secret!("BETTER_AUTH_URL"))())).toBe("SECRET_UNDECLARED");
  });

  it("names where to set a missing secret, never a value", async () => {
    const ctx = await contextOf(FULL, agent, { EXT_AFFILIATES__CHARGILY_KEY: "" });
    expect(() => ctx.secret!("CHARGILY_KEY")).toThrow(/its secret "CHARGILY_KEY" is not set; type it on the extension's page, or set EXT_AFFILIATES__CHARGILY_KEY$/);
  });

  it("are hidden in anything it reports", async () => {
    const env = ENV({ EXT_AFFILIATES__CHARGILY_KEY: "live-key-123456", EXT_AFFILIATES__SHORT: "abc", EXT_OTHER__KEY: "other-secret-value" });
    const text = "failed with live-key-123456 at live-key-123456/x; abc; platform-secret-value; other-secret-value";
    expect(redactSecrets(await ownerSecrets(FULL, env, NO_STATE), text)).toBe("failed with [secret] at [secret]/x; abc; platform-secret-value; other-secret-value");
    expect(redactSecrets(await ownerSecrets(BARE, env, NO_STATE), text)).toBe(text);
  });

  it("are hidden whole when one begins like another", () => {
    expect(redactSecrets(new Map([["SHORT", "sk_live"], ["LONG", "sk_live_123456"]]), "refused sk_live_123456, then sk_live")).toBe("refused [secret], then [secret]");
  });
});

describe("its fetch", () => {
  it("reaches a declared host over https, and nothing else", async () => {
    const { calls, send } = fakeFetch([]);
    const ctx = await contextOf(FULL, agent, {}, send);
    expect(await (await ctx.fetch!("https://api.chargily.io/v2/checkouts", { method: "POST" })).text()).toBe("ok");
    await ctx.fetch!(new URL("https://eu.posthog.com/capture"));
    expect(calls.map((call) => call.url)).toEqual(["https://api.chargily.io/v2/checkouts", "https://eu.posthog.com/capture"]);
    expect(calls[0]!.init).toMatchObject({ method: "POST", redirect: "manual" });
    for (const url of ["https://evil.com/", "https://posthog.com/", "https://api.chargily.io.evil.com/", "not a url"]) expect(await code(ctx.fetch!(url)), url).toBe("HOST_UNDECLARED");
    for (const url of ["http://api.chargily.io/", "https://api.chargily.io:8443/", "https://user:pass@api.chargily.io/", "ftp://api.chargily.io/"]) expect(await code(ctx.fetch!(url)), url).toBe("NOT_HTTPS");
    expect(await code(ctx.fetch!(new Request("https://api.chargily.io/") as never))).toBe("HOST_UNDECLARED");
    expect(calls).toHaveLength(2);
  });

  it("checks every redirect again, and never follows one off its hosts", async () => {
    const { calls, send } = fakeFetch([redirect(302, "https://evil.com/steal"), redirect(302, "http://api.chargily.io/"), redirect(301, "/v3/checkouts")]);
    const ctx = await contextOf(FULL, agent, {}, send);
    expect(await code(ctx.fetch!("https://api.chargily.io/a"))).toBe("HOST_UNDECLARED");
    expect(await code(ctx.fetch!("https://api.chargily.io/b"))).toBe("NOT_HTTPS");
    await ctx.fetch!("https://api.chargily.io/v2/checkouts");
    expect(calls.map((call) => call.url)).toEqual(["https://api.chargily.io/a", "https://api.chargily.io/b", "https://api.chargily.io/v2/checkouts", "https://api.chargily.io/v3/checkouts"]);
  });

  it("drops credentials when a redirect leaves the host, and keeps them when it stays", async () => {
    const { calls, send } = fakeFetch([redirect(307, "https://api.chargily.io/same"), redirect(307, "https://eu.posthog.com/other")]);
    const ctx = await contextOf(FULL, agent, {}, send);
    await ctx.fetch!("https://api.chargily.io/start", { method: "POST", body: "{}", headers: { authorization: "Bearer k", cookie: "c=1", "x-trace": "t" } });
    const headers = calls.map((call) => new Headers(call.init.headers));
    expect(headers[1]!.get("authorization")).toBe("Bearer k");
    expect(headers[2]!.get("authorization")).toBeNull();
    expect(headers[2]!.get("cookie")).toBeNull();
    expect(headers[2]!.get("x-trace")).toBe("t");
    expect(calls.map((call) => [call.init.method, call.init.body])).toEqual([["POST", "{}"], ["POST", "{}"], ["POST", "{}"]]);
  });

  it("turns a POST into a GET where the web does, without its body", async () => {
    for (const status of [301, 302, 303]) {
      const { calls, send } = fakeFetch([redirect(status, "https://api.chargily.io/done")]);
      const ctx = await contextOf(FULL, agent, {}, send);
      await ctx.fetch!("https://api.chargily.io/pay", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
      expect(calls[1]!.init.method).toBe("GET");
      expect(calls[1]!.init.body).toBeUndefined();
      expect(new Headers(calls[1]!.init.headers).get("content-type")).toBeNull();
    }
  });

  it("stops after five redirects, leaves a redirect alone when asked, and never replays a streamed body", async () => {
    const loop = fakeFetch(Array.from({ length: 10 }, () => redirect(302, "https://api.chargily.io/again")));
    expect(await code((await contextOf(FULL, agent, {}, loop.send)).fetch!("https://api.chargily.io/again"))).toBe("TOO_MANY_REDIRECTS");
    expect(loop.calls).toHaveLength(6);
    const manual = fakeFetch([redirect(302, "https://evil.com/")]);
    const response = await (await contextOf(FULL, agent, {}, manual.send)).fetch!("https://api.chargily.io/", { redirect: "manual" });
    expect(response.status).toBe(302);
    const streamed = fakeFetch([redirect(307, "https://api.chargily.io/next")]);
    const stream = new ReadableStream({ start: (controller) => controller.close() });
    expect((await (await contextOf(FULL, agent, {}, streamed.send)).fetch!("https://api.chargily.io/", { method: "POST", body: stream, duplex: "half" } as RequestInit)).status).toBe(307);
    expect(streamed.calls).toHaveLength(1);
  });
});

describe("a store not set up", () => {
  it("refuses to build a ctx, saying why", async () => {
    await d1.raw.prepare("DELETE FROM stores").run();
    await expect(contextOf(BARE)).rejects.toThrow(/this store has no store row; run its setup first/);
    await d1.raw.prepare("INSERT INTO stores (id, name, domain, created_at, updated_at) VALUES ('s1', 'Maison', 'maison.dz', ?1, ?1)").bind("2026-12-08T10:00:00.000Z").run();
  });
});
