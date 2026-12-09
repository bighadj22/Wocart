// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => undefined),
  currentJwt: vi.fn(),
  refreshJwt: vi.fn(),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/lib/session", () => session);

const server = vi.hoisted(() => ({
  apps: [] as Array<{ key: string; category: string; status: string }>,
  turnstile: null as null | Record<string, unknown>,
  consumers: [] as unknown[],
  extensions: [] as unknown[],
  calls: [] as Array<{ method: string; path: string }>,
}));
vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    server.calls.push({ method, path });
    if (method === "GET" && path === "/api/apps") return { success: true, data: server.apps };
    if (method === "GET" && path === "/api/extensions") return { success: true, data: server.extensions };
    if (method === "GET" && path === "/api/apps/turnstile") return { success: true, data: server.turnstile };
    if (method === "DELETE" && path === "/api/apps/turnstile") {
      server.turnstile = null;
      server.apps = server.apps.map((app) => (app.key === "turnstile" ? { ...app, status: "not_set_up" } : app));
      return { success: true, message: "App removed" };
    }
    if (method === "GET" && path === "/api/apps/meta") return { success: true, data: null };
    if (method === "GET" && path === "/api/apps/sendili") return { success: true, data: { fromEmail: "noreply@acme.dz", fromName: null, enabled: true, apiKeyMasked: "••••a9f2", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z" } };
    if (method === "POST" && path === "/api/apps/sendili/test") return { success: true, data: { ok: true, domains: ["acme.dz"] } };
    if (method === "GET" && path === "/api/event-consumers") return { success: true, data: server.consumers };
    throw new Error(`unexpected ${method} ${path}`);
  }),
}));
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: notifications }));

import AppsPageApp from "./AppsPageApp";
import AppPageApp from "./AppPageApp";
import ExtensionPageApp from "./ExtensionPageApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const identity = (role: "admin" | "staff", scopes: string[]) => ({ user: { id: "u2", name: "Samira", email: "samira@example.com" }, role, scopes });
const ALL_APPS = [
  { key: "meta", category: "marketing", status: "needs_attention" },
  { key: "dzverify", category: "checkout_protection", status: "not_set_up" },
  { key: "turnstile", category: "checkout_protection", status: "on" },
  { key: "sendili", category: "messaging", status: "off" },
  { key: "whatsapp-button", category: "storefront", status: "on" },
];
const TURNSTILE = { siteKey: "0x4AAA-site", enabled: true, secretKeyMasked: "••••cret", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z" };

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  window.history.pushState({}, "", "/apps");
  server.apps = ALL_APPS.map((app) => ({ ...app }));
  server.turnstile = { ...TURNSTILE };
  server.consumers = [];
  server.extensions = [];
  server.calls = [];
  notifications.success.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  }
};
async function open(element: React.ReactElement, who: ReturnType<typeof identity>) {
  session.knownIdentity.mockReturnValue(who);
  session.fetchIdentity.mockResolvedValue(who);
  await act(async () => root.render(element));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (label: string, scope: Pick<Element, "querySelectorAll"> = document.body) =>
  Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === label);
const writes = () => server.calls.filter((call) => call.method !== "GET");

