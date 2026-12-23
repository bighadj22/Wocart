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
  calls: [] as Array<{ method: string; path: string; body?: unknown }>,
  toolsChanged: false,
  accessChanged: false,
}));
const ApiError = vi.hoisted(
  () =>
    class extends Error {
      constructor(message: string, public status: number, public code?: string) {
        super(message);
      }
    },
);
vi.mock("@/lib/api", () => ({
  ApiError,
  apiFetch: vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const switched = /^\/api\/extensions\/([^/]+)\/mcp$/.exec(path);
    server.calls.push({ method, path, ...(switched ? { body: JSON.parse(String(init.body)) } : {}) });
    if (method === "PUT" && switched) {
      if (server.toolsChanged) throw new ApiError("changed", 409, "EXTENSION_TOOLS_CHANGED");
      const { enabled } = JSON.parse(String(init.body)) as { enabled: boolean };
      server.extensions = server.extensions.map((extension) => {
        const item = extension as { key: string; mcp: { state: string; fingerprint: string } | null };
        return item.key === switched[1] ? { ...item, mcp: { ...item.mcp!, state: enabled ? "on" : "off" } } : item;
      });
      return { success: true, data: {} };
    }
    const owned = /^\/api\/extensions\/([^/]+)\/(state|settings|data)$/.exec(path);
    if (owned) {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      Object.assign(server.calls.at(-1)!, body ? { body } : {});
      if (owned[2] === "data") return { success: true, data: { documents: 3 } };
      if (server.accessChanged) throw new ApiError("changed", 409, "EXTENSION_ACCESS_CHANGED");
      const extension = server.extensions.find((item) => (item as { key: string }).key === owned[1]) as { state: Record<string, unknown>; settings: Array<{ name: string; value: unknown }>; access: { secrets: Array<{ name: string; set: boolean }> } };
      if (owned[2] === "state") {
        Object.assign(extension.state, { standing: body!.enabled ? "on" : "off", newGrants: [], eventsStopped: false });
        return { success: true, data: { ...extension.state } };
      }
      extension.settings = extension.settings.map((setting) => ({ ...setting, value: (body!.settings as Record<string, unknown> | undefined)?.[setting.name] ?? setting.value }));
      for (const secret of extension.access.secrets) if (secret.name in ((body!.secrets as object | undefined) ?? {})) secret.set = (body!.secrets as Record<string, unknown>)[secret.name] !== null;
      return { success: true, data: { settings: extension.settings } };
    }
    if (method === "GET" && path === "/api/extensions/active") return { success: true, data: [] };
    if (method === "GET" && path === "/api/apps") return { success: true, data: server.apps };
    if (method === "GET" && path === "/api/extensions") return { success: true, data: structuredClone(server.extensions) };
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
  server.toolsChanged = false;
  server.accessChanged = false;
  notifications.success.mockClear();
  notifications.error.mockClear();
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

const CALM = { state: { standing: "on", grants: [], newGrants: [], problem: null, eventsStopped: false }, settings: [], events: [], schedules: [], storefront: [] };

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
    const base = { version: "1.0.0", publisher: "Acme", verifiedBy: null, package: null, platform: ">=10.0.0 <11.0.0", about: words("About"), permissions: [], routes: [], tools: [], mcp: null, ...CALM };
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
            { name: "TOKEN", label: words("Partner token"), binding: "EXT_PINGER__TOKEN", set: false, byServer: false },
            { name: "REGION", label: words("Region"), binding: "EXT_PINGER__REGION", set: true, byServer: true },
          ],
          storage: [{ collection: "pings", indexes: [["at"]], unique: [] }],
          storeDb: false,
          media: { upload: "pinger:edit" },
        },
        routes: [{ method: "GET", path: "/api/ext/pinger", permission: "pinger:view" }],
        tools: [{ name: "pinger_send", title: "Send a ping", route: "POST /api/ext/pinger/send", permission: "pinger:view", risk: "write" }],
        mcp: { state: "not-turned-on", fingerprint: `sha256:${"a".repeat(64)}` },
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
    expect(row("pinger").textContent).toContain("Key missing");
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
    expect(pinger.querySelector('[data-secret="TOKEN"]')!.textContent).toBe("Partner tokenNot setSave");
    expect(pinger.querySelector('[data-secret="REGION"]')!.textContent).toBe("RegionSet on the store's server, so it is not changed here.Set");
    expect(pinger.querySelector('[data-row="storage"]')!.textContent).toBe("Its own datapings");
    expect(pinger.querySelector('[data-reach="store-db"]')).toBeNull();
    expect(pinger.querySelector('[data-reach="media"]')!.textContent).toBe("It sees the store's images and uploads new ones.");
    expect(pinger.querySelector('[data-row="routes"]')!.textContent).toContain("GET /api/ext/pinger · pinger:view");
    expect(pinger.querySelector('[data-row="tools"]')!.textContent).toContain("pinger_send · POST /api/ext/pinger/send · pinger:view");
    expect(pinger.querySelector('[data-tool="pinger_send"]')!.textContent).toBe("Send a pingpinger:viewChanges");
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
    expect(design.querySelector('[data-reach="store-db"]')!.textContent).toBe("The whole store databaseIt can read and change everything in the store. Only a verified extension, or one the person who built this store vouched for, is given this.");
    expect(design.querySelector('[data-reach="personal-data"]')).toBeNull();
    expect(design.querySelector('[data-reach="own-only"]')).toBeNull();
    expect(host.querySelector('[data-verified="design"]')!.textContent).toBe("Verified by Wocart");
    expect(design.querySelector('[data-row="package"]')!.textContent).toBe("Package@wocart/studioFrom npm");

    await page("gone");
    expect(text()).toContain("This extension is not built into this store.");
  });

  describe("the owner of an extension", () => {
    const words = (en: string) => ({ ar: en, en, fr: en });
    const setting = (name: string, type: string, value: unknown, over: object = {}) => ({ name, type, label: words(name), hint: null, multiline: false, maxLength: null, min: null, max: null, integer: false, options: [], value, ...over });
    const loyalty = (state: object = {}, over: object = {}) => ({
      key: "loyalty",
      name: "Loyalty",
      version: "1.0.0",
      publisher: "Acme",
      verifiedBy: null,
      package: null,
      platform: ">=10.0.0",
      about: words("Points on orders"),
      permissions: [],
      access: { scopes: [{ scope: "orders:read", declared: true, personalData: true }], personalData: true, hosts: ["api.partner.dz"], secrets: [], storage: [], storeDb: false, media: null },
      routes: [],
      tools: [],
      mcp: null,
      ...CALM,
      ...over,
      state: { standing: "on", grants: ["host:api.partner.dz", "scope:orders:read"], newGrants: [], problem: null, eventsStopped: false, ...state },
    });
    const show = async (extension: unknown, role: "admin" | "staff" = "admin") => {
      server.extensions = [extension];
      await open(<ExtensionPageApp extensionKey="loyalty" />, identity(role, ["turnstile:read"]));
    };
    const owner = () => host.querySelector("[data-owner]")!;
    const dialog = () => document.body.querySelector('[role="alertdialog"], [role="dialog"]')!;
    const press = async (label: string, scope?: Element) => {
      await act(async () => button(label, scope)!.click());
      await settle();
    };
    const type = async (selector: string, value: string) => {
      const input = document.body.querySelector<HTMLInputElement>(selector)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    it("reads what an extension asks for before turning it on, and agrees to exactly that", async () => {
      await show(loyalty({ standing: "not-turned-on", newGrants: ["host:api.partner.dz", "scope:orders:read"] }));
      expect(host.querySelector("header [data-standing]")!.textContent).toBe("Waiting for you");
      expect([...owner().querySelectorAll("[data-grant]")].map((grant) => grant.textContent)).toEqual(["Sends and receives data with api.partner.dz", "Store data: Orders · Read"]);
      expect(owner().textContent).toContain("Turn on only those from someone you trust.");
      await press("Turn on");
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/loyalty/state", body: { enabled: true, grants: ["host:api.partner.dz", "scope:orders:read"] } }]);
      expect(server.calls.at(-1)!.method).toBe("GET");
      expect(server.calls.map((call) => call.path)).toContain("/api/extensions/active");
      expect(notifications.success).toHaveBeenCalledWith("Loyalty is on.");
      expect(owner().getAttribute("data-owner")).toBe("on");
    });

    it("sees only what a new version asks for beyond what they agreed to", async () => {
      await show(loyalty({ standing: "asks-more", newGrants: ["host:api.partner.dz"] }));
      expect(owner().closest("section")!.querySelector("h2")!.textContent).toBe("Loyalty asks for more");
      expect([...owner().querySelectorAll("[data-grant]")].map((grant) => grant.getAttribute("data-grant"))).toEqual(["host:api.partner.dz"]);
      server.accessChanged = true;
      await press("Agree and turn on");
      expect(writes()[0]!.body).toEqual({ enabled: true, grants: ["host:api.partner.dz", "scope:orders:read"] });
      expect(notifications.error).toHaveBeenCalledWith("What it asks for changed while you were reading. Look at it again.");
      expect(notifications.success).not.toHaveBeenCalled();
    });

    it("turns it off after reading what stops, and only then may delete its data, by typing its name", async () => {
      await show(loyalty());
      expect(host.querySelector("[data-delete-data]")).toBeNull();
      await press("Turn off");
      expect(dialog().textContent).toContain("Its data, settings and keys are kept.");
      expect(writes()).toEqual([]);
      await press("Turn off", dialog());
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/loyalty/state", body: { enabled: false } }]);
      expect(host.querySelector("header [data-standing]")!.textContent).toBe("Off");
      await press("Delete its data");
      expect(button("Delete its data", dialog())!.disabled).toBe(true);
      await type('[role="alertdialog"] input, [role="dialog"] input', "Loyalty");
      await press("Delete its data", dialog());
      expect(writes()[1]).toEqual({ method: "DELETE", path: "/api/extensions/loyalty/data" });
      expect(notifications.success).toHaveBeenCalledWith("The data of Loyalty was deleted.");
    });

    it("is told what went wrong, and starts its events again", async () => {
      await show(loyalty({ problem: "Two documents share orderId", eventsStopped: true }));
      expect(host.querySelector("header [data-standing]")!.textContent).toBe("Problem");
      expect(owner().textContent).toContain("Loyalty is not working");
      expect(owner().querySelector("code")!.textContent).toBe("Two documents share orderId");
      await press("Start again");
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/loyalty/state", body: { enabled: true, grants: ["host:api.partner.dz", "scope:orders:read"] } }]);
      expect(owner().textContent).not.toContain("Start again");
    });

    it("alone decides: another member sees where it stands and nothing to press or fill in", async () => {
      const secrets = [{ name: "TOKEN", label: words("Partner token"), binding: "EXT_LOYALTY__TOKEN", set: false, byServer: false }];
      const extension = loyalty({ standing: "off" }, { settings: [setting("rate", "number", null)] });
      await show({ ...extension, access: { ...extension.access, secrets } }, "staff");
      expect(owner().textContent).toContain("Only an admin can turn it on or off.");
      for (const gone of ["[data-settings]", "[data-delete-data]", "main input", '[data-secret] input']) expect(host.querySelector(gone), gone).toBeNull();
      expect(["Turn on", "Save", "Delete its data"].map((label) => button(label))).toEqual([undefined, undefined, undefined]);
      expect(text()).toContain("An admin can fill in what is missing.");
    });

    it("fills in the settings form: only what changed is sent, each value in its own type", async () => {
      await show(
        loyalty({}, {
          settings: [
            setting("rate", "number", 10, { min: 1, max: 50, integer: true }),
            setting("title", "text", "Points"),
            setting("site", "url", ""),
            setting("open", "switch", false),
            setting("way", "choice", "a", { options: [{ value: "a", label: words("Way A") }, { value: "b", label: words("Way B") }] }),
          ],
        }),
      );
      const form = host.querySelector('[data-settings="loyalty"]')!;
      const error = (name: string) => form.querySelector(`[data-setting="${name}"] [role="alert"]`)?.textContent;
      expect(button("Save", form)!.disabled).toBe(true);
      await type('[data-setting="rate"] input', "51");
      await type('[data-setting="site"] input', "http://a.dz");
      expect(error("rate")).toBeUndefined();
      await press("Save", form);
      expect([error("rate"), error("site")]).toEqual(["Enter 50 or less.", "Enter an address starting with https://"]);
      for (const [typed, problem] of [["", "Enter a number."], ["x", "Enter a number."], ["1.5", "Enter a whole number."], ["0", "Enter 1 or more."]] as const) {
        await type('[data-setting="rate"] input', typed);
        expect(error("rate")).toBe(problem);
      }
      expect(writes()).toEqual([]);
      await type('[data-setting="rate"] input', "20");
      await type('[data-setting="site"] input', "https://a.dz");
      await act(async () => form.querySelector<HTMLButtonElement>('[data-setting="open"] [role="switch"]')!.click());
      await press("Save", form);
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/loyalty/settings", body: { settings: { rate: 20, site: "https://a.dz", open: true } } }]);
      expect(button("Save", form)!.disabled).toBe(true);
      expect(form.querySelector<HTMLInputElement>('[data-setting="rate"] input')!.value).toBe("20");
    });

    it("types a key once, replaces it or removes it, and never sees it again", async () => {
      const extension = loyalty();
      const secrets = [{ name: "TOKEN", label: words("Partner token"), binding: "EXT_LOYALTY__TOKEN", set: false, byServer: false }];
      await show({ ...extension, access: { ...extension.access, secrets } });
      const row = () => host.querySelector('[data-secret="TOKEN"]')!;
      expect(button("Save", row())!.disabled).toBe(true);
      expect(row().querySelector("input")!.type).toBe("password");
      await type('[data-secret="TOKEN"] input', "  typed-key ");
      await press("Save", row());
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/loyalty/settings", body: { secrets: { TOKEN: "typed-key" } } }]);
      expect(row().textContent).toContain("Set");
      expect(row().querySelector("input")).toBeNull();
      expect(document.body.innerHTML).not.toContain("typed-key");
      await press("Replace", row());
      await press("Cancel", row());
      expect(row().querySelector("input")).toBeNull();
      await press("Remove", row());
      expect(writes()).toHaveLength(1);
      await press("Remove", dialog());
      expect(writes()[1]!.body).toEqual({ secrets: { TOKEN: null } });
      expect(row().textContent).toContain("Not set");
    });

    it("sees what the store tells it and runs for it, in words", async () => {
      const job = { at: null, on: null, nextRunAt: null, lastFinishedAt: null, lastError: null };
      await show(
        loyalty({}, {
          events: ["order.confirmed", "shipment.delivered"],
          storefront: [{ block: "loyalty/points", label: { ar: "نقاطك", en: "Your points", fr: "Vos points" }, about: { ar: "ش", en: "What a shopper has", fr: "Ce que le client a" }, needsProduct: false }],
          schedules: [
            { ...job, name: "sync", every: "15m", lastFinishedAt: new Date(Date.now() - 3 * 60_000).toISOString(), nextRunAt: new Date(Date.now() + 12 * 60_000).toISOString() },
            { ...job, name: "report", every: "day", at: "20:00", nextRunAt: new Date(Date.now() - 14 * 60_000).toISOString() },
            { ...job, name: "week", every: "week", on: "sunday", at: "08:00", lastError: "The sheet is gone" },
          ],
        }),
      );
      expect(host.querySelector('[data-row="storefront"] dd')!.textContent).toBe("Your pointsWhat a shopper has");
      expect([...host.querySelectorAll('[data-row="events"] dd span span')].map((badge) => badge.textContent)).toEqual(["Order confirmed", "Delivered"]);
      expect([...host.querySelectorAll("[data-job]")].map((row) => row.textContent)).toEqual([
        "syncEvery 15 minutesLast run: 3 minutes agoNext: in 12 minutes",
        "reportEvery day at 20:00Not run yetNext: within a few minutes",
        "weekEvery Sunday at 08:00Not run yetThe last run failed; the store tries again by itself. The sheet is gone",
      ]);
    });
  });

  describe("an extension's AI tools", () => {
    const words = (en: string) => ({ ar: en, en, fr: en });
    const FINGERPRINT = `sha256:${"b".repeat(64)}`;
    const notes = (state: string) => ({
      key: "notes",
      name: "Notes",
      version: "1.0.0",
      publisher: "Acme",
      verifiedBy: null,
      package: null,
      platform: ">=10.0.0",
      about: words("Notes on orders"),
      permissions: [{ permission: "notes:view", label: words("See notes") }],
      access: { scopes: [], personalData: false, hosts: [], secrets: [], storage: [], storeDb: false, media: null },
      routes: [],
      tools: [{ name: "notes_search", title: "Search notes", route: "POST /api/ext/notes/search", permission: "notes:view", risk: "read" }],
      mcp: { state, fingerprint: FINGERPRINT },
      ...CALM,
    });
    const agents = () => host.querySelector('[data-agents="notes"]')!;
    const toggle = () => agents().querySelector<HTMLButtonElement>('[role="switch"]')!;

    it("lets an admin turn them on for the tools shown, then off", async () => {
      server.extensions = [notes("not-turned-on")];
      await open(<ExtensionPageApp extensionKey="notes" />, identity("admin", []));
      expect(agents().getAttribute("data-agents-state")).toBe("not-turned-on");
      expect(agents().querySelector('[data-tool="notes_search"]')!.textContent).toBe("Search notesSee notesReads");
      expect(toggle().getAttribute("aria-checked")).toBe("false");
      await act(async () => toggle().click());
      await settle();
      expect(writes()).toEqual([{ method: "PUT", path: "/api/extensions/notes/mcp", body: { enabled: true, fingerprint: FINGERPRINT } }]);
      expect(notifications.success).toHaveBeenCalledWith("Agents can now use the tools of Notes.");
      expect(agents().getAttribute("data-agents-state")).toBe("on");
      await act(async () => toggle().click());
      await settle();
      expect(writes()[1]).toEqual({ method: "PUT", path: "/api/extensions/notes/mcp", body: { enabled: false } });
      expect(agents().getAttribute("data-agents-state")).toBe("off");
    });

    it("tells an admin to look again when the tools changed meanwhile, and reads them again", async () => {
      server.extensions = [notes("changed")];
      server.toolsChanged = true;
      await open(<ExtensionPageApp extensionKey="notes" />, identity("admin", []));
      expect(agents().textContent).toContain("Its tools changed since they were turned on.");
      const reads = server.calls.length;
      await act(async () => toggle().click());
      await settle();
      expect(notifications.error).toHaveBeenCalledWith("Its tools changed while you were looking. Review them again.");
      expect(server.calls.slice(reads).map((call) => call.method)).toEqual(["PUT", "GET"]);
    });

    it("shows staff where they stand, without a switch they can use", async () => {
      server.extensions = [notes("on")];
      await open(<ExtensionPageApp extensionKey="notes" />, identity("staff", ["turnstile:read"]));
      expect(toggle().disabled).toBe(true);
      expect(toggle().getAttribute("aria-checked")).toBe("true");
      expect(agents().textContent).toContain("Only an admin can turn them on or off.");
    });

    it("shows nothing for an extension without tools", async () => {
      server.extensions = [{ ...notes("on"), tools: [], mcp: null }];
      await open(<ExtensionPageApp extensionKey="notes" />, identity("admin", []));
      expect(host.querySelector("[data-agents]")).toBeNull();
    });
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
