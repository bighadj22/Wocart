/**
 * The store's sign-in on real D1, as the dashboard's forwarder reaches it:
 * closed until configured, refused unless forwarded, counted per client
 * address in D1, its JWT accepted by the API's own check, and the MCP relay
 * sending only to this server's /authorize.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { hashPassword } from "better-auth/crypto";
import { count, eq } from "drizzle-orm";
import type { AppContext } from "@/types";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { accounts, rateLimits, sessions, users } from "@/db/schema";
import { signingKeysIn, verifySessionJwt } from "@/lib/session-auth";
import { signForwardedRequest, FORWARDED_CLIENT_IP_HEADER, SIGN_IN_ANSWER_HEADER } from "../../../cod-shared/lib/forwarded-request";
import { verifyLoginTicket } from "../../../cod-shared/lib/login-ticket";
import { pruneSignInRateLimits, SIGN_IN_RATE_LIMIT_KEPT_MS } from "../../../cod-shared/queries/sign-in-rate-limits";
import { signInRoutes } from "./routes";

const APP = "https://app.shop.dz";
const API = "https://api.shop.dz";
const PASSWORD = "Correct-Horse-Battery-9";
const FORWARD_SECRET = "f".repeat(64);
const TICKET_SECRET = "t".repeat(64);
const ENV = {
  BETTER_AUTH_SECRET: "s".repeat(64),
  AUTH_FORWARD_SECRET: FORWARD_SECRET,
  BETTER_AUTH_URL: `${APP}/api/auth`,
  WORKER_URL: API,
  WORKER_SELF_URL: `${API}/`,
  MCP_LOGIN_TICKET_SECRET: TICKET_SECRET,
};

let d1: TestD1;
let ipCounter = 0;
const freshIp = () => `197.200.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

function app(env: Record<string, unknown> = ENV) {
  const hono = new Hono<AppContext>();
  hono.use("*", async (c, next) => {
    c.env = { DB: d1.raw, ...env } as never;
    await next();
  });
  hono.route("/api/auth", signInRoutes);
  return hono;
}

async function forwarded(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; ip?: string; origin?: string; secret?: string } = {},
  env?: Record<string, unknown>,
) {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  const target = new URL(path, API);
  const signed = await signForwardedRequest({ secret: init.secret ?? FORWARD_SECRET, method, target, clientIp: init.ip ?? "197.200.0.1" });
  const headers: Record<string, string> = { ...signed, origin: init.origin ?? APP, "user-agent": "vitest" };
  if (init.cookie) headers.cookie = init.cookie;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return app(env).request(new Request(target, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }));
}

type Reply = { code?: string; user?: { id?: string; role?: string; status?: string } | null; scopes?: string[] } | null;
const replyOf = async (res: Response) => (await res.json()) as Reply;

const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function signIn(email: string, ip = freshIp()) {
  const res = await forwarded("/api/auth/sign-in/email", { body: { email, password: PASSWORD }, ip });
  return { res, cookie: cookieOf(res), ip };
}

async function member(id: string, role: "admin" | "staff", status: "active" | "inactive" = "active") {
  const now = new Date();
  await d1.db.insert(users).values({ id, name: id, email: `${id}@shop.dz`, emailVerified: true, role, status, apiKey: `cod_${id}_secret_key`, createdAt: now, updatedAt: now });
  await d1.db.insert(accounts).values({ id: `acc-${id}`, userId: id, accountId: id, providerId: "credential", issuer: "local:credential", password: await hashPassword(PASSWORD), createdAt: now, updatedAt: now });
}

beforeAll(async () => {
  d1 = await createTestD1();
  await member("owner", "admin");
  await member("staff", "staff");
  await member("off", "staff", "inactive");
});

afterAll(async () => {
  await d1?.dispose();
});

describe("the sign-in door", () => {
  it("stays closed while a secret is missing or too short", async () => {
    for (const missing of [{ BETTER_AUTH_SECRET: undefined }, { AUTH_FORWARD_SECRET: undefined }, { BETTER_AUTH_SECRET: "short" }, { AUTH_FORWARD_SECRET: "f".repeat(31) }]) {
      const res = await forwarded("/api/auth/get-session", {}, { ...ENV, ...missing });
      expect(res.status, JSON.stringify(missing)).toBe(503);
      expect((await replyOf(res))?.code).toBe("SIGN_IN_NOT_CONFIGURED");
    }
  });

  it("refuses a request the forwarder did not sign, whatever address it claims", async () => {
    const res = await app().request(new Request(`${API}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP, [FORWARDED_CLIENT_IP_HEADER]: "1.2.3.4" },
      body: JSON.stringify({ email: "owner@shop.dz", password: PASSWORD }),
    }));
    expect(res.status).toBe(403);
    expect((await replyOf(res))?.code).toBe("SIGN_IN_NOT_FORWARDED");
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("refuses a request signed with another secret", async () => {
    const res = await forwarded("/api/auth/get-session", { secret: "x".repeat(64) });
    expect(res.status).toBe(403);
  });

  it("refuses a request from a foreign origin even when forwarded", async () => {
    const res = await forwarded("/api/auth/sign-in/email", { body: { email: "owner@shop.dz", password: PASSWORD }, origin: "https://attacker.example", ip: freshIp() });
    expect(res.status).toBe(403);
    expect((await replyOf(res))?.code).toBe("INVALID_ORIGIN");
  });
  it("marks every answer it gives, refusals included", async () => {
    const closed = await forwarded("/api/auth/get-session", {}, { ...ENV, BETTER_AUTH_SECRET: undefined });
    const refused = await app().request(new Request(`${API}/api/auth/get-session`));
    const answered = await forwarded("/api/auth/get-session");
    const relayed = await forwarded("/api/auth/mcp-login");
    for (const res of [closed, refused, answered, relayed]) expect(res.headers.get(SIGN_IN_ANSWER_HEADER), String(res.status)).toBe("v1");
  });
});

describe("signing in through the forwarder", () => {
  it("sets Secure first-party cookies on the dashboard and records the forwarded address", async () => {
    const ip = freshIp();
    const { res } = await signIn("owner@shop.dz", ip);
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith("__Secure-better-auth.session_token="))).toBe(true);
    expect(cookies.some((c) => c.includes("session_data"))).toBe(false);
    for (const cookie of cookies) {
      expect(cookie).toMatch(/; Secure/i);
      expect(cookie).toMatch(/; HttpOnly/i);
      expect(cookie).toMatch(/; SameSite=Lax/i);
      expect(cookie).not.toMatch(/; Domain=/i);
    }
    const body = await res.text();
    expect(body).not.toMatch(/apiKey|cod_owner_secret_key/);
    const rows = await d1.db.select({ ip: sessions.ipAddress }).from(sessions).where(eq(sessions.userId, "owner"));
    expect(rows.map((r) => r.ip)).toContain(ip);
  });

  it("gives the identity with its scopes and a JWT the API accepts", async () => {
    const { cookie } = await signIn("owner@shop.dz");
    const res = await forwarded("/api/auth/get-session", { cookie });
    expect(res.status).toBe(200);
    const body = await replyOf(res);
    expect(body?.user).toMatchObject({ id: "owner", role: "admin", status: "active" });
    expect(body?.scopes).toEqual(["*"]);
    expect(JSON.stringify(body)).not.toMatch(/apiKey|cod_owner_secret_key/);
    const jwt = res.headers.get("set-auth-jwt")!;
    const payload = await verifySessionJwt(jwt, { BETTER_AUTH_URL: ENV.BETTER_AUTH_URL, WORKER_SELF_URL: ENV.WORKER_SELF_URL }, signingKeysIn(d1.db));
    expect(payload).toMatchObject({ sub: "owner", iss: APP, aud: API });
    expect(Object.keys(payload).sort()).toEqual(["aud", "email", "exp", "iat", "id", "iss", "role", "sub"]);
  });

  it("never lets a turned-off member in, and ends an open session at its next check without a JWT", async () => {
    expect((await signIn("off@shop.dz")).res.status).not.toBe(200);

    const { cookie } = await signIn("staff@shop.dz");
    expect((await forwarded("/api/auth/get-session", { cookie })).headers.get("set-auth-jwt")).toBeTruthy();
    await d1.db.update(users).set({ status: "inactive" }).where(eq(users.id, "staff"));
    const refused = await forwarded("/api/auth/get-session", { cookie });
    expect(refused.headers.get("set-auth-jwt")).toBeNull();
    expect((await replyOf(refused))?.user ?? null).toBeNull();
    expect((await d1.db.select({ n: count() }).from(sessions).where(eq(sessions.userId, "staff")))[0]!.n).toBe(0);
    await d1.db.update(users).set({ status: "active" }).where(eq(users.id, "staff"));
  });

  it("ends the session at sign-out, for every later check with the same cookie", async () => {
    const { cookie } = await signIn("owner@shop.dz");
    const out = await forwarded("/api/auth/sign-out", { body: {}, cookie });
    expect(out.status).toBe(200);
    const after = await forwarded("/api/auth/get-session", { cookie });
    expect(await replyOf(after)).toBeNull();
  });
});

describe("rate limits", () => {
  beforeEach(async () => {
    await d1.db.delete(rateLimits);
  });

  it("are counted per forwarded address, in D1", async () => {
    const attacker = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await forwarded("/api/auth/sign-in/email", { body: { email: "owner@shop.dz", password: "wrong-password-1" }, ip: attacker })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[3]).toBe(429);
    expect((await signIn("owner@shop.dz")).res.status).toBe(200);
    const rows = await d1.db.select({ key: rateLimits.key }).from(rateLimits);
    expect(rows.some((r) => r.key.includes(attacker))).toBe(true);
  });

  it("allow three password-reset requests per address per hour", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await forwarded("/api/auth/request-password-reset", { body: { email: "nobody@shop.dz", redirectTo: "/reset-password" }, ip })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect((await forwarded("/api/auth/request-password-reset", { body: { email: "nobody@shop.dz", redirectTo: "/reset-password" }, ip: freshIp() })).status).toBe(200);
  });

  it("are pruned once no window can still need them", async () => {
    const now = Date.now();
    await d1.db.insert(rateLimits).values([
      { id: "old", key: "1.1.1.1/sign-in/email", count: 3, lastRequest: now - SIGN_IN_RATE_LIMIT_KEPT_MS - 1 },
      { id: "recent", key: "2.2.2.2/sign-in/email", count: 1, lastRequest: now - 60_000 },
    ]);
    expect(await pruneSignInRateLimits(d1.db, new Date(now))).toBe(1);
    expect((await d1.db.select({ id: rateLimits.id }).from(rateLimits)).map((r) => r.id)).toEqual(["recent"]);
  });
});

describe("the MCP sign-in relay", () => {
  const authorize = `${API}/authorize?response_type=code&client_id=c1&state=s`;
  const relay = (next: string | null, cookie?: string, method = "GET") =>
    forwarded(`/api/auth/mcp-login${next === null ? "" : `?next=${encodeURIComponent(next)}`}`, { cookie, method, ip: freshIp() });

  it("sends a signed-out user to the dashboard's sign-in page and back", async () => {
    const res = await relay(authorize);
    expect(res.status).toBe(302);
    const location = res.headers.get("location")!;
    expect(new URL(location, APP).pathname).toBe("/sign-in");
    expect(new URL(location, APP).searchParams.get("next")).toBe(`/mcp/oauth/login?next=${encodeURIComponent(authorize)}`);
  });

  it("returns a signed-in user to this server's /authorize with a ticket for them", async () => {
    const { cookie } = await signIn("owner@shop.dz");
    const res = await relay(authorize, cookie);
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get("location")!);
    expect(`${back.origin}${back.pathname}`).toBe(`${API}/authorize`);
    expect(back.searchParams.get("client_id")).toBe("c1");
    const ticket = await verifyLoginTicket(TICKET_SECRET, back.searchParams.get("ticket")!);
    expect(ticket?.sub).toBe("owner");
  });

  it("sends nowhere but this server's own /authorize", async () => {
    const { cookie } = await signIn("owner@shop.dz");
    for (const next of [null, "https://attacker.example/authorize", `${API}/api/users`, `https://user:pw@api.shop.dz/authorize`, "javascript:alert(1)", "/authorize"]) {
      expect((await relay(next, cookie)).status, String(next)).toBe(400);
    }
    expect((await relay(authorize, cookie, "POST")).status).toBe(405);
  });

  it("stays closed without its ticket secret", async () => {
    const res = await forwarded(`/api/auth/mcp-login?next=${encodeURIComponent(authorize)}`, {}, { ...ENV, MCP_LOGIN_TICKET_SECRET: undefined });
    expect(res.status).toBe(503);
  });
});

describe("a member's photo in the session", () => {
  const MEDIA = { MEDIA_HOST: "imagekit", MEDIA_DELIVERY: "imagekit", MEDIA_ORIGIN: "https://ik.imagekit.io/wocart/stores/maysa" };
  const photoIn = async (cookie: string, env: Record<string, unknown>) => {
    const res = await forwarded("/api/auth/get-session", { cookie, ip: freshIp() }, env);
    const text = await res.text();
    expect({ status: res.status, empty: text === "" }).toEqual({ status: 200, empty: false });
    return (JSON.parse(text) as { user: { image: string | null } }).user.image;
  };

  it("is its URL, and nothing for a value that is not the store's own file or a store without media", async () => {
    const { cookie } = await signIn("staff@shop.dz");
    await d1.db.update(users).set({ image: "team/abc.webp" }).where(eq(users.id, "staff"));
    expect(await photoIn(cookie, { ...ENV, ...MEDIA })).toBe(`${MEDIA.MEDIA_ORIGIN}/team/abc.webp?tr=w-192,c-at_max,f-auto`);
    expect(await photoIn(cookie, ENV)).toBeNull();
    await d1.db.update(users).set({ image: "https://elsewhere.example/a.png" }).where(eq(users.id, "staff"));
    expect(await photoIn(cookie, { ...ENV, ...MEDIA })).toBeNull();
    await d1.db.update(users).set({ image: null }).where(eq(users.id, "staff"));
  });

  it("cannot be set to any address through sign-in, while the name still can be", async () => {
    const { cookie } = await signIn("staff@shop.dz");
    const refused = await forwarded("/api/auth/update-user", { cookie, body: { name: "Changed", image: "https://elsewhere.example/a.png" } });
    expect(refused.status).toBe(400);
    const read = () => d1.db.select({ name: users.name, image: users.image }).from(users).where(eq(users.id, "staff")).get();
    expect(await read()).toEqual({ name: "staff", image: null });
    expect((await forwarded("/api/auth/update-user", { cookie, body: { name: "Amine" } })).status).toBe(200);
    expect(await read()).toEqual({ name: "Amine", image: null });
    await d1.db.update(users).set({ name: "staff" }).where(eq(users.id, "staff"));
  });
});

describe("a store whose sign-in secret was lost", () => {
  const RESET_SQL = "UPDATE jwkss SET expires_at = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE expires_at IS NULL";
  const NEW_ENV = { ...ENV, BETTER_AUTH_SECRET: "n".repeat(64) };
  const verify = (jwt: string) => verifySessionJwt(jwt, { BETTER_AUTH_URL: ENV.BETTER_AUTH_URL, WORKER_SELF_URL: ENV.WORKER_SELF_URL }, signingKeysIn(d1.db));

  it("cannot issue tokens under a new secret until the old keys are retired; then every member signs in once more", async () => {
    const { cookie: before } = await signIn("owner@shop.dz");
    const oldJwt = (await forwarded("/api/auth/get-session", { cookie: before })).headers.get("set-auth-jwt")!;
    expect(oldJwt).toBeTruthy();

    const blocked = await forwarded("/api/auth/sign-in/email", { body: { email: "owner@shop.dz", password: PASSWORD }, ip: freshIp() }, NEW_ENV);
    const blockedCookie = cookieOf(blocked);
    const blockedSession = await forwarded("/api/auth/get-session", { cookie: blockedCookie }, NEW_ENV);
    expect(blockedSession.headers.get("set-auth-jwt")).toBeNull();

    await d1.raw.prepare(RESET_SQL).run();

    expect(await replyOf(await forwarded("/api/auth/get-session", { cookie: before }, NEW_ENV))).toBeNull();
    const again = await forwarded("/api/auth/sign-in/email", { body: { email: "owner@shop.dz", password: PASSWORD }, ip: freshIp() }, NEW_ENV);
    expect(again.status).toBe(200);
    const newJwt = (await forwarded("/api/auth/get-session", { cookie: cookieOf(again) }, NEW_ENV)).headers.get("set-auth-jwt")!;
    expect((await verify(newJwt)).sub).toBe("owner");
    expect((await verify(oldJwt)).sub).toBe("owner");
  });
});