describe("the Apps page", () => {
  it("shows the store's Apps by category, each with where it stands and a way to its page", async () => {
    await open(<AppsPageApp />, identity("admin", []));
    expect(host.querySelector("h1")!.textContent).toContain("Apps");
    expect(Array.from(host.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["Marketing", "Checkout protection", "Messaging", "Storefront"]);
    const cards = Array.from(host.querySelectorAll<HTMLAnchorElement>("a[data-app]"));
    expect(cards.map((card) => card.getAttribute("href"))).toEqual(["/apps/meta", "/apps/dzverify", "/apps/turnstile", "/apps/sendili", "/apps/whatsapp-button"]);
    expect(cards[0].textContent).toContain("Needs attention");
    expect(cards[1].textContent).toContain("Not set up");
    expect(cards[3].textContent).toContain("Off");
    expect(cards[4].textContent).toContain("WhatsApp button");
    expect(host.querySelector('[role="tablist"]')).toBeNull();
  });

  it("shows only what the server lists for the member", async () => {
    server.apps = [ALL_APPS[2]];
    await open(<AppsPageApp />, identity("staff", ["turnstile:read"]));
    expect(Array.from(host.querySelectorAll("a[data-app]")).map((card) => card.getAttribute("data-app"))).toEqual(["turnstile"]);
    expect(Array.from(host.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["Checkout protection"]);
  });

  it("lists each extension built into the store with what deserves a look, and shows on its own page everything it reaches: store data, personal data, hosts, secrets, its own data, the whole database", async () => {
    const words = (en: string) => ({ ar: en, en, fr: en });
    const base = { version: "1.0.0", publisher: "Acme", verifiedBy: null, package: null, platform: ">=10.0.0 <11.0.0", about: words("About"), permissions: [], routes: [], tools: [] };
    const none = { scopes: [], personalData: false, hosts: [], secrets: [], storage: [], storeDb: false, media: null };
    server.extensions = [
      {
        ...base,
        key: "pinger",
        name: "Pinger",
        publisher: "Wocart",
        package: { name: "@wocart/pinger", version: "1.0.0", source: "folder" },
        access: {
          scopes: [
            { scope: "orders:update", declared: true, personalData: false },
            { scope: "orders:read", declared: false, personalData: true },
            { scope: "products:read", declared: true, personalData: false },
          ],
          personalData: true,
          hosts: ["api.partner.dz"],
          secrets: [
            { name: "TOKEN", label: words("Partner token"), binding: "EXT_PINGER__TOKEN", set: false },
            { name: "REGION", label: words("Region"), binding: "EXT_PINGER__REGION", set: true },
          ],
          storage: [{ collection: "pings", indexes: [["at"]], unique: [] }],
          storeDb: false,
          media: { upload: "pinger:edit" },
        },
        routes: [{ method: "GET", path: "/api/ext/pinger", permission: "pinger:view" }],
        tools: [{ name: "pinger_send", requires: ["pinger:view"], risk: "low" }],
      },
      { ...base, key: "quiet", name: "Quiet", access: none },
      { ...base, key: "pictures", name: "Pictures", access: { ...none, media: { upload: "pictures:upload" } } },
      { ...base, key: "design", name: "Design", verifiedBy: "Wocart", package: { name: "@wocart/studio", version: "1.0.0", source: "registry" }, access: { ...none, storeDb: true } },
    ];
    window.history.pushState({}, "", "/apps?tab=extensions");
    await open(<AppsPageApp />, identity("admin", []));
    const row = (key: string) => host.querySelector(`[data-extension="${key}"]`)!;
    expect(button("Extensions4")!.getAttribute("aria-selected")).toBe("true");
    expect(row("pinger").textContent).toContain("Personal data");
    expect(row("pinger").textContent).toContain("Secret not set");
    expect(row("pinger").textContent).not.toContain("Whole database");
    expect(row("design").textContent).toContain("Whole database");
    expect(row("quiet").querySelector("[data-signals]")).toBeNull();
    expect(row("pinger").textContent).not.toContain("api.partner.dz");
    expect(row("design").querySelector('[data-verified="design"]')!.textContent).toBe("Verified by Wocart");
    expect(host.querySelectorAll("[data-verified]")).toHaveLength(1);

    const page = async (key: string) => {
      act(() => root.unmount());
      root = createRoot(host);
      await open(<ExtensionPageApp extensionKey={key} />, identity("admin", []));
      return host.querySelector(`[data-extension-page="${key}"]`)!;
    };

    const pinger = await page("pinger");
    expect(pinger.querySelector('[data-reach="personal-data"]')!.textContent).toBe("It can see personal data: names, phone numbers, addresses or emails.");
    const scopes = pinger.querySelector('[data-row="store-data"] dd span')!;
    expect(Array.from(scopes.children).map((badge) => badge.textContent)).toEqual(["Orders · Update", "Orders · Read (personal data)", "Products · Read"]);
    expect(pinger.querySelector('[data-row="hosts"]')!.textContent).toContain("api.partner.dz");
    expect(pinger.querySelector('[data-secret="TOKEN"]')!.textContent).toBe("Partner tokenSet it as EXT_PINGER__TOKENNot set");
    expect(pinger.querySelector('[data-secret="REGION"]')!.textContent).toBe("RegionSet");
    expect(pinger.querySelector('[data-row="storage"]')!.textContent).toBe("Its own datapings");
    expect(pinger.querySelector('[data-reach="store-db"]')).toBeNull();
    expect(pinger.querySelector('[data-reach="media"]')!.textContent).toBe("It sees the store's images and uploads new ones.");
    expect(pinger.querySelector('[data-row="routes"]')!.textContent).toContain("GET /api/ext/pinger · pinger:view");
    expect(pinger.querySelector('[data-row="tools"]')!.textContent).toContain("pinger_send · pinger:view");
    expect(pinger.querySelector('[data-reach="own-only"]')).toBeNull();
    expect(pinger.querySelector('[data-row="package"]')!.textContent).toBe("Package@wocart/pingerFrom a local folder");
    expect(host.querySelector("[data-verified]")).toBeNull();

    expect((await page("pictures")).querySelector('[data-reach="own-only"]')).toBeNull();

    const quiet = await page("quiet");
    expect(quiet.querySelector("[data-extension-reach]")!.textContent).toBe("It reaches nothing beyond its own data.");
    expect(quiet.querySelector('[data-reach="media"]')).toBeNull();
    expect(quiet.querySelector("[data-secret]")).toBeNull();
    expect(quiet.querySelector('[data-row="package"]')).toBeNull();

    const design = await page("design");
    expect(design.querySelector('[data-reach="store-db"]')!.textContent).toBe("The whole store databaseIt can read and change everything in the store. Only extensions Wocart trusts are given this.");
    expect(design.querySelector('[data-reach="personal-data"]')).toBeNull();
    expect(design.querySelector('[data-reach="own-only"]')).toBeNull();
    expect(host.querySelector('[data-verified="design"]')!.textContent).toBe("Verified by Wocart");
    expect(design.querySelector('[data-row="package"]')!.textContent).toBe("Package@wocart/studioFrom npm");

    await page("gone");
    expect(text()).toContain("This extension is not built into this store.");
  });

  it("stays shut, asking nothing of the server, for a member who may see no App", async () => {
    await open(<AppsPageApp />, identity("staff", ["orders:read", "settings:verification", "integrations:manage"]));
    expect(text()).toContain("You do not have permission to access this page.");
    expect(server.calls).toEqual([]);
  });
});

describe("an App Page", () => {
  it("frames the App with its name, what it does and where it stands", async () => {
    await open(<AppPageApp appKey="turnstile" />, identity("admin", []));
    const header = host.querySelector("header")!;
    expect(header.querySelector("h1")!.textContent).toBe("Turnstile");
    expect(header.textContent).toContain("On");
    expect(header.textContent).toContain("Cloudflare's bot check on your order form");
    expect(header.querySelector('a[href="/apps"]')!.getAttribute("aria-label")).toBe("Back to Apps");
    expect(text()).toContain("Bot check at checkout");
    expect(button("Save changes")).toBeDefined();
    const reveal = host.querySelector<HTMLButtonElement>('button[aria-label="Reveal"]')!;
    expect(reveal.parentElement!.getAttribute("dir")).toBe("ltr");
  });

  it("lets a member who may only see the App look, never change or remove it", async () => {
    await open(<AppPageApp appKey="turnstile" />, identity("staff", ["turnstile:read"]));
    expect(text()).toContain("You can see this App but not change it.");
    expect(button("Save changes")).toBeUndefined();
    expect(button("Remove app")).toBeUndefined();
    expect(host.querySelector<HTMLFieldSetElement>("fieldset")!.disabled).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("stays shut for a member without the App's own permission, asking nothing of the server", async () => {
    await open(<AppPageApp appKey="turnstile" />, identity("staff", ["dzverify:read", "dzverify:manage", "settings:verification"]));
    expect(text()).toContain("You do not have permission to access this page.");
    expect(server.calls).toEqual([]);
  });

  it("removes the App once the merchant confirms, then shows it as never set up", async () => {
    await open(<AppPageApp appKey="turnstile" />, identity("staff", ["turnstile:read", "turnstile:manage"]));
    await act(async () => button("Remove app")!.click());
    await settle();
    expect(text()).toContain("Remove Turnstile?");
    await act(async () => button("Cancel", document.body.querySelector('[role="alertdialog"], [role="dialog"]')!)!.click());
    await settle();
    expect(writes()).toEqual([]);

    await act(async () => button("Remove app")!.click());
    await settle();
    await act(async () => button("Remove", document.body.querySelector('[role="alertdialog"], [role="dialog"]')!)!.click());
    await settle();
    expect(writes()).toEqual([{ method: "DELETE", path: "/api/apps/turnstile" }]);
    expect(notifications.success).toHaveBeenCalledWith("Turnstile removed");
    expect(server.calls.filter((call) => call.path === "/api/apps/turnstile" && call.method === "GET")).toHaveLength(2);
    expect(host.querySelector("header")!.textContent).toContain("Not set up");
    expect(button("Remove app")).toBeUndefined();
  });

  it("offers no removal before the App is set up", async () => {
    server.apps = server.apps.map((app) => (app.key === "turnstile" ? { ...app, status: "not_set_up" } : app));
    server.turnstile = null;
    await open(<AppPageApp appKey="turnstile" />, identity("admin", []));
    expect(host.querySelector("header")!.textContent).toContain("Not set up");
    expect(button("Remove app")).toBeUndefined();
  });

  it("asks for the keys in the dashboard's language before saving, whether the App is on or off", async () => {
    server.apps = server.apps.map((app) => (app.key === "turnstile" ? { ...app, status: "not_set_up" } : app));
    server.turnstile = null;
    await open(<AppPageApp appKey="turnstile" />, identity("admin", []));
    expect(host.querySelector<HTMLButtonElement>('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");
    await act(async () => button("Save changes")!.click());
    await settle();
    expect(text()).toContain("Site key This field is required");
    expect(writes()).toEqual([]);
  });

  it("loads Sendili's verified domains for whoever may manage it, and tests no key for someone who may only look", async () => {
    await open(<AppPageApp appKey="sendili" />, identity("staff", ["sendili:read"]));
    expect(host.querySelector("select")!.value).toBe("acme.dz");
    expect(Array.from(host.querySelectorAll<HTMLInputElement>("input")).map((input) => input.value)).toContain("noreply");
    expect(server.calls.filter((call) => call.path === "/api/apps/sendili/test")).toEqual([]);

    act(() => root.unmount());
    root = createRoot(host);
    await open(<AppPageApp appKey="sendili" />, identity("staff", ["sendili:read", "sendili:manage"]));
    expect(server.calls.filter((call) => call.path === "/api/apps/sendili/test")).toEqual([{ method: "POST", path: "/api/apps/sendili/test" }]);
  });

  it("shows the Meta App's own conversions, never the merchant's webhooks", async () => {
    const consumer = (id: string, kind: string, name: string) => ({
      id, kind, name, enabled: true, subscription: [], catalogueVersion: 1, builtIn: kind !== "webhook", disabledReason: null, failingSince: null,
      deliveries: { due: 0, dead: 0 }, webhook: kind === "webhook" ? { url: "https://erp.example.dz", signingSecret: "••••", previousSecretSignsUntil: null } : null, createdAt: "", updatedAt: "",
    });
    server.consumers = [consumer("meta-conversions", "meta_capi", "Meta conversions"), consumer("erp", "webhook", "ERP")];
    await open(<AppPageApp appKey="meta" />, identity("staff", ["meta:read"]));
    expect(text()).toContain("Conversions sent to Meta");
    expect(Array.from(host.querySelectorAll("[data-consumer]")).map((row) => row.getAttribute("data-consumer"))).toEqual(["meta-conversions"]);
    expect(host.querySelector<HTMLButtonElement>('[data-consumer="meta-conversions"] [role="switch"]')!.disabled).toBe(true);
  });
});
