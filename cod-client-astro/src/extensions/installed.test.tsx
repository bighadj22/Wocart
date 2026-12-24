// @vitest-environment happy-dom
/**
 * A dashboard built with an extension, as a build makes one: `#extensions`
 * points at another list. Its link shows in the sidebar only to members
 * holding its permission, and the Apps page lists what the server says is
 * built into the store.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });

vi.mock("#extensions", async () => {
  const { Package } = await import("lucide-react");
  return {
    default: [
      {
        passport: {
          key: "sales-reports",
          name: "Sales reports",
          version: "1.2.0",
          publisher: "A store's own developer",
          platform: ">=10.0.0 <11.0.0",
          about: words("Reports on sales"),
          permissions: { view: words("See the reports") },
        },
        links: [{ href: "/ext/sales-reports", label: words("Reports"), icon: Package, permission: "sales-reports:view" }],
      },
    ],
  };
});

const session = vi.hoisted(() => ({
  fetchIdentity: vi.fn(),
  knownIdentity: vi.fn(),
  watchIdentity: vi.fn(() => () => {}),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/lib/session", () => session);
const settings = vi.hoisted(() => ({ getStoreSummary: vi.fn() }));
const on = vi.hoisted(() => ({ keys: ["sales-reports"] as string[] | null, asked: 0 }));
vi.mock("@/lib/api", () => ({
  apiFetch: async (path: string) => {
    if (path !== "/api/extensions/active") return { data: { notices: [], cursor: 0 } };
    on.asked += 1;
    if (on.keys === null) throw new Error("offline");
    return { data: on.keys };
  },
}));
vi.mock("@/features/settings/api", () => settings);
const apps = vi.hoisted(() => ({ listApps: vi.fn(), listBuiltInExtensions: vi.fn(), appRequest: vi.fn(), removeApp: vi.fn() }));
vi.mock("@/features/apps/api", () => apps);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const member = (role: "admin" | "staff", scopes: string[]) => ({ user: { id: "u1", name: "Lina", email: "lina@example.com" }, role, scopes });
let root: Root;
let host: HTMLDivElement;

async function render(node: React.ReactNode, identity: ReturnType<typeof member>, path = "/dashboard") {
  session.fetchIdentity.mockResolvedValue(identity);
  session.knownIdentity.mockReturnValue(identity);
  window.history.pushState({}, "", path);
  await act(async () => root.render(node));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  window.localStorage.setItem("locale", "en");
  settings.getStoreSummary.mockResolvedValue({ name: "Maysa", domain: "maysashop.online", logo: null });
  apps.listApps.mockResolvedValue([]);
  apps.listBuiltInExtensions.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const link = () => host.querySelector('a[href="/ext/sales-reports"]');

describe("the sidebar of a dashboard built with an extension", () => {
  it("shows the extension's link, in the member's language, to a member holding its permission and to an admin", async () => {
    const { FrameSidebar } = await import("@/components/layout/frame");
    await render(<FrameSidebar />, member("staff", ["sales-reports:view"]));
    expect(link()?.textContent).toContain("Reports");
    act(() => root.unmount());
    root = createRoot(host);
    window.localStorage.setItem("locale", "fr");
    await render(<FrameSidebar />, member("admin", []));
    expect(link()?.textContent).toContain("Reports (fr)");
  });

  it("hides it from everyone while the extension is off, asks once for a page, and follows the owner's switch", async () => {
    const { FrameSidebar } = await import("@/components/layout/frame");
    const { refreshActiveExtensions } = await import("./active");
    on.keys = [];
    await act(async () => refreshActiveExtensions());
    const asked = on.asked;
    await render(<FrameSidebar />, member("admin", []));
    expect(link()).toBeNull();
    expect(on.asked).toBe(asked);
    on.keys = ["sales-reports"];
    await act(async () => refreshActiveExtensions());
    expect(link()).not.toBeNull();
    on.keys = null;
    await act(async () => refreshActiveExtensions());
    expect(link()).not.toBeNull();
    on.keys = ["sales-reports"];
  });

  it("hides it from a member without that permission", async () => {
    const { FrameSidebar } = await import("@/components/layout/frame");
    await render(<FrameSidebar />, member("staff", ["landing_pages:read"]));
    expect(host.querySelector('a[href="/landing-pages"]')).not.toBeNull();
    expect(link()).toBeNull();
  });
});

describe("the Apps page", () => {
  const extension = {
    key: "sales-reports",
    name: "Sales reports",
    version: "1.2.0",
    publisher: "A store's own developer",
    verifiedBy: null,
    package: null,
    platform: ">=10.0.0 <11.0.0",
    about: words("Reports on sales"),
    permissions: [{ permission: "sales-reports:view", label: words("See the reports") }],
    access: { scopes: [], personalData: false, hosts: [], secrets: [], storage: [], storeDb: false, media: null },
    routes: [],
    tools: [],
    state: { standing: "on", grants: [], newGrants: [], problem: null, eventsStopped: false },
    settings: [],
    events: [],
    schedules: [],
    storefront: [],
  };
  const tab = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((node) => node.textContent?.startsWith(label));
  const row = () => host.querySelector('[data-extension="sales-reports"]');

  it("keeps Apps first, and lists what is built into the store in its own tab: name, version, publisher and what it does, each opening its page", async () => {
    apps.listBuiltInExtensions.mockResolvedValue([extension]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps");
    expect(tab("Apps")?.getAttribute("aria-selected")).toBe("true");
    expect(row()).toBeNull();
    await act(async () => tab("Extensions")!.click());
    expect(window.location.search).toBe("?tab=extensions");
    expect(tab("Extensions")?.textContent).toBe("Extensions1");
    expect(row()?.textContent).toContain("Sales reports");
    expect(row()?.textContent).toContain("Version 1.2.0, by A store's own developer");
    expect(row()?.textContent).toContain("Reports on sales");
    expect(row()?.textContent).not.toMatch(/\((ar|fr)\)/);
    expect(row()?.querySelector("a")?.getAttribute("href")).toBe("/apps/extensions/sales-reports");
    await act(async () => tab("Apps")!.click());
    expect(window.location.search).toBe("");
  });

  it("shows no tabs when nothing is built in, even when asked for that tab", async () => {
    apps.listBuiltInExtensions.mockResolvedValue([]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps?tab=extensions");
    expect(apps.listBuiltInExtensions).toHaveBeenCalled();
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(row()).toBeNull();
  });

  it("says so when the list cannot be read, and reads it again on retry", async () => {
    apps.listBuiltInExtensions.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([extension]);
    const { default: AppsPageApp } = await import("@/features/apps/components/AppsPageApp");
    await render(<AppsPageApp />, member("admin", []), "/apps?tab=extensions");
    const alert = [...host.querySelectorAll('[role="alert"]')].find((node) => node.textContent?.includes("What is built into this store could not be loaded."));
    expect(alert).toBeDefined();
    await act(async () => (alert!.querySelector("button") as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(row()).not.toBeNull();
  });

  it("gives each extension a page: the permissions it adds, and a way into its own pages for a member who may open them", async () => {
    apps.listBuiltInExtensions.mockResolvedValue([extension]);
    const { default: ExtensionPageApp } = await import("@/features/apps/components/ExtensionPageApp");
    await render(<ExtensionPageApp extensionKey="sales-reports" />, member("staff", ["sales-reports:view", "turnstile:read"]), "/apps/extensions/sales-reports");
    expect(host.querySelector("h1")?.textContent).toContain("Sales reports");
    expect(host.querySelector('[data-permission="sales-reports:view"]')?.textContent).toBe("See the reportssales-reports:view");
    expect(host.querySelector('a[href="/ext/sales-reports"]')?.textContent).toBe("Open Reports");
    expect(host.querySelector('a[href="/apps?tab=extensions"]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await render(<ExtensionPageApp extensionKey="sales-reports" />, member("staff", ["turnstile:read"]), "/apps/extensions/sales-reports");
    expect(host.querySelector("h1")?.textContent).toContain("Sales reports");
    expect(host.querySelector('a[href="/ext/sales-reports"]')).toBeNull();
  });
});
